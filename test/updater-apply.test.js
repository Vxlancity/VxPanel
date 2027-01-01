'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { describeState, createUpdater } = require('../src/updater');
const { startTestServer, OWNER_PASSWORD, ADMIN_PASSWORD, MEMBER_PASSWORD } = require('./helpers');
const { githubFake, fakeRunner, makeRoot, cleanRepo, waitFor } = require('./updater-helpers');

test('update fails cleanly on fetch, pull, checkout and install errors and protects .env and data/db.json', async () => {
  const root = makeRoot({ version: '0.0.1' });

  const fetchFail = fakeRunner({ ...cleanRepo, 'git fetch': { code: 128, stdout: '', stderr: 'fatal: unable to access GitHub' } });
  const a = createUpdater({ root, version: '0.0.1', channel: 'nightly', fetchImpl: githubFake(), run: fetchFail });
  await a.check();
  await a.apply();
  assert.equal(a.snapshot().status, 'failed');
  assert.match(a.snapshot().error, /Could not fetch the update from GitHub/);

  const pullFail = fakeRunner({ ...cleanRepo, 'git pull': { code: 1, stdout: '', stderr: 'fatal: Not possible to fast-forward' } });
  const b = createUpdater({ root, version: '0.0.1', channel: 'nightly', fetchImpl: githubFake(), run: pullFail });
  await b.check();
  await b.apply();
  assert.equal(b.snapshot().status, 'failed');
  assert.match(b.snapshot().error, /fast-forward/);
  assert.equal(pullFail.calls.some((c) => c.includes('npm install')), false, 'no install after a failed pull');

  const checkoutFail = fakeRunner({ ...cleanRepo, 'git checkout': { code: 1, stdout: '', stderr: 'error: pathspec did not match' } });
  const c = createUpdater({ root, version: '0.0.1', channel: 'stable', fetchImpl: githubFake(), run: checkoutFail });
  await c.check();
  await c.apply();
  assert.equal(c.snapshot().status, 'failed');
  assert.match(c.snapshot().error, /Could not check out the stable tag v0\.0\.2/);
  assert.equal(checkoutFail.calls.some((x) => x.includes('npm install')), false);

  const npmFail = fakeRunner({ ...cleanRepo, 'npm install': { code: 1, stdout: '', stderr: 'npm ERR! network' } });
  const d = createUpdater({ root, version: '0.0.1', channel: 'nightly', fetchImpl: githubFake(), run: npmFail });
  await d.check();
  await d.apply();
  assert.equal(d.snapshot().status, 'failed');
  assert.match(d.snapshot().error, /Dependencies could not be installed/);
  assert.match(d.snapshot().log, /npm ERR! network/);
  assert.equal(d.snapshot().restartRequired, false);

  const trackedRun = fakeRunner({ ...cleanRepo, 'ls-tree': { code: 0, stdout: '.env\ndata/db.json\npackage.json\n' } });
  const e = createUpdater({ root, version: '0.0.1', channel: 'stable', fetchImpl: githubFake(), run: trackedRun });
  await e.check();
  await e.apply();
  assert.equal(e.snapshot().status, 'failed');
  assert.match(e.snapshot().error, /tracks \.env/);
  assert.equal(trackedRun.calls.some((x) => x.includes('git checkout')), false);
  assert.ok(trackedRun.calls.some((x) => x.includes('ls-tree -r --name-only refs/tags/v0.0.2')), 'Stable guard checks the tag tree');

  const nightlyTrackedRun = fakeRunner({ ...cleanRepo, 'ls-tree': { code: 0, stdout: 'data/db.json\n' } });
  const f = createUpdater({ root, version: '0.0.1', channel: 'nightly', fetchImpl: githubFake(), run: nightlyTrackedRun });
  await f.check();
  await f.apply();
  assert.ok(nightlyTrackedRun.calls.some((x) => x.includes('ls-tree -r --name-only origin/main')), 'Nightly guard checks the main tree');
  assert.match(f.snapshot().error, /tracks data\/db\.json/);

  const touchRun = fakeRunner({
    ...cleanRepo,
    'npm install': () => {
      fs.writeFileSync(path.join(root, 'data', 'db.json'), '{"users":["changed"]}');
      return { code: 0, stdout: '', stderr: '' };
    },
  });
  const g = createUpdater({ root, version: '0.0.1', channel: 'nightly', fetchImpl: githubFake(), run: touchRun });
  await g.check();
  await g.apply();
  assert.equal(g.snapshot().status, 'failed');
  assert.match(g.snapshot().error, /\.env or data\/db\.json changed/);
  assert.equal(g.snapshot().restartRequired, false);

  fs.rmSync(root, { recursive: true, force: true });
});

test('apply is rejected before a check and while another task is running', async () => {
  const root = makeRoot({ version: '0.0.1' });
  const run = fakeRunner(cleanRepo);

  const notChecked = createUpdater({ root, version: '0.0.1', channel: 'nightly', fetchImpl: githubFake(), run });
  const res = await notChecked.apply();
  assert.equal(res.ok, false);
  assert.match(res.error, /Check for updates first/);
  assert.equal(run.calls.length, 0, 'nothing runs without a known update');

  const pending = [];
  const slowFetch = (url) =>
    new Promise((resolve) => {
      pending.push({ url, resolve });
    });
  const busy = createUpdater({ root, version: '0.0.1', channel: 'nightly', fetchImpl: slowFetch, run });
  const checking = busy.check();
  assert.equal(busy.snapshot().status, 'checking');
  assert.equal(describeState(busy.snapshot()).busy, true);
  assert.equal(describeState(busy.snapshot()).canApply, false);
  const second = await busy.check();
  assert.equal(second.busy, true);
  assert.equal(busy.snapshot().status, 'checking');
  busy.setChannel('stable');
  assert.equal(busy.snapshot().channel, 'nightly', 'the channel cannot change while a task runs');
  for (let i = 0; i < 2; i += 1) {
    const start = Date.now();
    while (!pending.length && Date.now() - start < 1000) await new Promise((resolve) => setTimeout(resolve, 2));
    const req = pending.shift();
    assert.ok(req, 'check asked GitHub');
    req.resolve(await githubFake()(req.url));
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  await checking;
  assert.equal(busy.snapshot().status, 'idle');
  assert.equal(busy.snapshot().updateAvailable, true);

  fs.rmSync(root, { recursive: true, force: true });
});

test('update page, channel choice, status endpoint and admin area follow roles and CSRF', async (t) => {
  const root = makeRoot({ version: '0.0.1' });
  const run = fakeRunner({
    ...cleanRepo,
    'git pull': () => {
      fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'vxpanel', version: '0.0.3' }));
      return { code: 0, stdout: 'Fast-forward\n', stderr: '' };
    },
  });
  const updater = createUpdater({
    root,
    version: '0.0.1',
    channel: 'stable',
    fetchImpl: githubFake({ mainVersion: '0.0.3' }),
    run,
    restart: { command: 'sudo systemctl restart vxpanel', text: 'Run this command on the host:' },
  });
  const srv = await startTestServer({}, { updater });
  t.after(async () => {
    await srv.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  await srv.addUser({ name: 'Ada Owner', email: 'owner@example.com', password: OWNER_PASSWORD, roleSlug: 'owner' });
  await srv.addUser({ name: 'Ari Admin', email: 'admin@example.com', password: ADMIN_PASSWORD, roleSlug: 'admin' });
  await srv.addUser({ name: 'Mia Member', email: 'member@example.com', password: MEMBER_PASSWORD, roleSlug: 'member' });
  await srv.addUser({ name: 'Max Mod', email: 'mod@example.com', password: 'mod-password-123', roleSlug: 'moderator' });

  const owner = srv.client();
  await owner.login('owner@example.com', OWNER_PASSWORD);
  const admin = srv.client();
  await admin.login('admin@example.com', ADMIN_PASSWORD);
  const member = srv.client();
  await member.login('member@example.com', MEMBER_PASSWORD);
  const mod = srv.client();
  await mod.login('mod@example.com', 'mod-password-123');

  // Members and moderators: no admin entry in the normal panel and 403 everywhere in the admin area.
  for (const client of [member, mod]) {
    const home = await client.get('/');
    assert.equal(home.status, 200);
    assert.equal(/class="topnav-item"[^>]*href="\/admin"|href="\/admin"[^>]*class="topnav-item"/.test(home.text), false, 'no Admin entry in the top bar');
    assert.equal(home.text.includes('rail-item--admin'), false, 'no Admin entry in the drawer');
    assert.equal((await client.get('/admin/update')).status, 403);
    assert.equal((await client.get('/admin/update/status')).status, 403);
    await client.get('/admin/update');
    assert.equal((await client.post('/admin/update/check', {})).status, 403);
    assert.equal((await client.post('/admin/update/apply', { confirm: '1' })).status, 403);
    assert.equal((await client.post('/admin/update/channel', { channel: 'nightly' })).status, 403);
  }
  assert.equal(updater.snapshot().status, 'idle', 'blocked requests never start a task');
  assert.equal(srv.store.getSettings().updateChannel, undefined, 'blocked requests never save a channel');

  // Owner: the normal panel has the Admin entry that opens the separate admin area.
  const home = await owner.get('/');
  assert.match(home.text, /class="rail-item rail-item--admin" href="\/admin"/);
  assert.match(home.text, /class="topnav-item" href="\/admin">.*?<span>Admin<\/span>/, 'top bar links into the admin area');
  assert.equal(home.text.includes('class="admin-side"'), false, 'normal panel stays the normal layout');

  // Admin pages use the admin layout: admin stops in the top bar and "Back to panel".
  for (const pathname of ['/admin', '/admin/users', '/admin/roles', '/admin/system', '/admin/update', '/admin/audit']) {
    const page = await owner.get(pathname);
    assert.equal(page.status, 200, pathname);
    for (const marker of ['class="app-html"', 'class="app-body admin-view"', 'class="topbar"', 'topnav--admin', 'topnav-back', 'Back to panel', '/assets/img/vx-mark.svg', 'href="/"']) {
      assert.ok(page.text.includes(marker), `${pathname} has ${marker}`);
    }
    for (const oldMarker of ['class="admin-side"', 'class="admin-nav"', 'admin-nav-item', 'data-admin-toggle', 'data-admin-close']) {
      assert.equal(page.text.includes(oldMarker), false, `${pathname} drops the old admin sidebar ${oldMarker}`);
    }
    const top = /<nav class="topnav[^"]*"[^>]*>([\s\S]*?)<\/nav>/.exec(page.text);
    assert.ok(top, `${pathname} has the admin top nav`);
    const labels = [...top[1].matchAll(/<span>([^<]+)<\/span>/g)].map((m) => m[1]);
    assert.deepEqual(labels, ['Admin overview', 'User management', 'Role management', 'System status', 'Panel update', 'Activity log'], `${pathname} lists only admin pages`);
    assert.match(page.text, /VxPanel v0\.0\.3/, 'footer shows the new version');
  }
  assert.equal((await admin.get('/admin')).status, 200, 'admins also open the admin area');
  assert.equal((await admin.get('/admin/update')).status, 200);

  const page = await owner.get('/admin/update');
  for (const marker of [
    'Panel update',
    'Installed version',
    'Check for updates',
    'Update now',
    'data-updater',
    'data-status-url="/admin/update/status"',
    'data-update-log',
    'name="_csrf"',
    'Vxlancity/VxPanel',
    'v0.0.1',
    'data-update-channel="stable"',
    'data-update-channel="nightly"',
    'action="/admin/update/channel"',
    'Channel: <strong data-update-channel-label>Stable</strong>',
    'Restart required',
  ]) {
    assert.ok(page.text.includes(marker), `/admin/update shows ${marker}`);
  }
  assert.match(page.text, /data-update-channel-hint hidden role="alert"/, 'nightly warning is hidden on Stable');
  assert.match(page.text, /data-nightly-warning="Nightly follows every new commit on main and can contain unfinished test builds\./, 'channel form carries the confirm warning');

  const status = await owner.get('/admin/update/status');
  assert.equal(status.status, 200);
  assert.match(status.headers.get('cache-control'), /no-store/);
  const initial = JSON.parse(status.text);
  assert.equal(initial.status, 'idle');
  assert.equal(initial.channel, 'stable');
  assert.equal(initial.currentVersion, '0.0.1');
  assert.equal(initial.updateAvailable, null);
  assert.equal(initial.summary.channelLabel, 'Stable');
  assert.equal(initial.summary.canApply, false);

  // Missing CSRF token is rejected like every other form.
  await owner.get('/admin/update');
  assert.equal((await owner.post('/admin/update/check', {}, { csrf: null })).status, 403);
  assert.equal((await owner.post('/admin/update/apply', { confirm: '1' }, { csrf: null })).status, 403);
  assert.equal((await owner.post('/admin/update/channel', { channel: 'nightly' }, { csrf: null })).status, 403);
  assert.equal(updater.snapshot().updateAvailable, null, 'no task ran without CSRF');

  // Stable check through the JSON path the page uses.
  await admin.get('/admin/update');
  const checkStable = await admin.request('/admin/update/check', { method: 'POST', form: [['_csrf', admin.lastCsrf]], headers: { accept: 'application/json' } });
  assert.equal(checkStable.status, 202);
  assert.ok(await waitFor(() => updater.snapshot().status === 'idle' && updater.snapshot().checkedChannel === 'stable' && updater.snapshot().updateAvailable === true));
  const afterStable = JSON.parse((await admin.get('/admin/update/status')).text);
  assert.equal(afterStable.channel, 'stable');
  assert.equal(afterStable.latestVersion, '0.0.2');
  assert.equal(afterStable.releaseTag, 'v0.0.2');
  assert.equal(afterStable.updateAvailable, true);
  assert.equal(afterStable.summary.canApply, true);
  assert.match(afterStable.summary.message, /Update available on Stable: v0\.0\.2/);

  // Switch the channel to Nightly: invalid values are refused, valid ones are saved in the data file.
  await owner.get('/admin/update');
  const badChannel = await owner.request('/admin/update/channel', { method: 'POST', form: [['_csrf', owner.lastCsrf], ['channel', 'beta']], headers: { accept: 'application/json' } });
  assert.equal(badChannel.status, 400);
  const unconfirmed = await owner.request('/admin/update/channel', { method: 'POST', form: [['_csrf', owner.lastCsrf], ['channel', 'nightly']], headers: { accept: 'application/json' } });
  assert.equal(unconfirmed.status, 400, 'switching to Nightly needs the warning confirmation');
  assert.match(JSON.parse(unconfirmed.text).error, /Confirm the Nightly warning/);
  assert.equal(srv.store.getSettings().updateChannel, undefined, 'unconfirmed switch saves nothing');
  assert.equal(updater.snapshot().channel, 'stable', 'unconfirmed switch keeps Stable');
  const toNightly = await owner.request('/admin/update/channel', { method: 'POST', form: [['_csrf', owner.lastCsrf], ['channel', 'nightly'], ['confirm', '1']], headers: { accept: 'application/json' } });
  assert.equal(toNightly.status, 200);
  const switched = JSON.parse(toNightly.text);
  assert.equal(switched.state.channel, 'nightly');
  assert.equal(switched.state.updateAvailable, null, 'switching drops the old check result');
  assert.equal(switched.state.summary.channelLabel, 'Nightly');
  assert.equal(srv.store.getSettings().updateChannel, 'nightly', 'channel is saved in the data file');
  assert.equal((await owner.get('/admin/update')).status, 200);
  const nightlyPage = (await owner.get('/admin/update')).text;
  assert.ok(nightlyPage.includes('Channel: <strong data-update-channel-label>Nightly</strong>'));
  assert.match(nightlyPage, /data-update-channel-hint role="alert">/, 'nightly warning is visible and not hidden');
  assert.match(nightlyPage, /Nightly warning/, 'nightly warning has a clear heading');
  assert.match(nightlyPage, /data-update-channel-hint-text>Nightly follows every new commit on main and can contain unfinished test builds\. Things can break, stop working or change without notice\. For major security issues, the VxPanel developers reserve the right to put all panels into maintenance mode until a fix is available\. Use Stable for releases\.<\/p>/, 'nightly note is visible, complete and not repeated');
  assert.equal((nightlyPage.match(/Nightly follows every new commit on main/g) || []).length, 2, 'warning box and confirm text each name the channel once');
  assert.match(nightlyPage, /data-nightly-warning="Nightly follows every new commit on main and can contain unfinished test builds\./, 'confirm dialog uses the same cleaned warning text');
  assert.match(nightlyPage, /data-update-channel="nightly" aria-pressed="true"/);

  // Apply directly after the switch is refused until a Nightly check ran.
  await owner.get('/admin/update');
  const tooEarly = await owner.request('/admin/update/apply', { method: 'POST', form: [['_csrf', owner.lastCsrf], ['confirm', '1']], headers: { accept: 'application/json' } });
  assert.equal(tooEarly.status, 409);

  const checkNightly = await owner.request('/admin/update/check', { method: 'POST', form: [['_csrf', owner.lastCsrf]], headers: { accept: 'application/json' } });
  assert.equal(checkNightly.status, 202);
  assert.ok(await waitFor(() => updater.snapshot().status === 'idle' && updater.snapshot().checkedChannel === 'nightly' && updater.snapshot().updateAvailable === true));
  const afterNightly = JSON.parse((await owner.get('/admin/update/status')).text);
  assert.equal(afterNightly.channel, 'nightly');
  assert.equal(afterNightly.latestVersion, '0.0.3');
  assert.equal(afterNightly.releaseCommit, 'def5678');
  assert.equal(afterNightly.updateAvailable, true);
  assert.match(afterNightly.summary.message, /Update available on Nightly: v0\.0\.3/);

  // Apply without the confirm flag does nothing.
  await owner.get('/admin/update');
  const noConfirm = await owner.request('/admin/update/apply', { method: 'POST', form: [['_csrf', owner.lastCsrf]], headers: { accept: 'application/json' } });
  assert.equal(noConfirm.status, 400);
  assert.equal(updater.snapshot().status, 'idle');

  // Confirm and run the Nightly update; poll the status endpoint until it is done.
  const applyRes = await owner.request('/admin/update/apply', { method: 'POST', form: [['_csrf', owner.lastCsrf], ['confirm', '1']], headers: { accept: 'application/json' } });
  assert.equal(applyRes.status, 202);
  assert.ok(await waitFor(() => updater.snapshot().status === 'done'), 'update finished in the background');
  const done = JSON.parse((await owner.get('/admin/update/status')).text);
  assert.equal(done.status, 'done');
  assert.equal(done.channel, 'nightly');
  assert.equal(done.currentVersion, '0.0.3');
  assert.equal(done.previousCommit, '1111111');
  assert.equal(done.restartRequired, true);
  assert.equal(done.restartCommand, 'sudo systemctl restart vxpanel');
  assert.equal(done.summary.statusLabel, 'Done');
  assert.match(done.summary.message, /Update installed from the Nightly channel\. Restart the panel to load v0\.0\.3\./);
  assert.match(done.log, /git pull --ff-only origin main/);
  assert.match(done.log, /npm install --omit=dev/);
  assert.equal(fs.readFileSync(path.join(root, '.env'), 'utf8'), 'SESSION_SECRET=keep-me\n');
  assert.equal(fs.readFileSync(path.join(root, 'data', 'db.json'), 'utf8'), '{"users":[]}');

  // Both update actions and the channel change are in the audit log and its update filter.
  assert.ok(await waitFor(() => srv.store.auditEntries({ action: 'update.apply' }).total === 1), 'apply audit entry exists');
  assert.equal(srv.store.auditEntries({ action: 'update.check' }).total, 2);
  assert.equal(srv.store.auditEntries({ action: 'update.channel' }).total, 1);
  const audit = await owner.get('/admin/audit?group=update.');
  assert.match(audit.text, /Checked for panel updates/);
  assert.match(audit.text, /Installed panel update/);
  assert.match(audit.text, /Changed update channel/);
  assert.match(audit.text, /Update channel: Stable → Nightly/);
  assert.match(audit.text, /Installed v0\.0\.3 from Nightly/);

  // The page now shows the installed version, the rollback hint, the restart note and the log.
  const pageHtml = (await owner.get('/admin/update')).text;
  assert.match(pageHtml, /data-update-installed>v0\.0\.3</);
  assert.match(pageHtml, /Restart required/);
  assert.match(pageHtml, /Previous commit: <code>1111111<\/code>/);
  assert.match(pageHtml, /git pull --ff-only origin main/);

  // The channel stays saved across requests for other admins too.
  const adminStatus = JSON.parse((await admin.get('/admin/update/status')).text);
  assert.equal(adminStatus.channel, 'nightly');
});
