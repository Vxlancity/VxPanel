'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  parseVersion,
  compareVersions,
  isNewer,
  readLocalVersion,
  describeState,
  createUpdater,
} = require('../src/updater');
const { startTestServer, OWNER_PASSWORD, ADMIN_PASSWORD, MEMBER_PASSWORD } = require('./helpers');

const ROOT = path.resolve(__dirname, '..');

function githubResponse(version, { date = '2026-12-20T10:00:00Z', sha = 'abc1234567' } = {}) {
  return async (url) => {
    if (url.includes('/contents/package.json')) {
      return {
        status: 200,
        ok: true,
        json: async () => ({ content: Buffer.from(JSON.stringify({ name: 'vxpanel', version }), 'utf8').toString('base64') }),
      };
    }
    if (url.includes('/commits')) {
      return { status: 200, ok: true, json: async () => [{ sha, commit: { committer: { date } } }] };
    }
    return { status: 404, ok: false, json: async () => ({}) };
  };
}

function fakeRunner(overrides = {}) {
  const calls = [];
  const run = async (command, args) => {
    const joined = args.join(' ');
    const word = args.find((arg) => !arg.startsWith('-') && !path.isAbsolute(arg)) || '';
    const simple = `${command} ${word}`.trim();
    calls.push(`${command} ${joined}`.trim());
    for (const [key, handler] of Object.entries(overrides)) {
      if (simple.startsWith(key) || joined.includes(key)) {
        return typeof handler === 'function' ? handler({ command, args }) : handler;
      }
    }
    return { code: 0, stdout: '', stderr: '' };
  };
  run.calls = calls;
  return run;
}

function makeRoot({ version = '1.0.0' } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vxpanel-update-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'vxpanel', version }, null, 2));
  fs.mkdirSync(path.join(dir, 'data'));
  fs.writeFileSync(path.join(dir, 'data', 'db.json'), '{"users":[]}');
  fs.writeFileSync(path.join(dir, '.env'), 'SESSION_SECRET=keep-me\n');
  return dir;
}

const cleanRepo = {
  '--is-inside-work-tree': { code: 0, stdout: 'true\n' },
  'status --porcelain': { code: 0, stdout: '' },
  '--abbrev-ref HEAD': { code: 0, stdout: 'main\n' },
  'ls-tree': { code: 0, stdout: 'package.json\nsrc/app.js\nserver.js\n' },
  'git fetch': { code: 0, stdout: '', stderr: 'From https://github.com/Vxlancity/VxPanel' },
  'git pull': { code: 0, stdout: 'Fast-forward\n', stderr: '' },
  'npm install': { code: 0, stdout: 'up to date, audited 1 package', stderr: '' },
};

async function waitFor(check, timeoutMs = 3000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await check()) return true;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  return false;
}

test('version comparison handles ordering, prefixes, prereleases and bad input', () => {
  assert.deepEqual(parseVersion('v1.2.3'), { major: 1, minor: 2, patch: 3, prerelease: '' });
  assert.deepEqual(parseVersion('1.2.3-beta.1'), { major: 1, minor: 2, patch: 3, prerelease: 'beta.1' });
  assert.equal(parseVersion('1.2'), null);
  assert.equal(parseVersion('latest'), null);
  assert.equal(parseVersion(null), null);

  assert.equal(compareVersions('1.0.0', '1.0.0'), 0);
  assert.equal(compareVersions('v1.0.0', '1.0.0'), 0);
  assert.equal(compareVersions('0.2.0', '0.10.0'), -1);
  assert.equal(compareVersions('1.0.10', '1.0.9'), 1);
  assert.equal(compareVersions('1.1.0', '1.0.9'), 1);
  assert.equal(compareVersions('2.0.0', '1.9.9'), 1);
  assert.equal(compareVersions('1.0.0-beta', '1.0.0'), -1);
  assert.equal(compareVersions('1.0.0', '1.0.0-beta'), 1);
  assert.equal(compareVersions('nope', '1.0.0'), null);

  assert.equal(isNewer('1.1.0', '1.0.0'), true);
  assert.equal(isNewer('1.0.0', '1.0.0'), false);
  assert.equal(isNewer('0.9.0', '1.0.0'), false);
  assert.equal(isNewer('bad', '1.0.0'), null);

  assert.equal(readLocalVersion(ROOT), require('../package.json').version);
  assert.equal(readLocalVersion(path.join(ROOT, 'does-not-exist')), null);
});

test('check reports newer version, up-to-date state, errors and rate limits honestly', async () => {
  const root = makeRoot({ version: '1.0.0' });

  const newer = createUpdater({ root, version: '1.0.0', fetchImpl: githubResponse('1.1.0'), run: fakeRunner(cleanRepo) });
  assert.equal(newer.snapshot().status, 'idle');
  assert.equal(newer.snapshot().updateAvailable, null);
  const res1 = await newer.check();
  assert.equal(res1.ok, true);
  assert.equal(newer.snapshot().status, 'idle');
  assert.equal(newer.snapshot().updateAvailable, true);
  assert.equal(newer.snapshot().latestVersion, '1.1.0');
  assert.equal(newer.snapshot().releaseDate, '2026-12-20T10:00:00Z');
  assert.equal(newer.snapshot().releaseCommit, 'abc1234');
  assert.equal(newer.snapshot().currentVersion, '1.0.0');
  assert.ok(newer.snapshot().checkedAt);
  assert.match(newer.snapshot().log, /Checked GitHub: installed v1\.0\.0, newest v1\.1\.0/);
  const d1 = describeState(newer.snapshot());
  assert.equal(d1.canApply, true);
  assert.equal(d1.tone, 'accent');
  assert.match(d1.message, /Update available: v1\.1\.0 is newer than the installed v1\.0\.0/);

  const same = createUpdater({ root, version: '1.0.0', fetchImpl: githubResponse('1.0.0'), run: fakeRunner(cleanRepo) });
  await same.check();
  assert.equal(same.snapshot().updateAvailable, false);
  assert.equal(describeState(same.snapshot()).canApply, false);
  assert.match(describeState(same.snapshot()).message, /newest version/);

  const older = createUpdater({ root, version: '2.0.0', fetchImpl: githubResponse('1.5.0'), run: fakeRunner(cleanRepo) });
  await older.check();
  assert.equal(older.snapshot().updateAvailable, false, 'an older remote version is not an update');

  const offline = createUpdater({
    root,
    version: '1.0.0',
    fetchImpl: async () => {
      throw new Error('getaddrinfo ENOTFOUND');
    },
    run: fakeRunner(cleanRepo),
  });
  const resOffline = await offline.check();
  assert.equal(resOffline.ok, false);
  assert.equal(offline.snapshot().status, 'failed');
  assert.match(offline.snapshot().error, /Could not reach GitHub/);
  assert.equal(offline.snapshot().updateAvailable, null);
  assert.match(describeState(offline.snapshot()).message, /Could not reach GitHub/);
  assert.equal(describeState(offline.snapshot()).canApply, false);

  const limited = createUpdater({
    root,
    version: '1.0.0',
    fetchImpl: async () => ({ status: 403, ok: false, json: async () => ({}) }),
    run: fakeRunner(cleanRepo),
  });
  await limited.check();
  assert.equal(limited.snapshot().status, 'failed');
  assert.match(limited.snapshot().error, /rate limit/i);

  const missing = createUpdater({
    root,
    version: '1.0.0',
    fetchImpl: async () => ({ status: 404, ok: false, json: async () => ({}) }),
    run: fakeRunner(cleanRepo),
  });
  await missing.check();
  assert.match(missing.snapshot().error, /not found/i);

  const broken = createUpdater({
    root,
    version: '1.0.0',
    fetchImpl: async (url) => {
      if (url.includes('/contents/package.json')) return { status: 200, ok: true, json: async () => ({ content: Buffer.from('{"name":"vxpanel"}').toString('base64') }) };
      return { status: 500, ok: false, json: async () => ({}) };
    },
    run: fakeRunner(cleanRepo),
  });
  await broken.check();
  assert.equal(broken.snapshot().updateAvailable, null);
  assert.match(broken.snapshot().error, /without a valid version/);

  fs.rmSync(root, { recursive: true, force: true });
});

test('update pulls main, installs production deps, keeps secrets and data, and asks for a restart', async () => {
  const root = makeRoot({ version: '1.0.0' });
  let updater = null;
  const statusDuring = {};
  const run = fakeRunner({
    ...cleanRepo,
    'git pull': () => {
      statusDuring.pull = updater.snapshot().status;
      // Simulate the pull bringing a new package.json.
      fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'vxpanel', version: '1.1.0' }));
      return { code: 0, stdout: 'Fast-forward\n', stderr: '' };
    },
    'npm install': () => {
      statusDuring.install = updater.snapshot().status;
      return { code: 0, stdout: 'added 1 package', stderr: '' };
    },
  });
  updater = createUpdater({ root, version: '1.0.0', fetchImpl: githubResponse('1.1.0'), run, restart: { command: 'sudo systemctl restart vxpanel', text: 'Run this on the host:' } });
  await updater.check();
  const result = await updater.apply();
  assert.equal(result.ok, true);
  const s = updater.snapshot();
  assert.equal(s.status, 'done');
  assert.equal(s.currentVersion, '1.1.0');
  assert.equal(s.error, null);
  assert.equal(s.restartRequired, true);
  assert.equal(s.restartCommand, 'sudo systemctl restart vxpanel');
  assert.match(s.log, /Restart required: sudo systemctl restart vxpanel/);
  assert.match(s.log, /Update started: v1\.0\.0 → v1\.1\.0/);
  assert.equal(fs.readFileSync(path.join(root, '.env'), 'utf8'), 'SESSION_SECRET=keep-me\n');
  assert.equal(fs.readFileSync(path.join(root, 'data', 'db.json'), 'utf8'), '{"users":[]}');
  assert.equal(statusDuring.pull, 'downloading', 'pull runs in the downloading state');
  assert.equal(statusDuring.install, 'installing', 'npm install runs in the installing state');
  const joined = run.calls.join('\n');
  assert.match(joined, /git -C .* fetch --prune origin main/);
  assert.match(joined, /git -C .* pull --ff-only origin main/);
  assert.match(joined, /npm install --omit=dev --no-audit --no-fund/);
  const state = describeState(s);
  assert.equal(state.statusLabel, 'Done');
  assert.equal(state.tone, 'accent');
  assert.equal(state.restartRequired, true);
  assert.match(state.message, /Restart the panel to load v1\.1\.0/);
  fs.rmSync(root, { recursive: true, force: true });
});

test('update refuses to run on local changes, a missing git checkout or a wrong branch', async () => {
  const root = makeRoot({ version: '1.0.0' });

  const dirtyRun = fakeRunner({ ...cleanRepo, 'status --porcelain': { code: 0, stdout: ' M src/app.js\n M README.md\n' } });
  const dirty = createUpdater({ root, version: '1.0.0', fetchImpl: githubResponse('1.1.0'), run: dirtyRun });
  await dirty.check();
  const resDirty = await dirty.apply();
  assert.equal(resDirty.ok, false);
  assert.equal(dirty.snapshot().status, 'failed');
  assert.match(dirty.snapshot().error, /Local changes found in 2 files/);
  assert.equal(dirtyRun.calls.some((c) => c.includes('git pull')), false, 'no pull after local changes');
  assert.equal(dirty.snapshot().restartRequired, false);
  assert.equal(describeState(dirty.snapshot()).tone, 'danger');

  const nogitRun = fakeRunner({ ...cleanRepo, '--is-inside-work-tree': { code: 128, stdout: '', stderr: 'fatal: not a git repository' } });
  const nogit = createUpdater({ root, version: '1.0.0', fetchImpl: githubResponse('1.1.0'), run: nogitRun });
  await nogit.check();
  await nogit.apply();
  assert.equal(nogit.snapshot().status, 'failed');
  assert.match(nogit.snapshot().error, /not a git checkout/);
  assert.equal(nogitRun.calls.some((c) => c.includes('git fetch')), false);

  const wrongBranchRun = fakeRunner({ ...cleanRepo, '--abbrev-ref HEAD': { code: 0, stdout: 'feature/test\n' } });
  const wrongBranch = createUpdater({ root, version: '1.0.0', fetchImpl: githubResponse('1.1.0'), run: wrongBranchRun });
  await wrongBranch.check();
  await wrongBranch.apply();
  assert.equal(wrongBranch.snapshot().status, 'failed');
  assert.match(wrongBranch.snapshot().error, /branch "feature\/test", not main/);
  assert.equal(wrongBranchRun.calls.some((c) => c.includes('git pull')), false);

  fs.rmSync(root, { recursive: true, force: true });
});

test('update fails cleanly on fetch, pull and install errors and protects .env and data/db.json', async () => {
  const root = makeRoot({ version: '1.0.0' });

  const fetchFail = fakeRunner({ ...cleanRepo, 'git fetch': { code: 128, stdout: '', stderr: 'fatal: unable to access GitHub' } });
  const a = createUpdater({ root, version: '1.0.0', fetchImpl: githubResponse('1.1.0'), run: fetchFail });
  await a.check();
  await a.apply();
  assert.equal(a.snapshot().status, 'failed');
  assert.match(a.snapshot().error, /Could not fetch the update from GitHub/);

  const pullFail = fakeRunner({ ...cleanRepo, 'git pull': { code: 1, stdout: '', stderr: 'fatal: Not possible to fast-forward' } });
  const b = createUpdater({ root, version: '1.0.0', fetchImpl: githubResponse('1.1.0'), run: pullFail });
  await b.check();
  await b.apply();
  assert.equal(b.snapshot().status, 'failed');
  assert.match(b.snapshot().error, /fast-forward/);
  assert.equal(pullFail.calls.some((c) => c.includes('npm install')), false, 'no install after a failed pull');

  const npmFail = fakeRunner({ ...cleanRepo, 'npm install': { code: 1, stdout: '', stderr: 'npm ERR! network' } });
  const c = createUpdater({ root, version: '1.0.0', fetchImpl: githubResponse('1.1.0'), run: npmFail });
  await c.check();
  await c.apply();
  assert.equal(c.snapshot().status, 'failed');
  assert.match(c.snapshot().error, /Dependencies could not be installed/);
  assert.match(c.snapshot().log, /npm ERR! network/);
  assert.equal(c.snapshot().restartRequired, false);

  const trackedRun = fakeRunner({ ...cleanRepo, 'ls-tree': { code: 0, stdout: '.env\ndata/db.json\npackage.json\n' } });
  const d = createUpdater({ root, version: '1.0.0', fetchImpl: githubResponse('1.1.0'), run: trackedRun });
  await d.check();
  await d.apply();
  assert.equal(d.snapshot().status, 'failed');
  assert.match(d.snapshot().error, /tracks \.env/);
  assert.equal(trackedRun.calls.some((x) => x.includes('git pull')), false);

  let updaterRef;
  const touchRun = fakeRunner({
    ...cleanRepo,
    'npm install': () => {
      fs.writeFileSync(path.join(root, 'data', 'db.json'), '{"users":["changed"]}');
      return { code: 0, stdout: '', stderr: '' };
    },
  });
  updaterRef = createUpdater({ root, version: '1.0.0', fetchImpl: githubResponse('1.1.0'), run: touchRun });
  await updaterRef.check();
  await updaterRef.apply();
  assert.equal(updaterRef.snapshot().status, 'failed');
  assert.match(updaterRef.snapshot().error, /\.env or data\/db\.json changed/);
  assert.equal(updaterRef.snapshot().restartRequired, false);

  fs.rmSync(root, { recursive: true, force: true });
});

test('apply is rejected before a check and while another task is running', async () => {
  const root = makeRoot({ version: '1.0.0' });
  const run = fakeRunner(cleanRepo);

  const notChecked = createUpdater({ root, version: '1.0.0', fetchImpl: githubResponse('1.1.0'), run });
  const res = await notChecked.apply();
  assert.equal(res.ok, false);
  assert.match(res.error, /Check for updates first/);
  assert.equal(run.calls.length, 0, 'nothing runs without a known update');

  const pending = [];
  const slowFetch = (url) =>
    new Promise((resolve) => {
      pending.push({ url, resolve });
    });
  const busy = createUpdater({ root, version: '1.0.0', fetchImpl: slowFetch, run });
  const checking = busy.check();
  assert.equal(busy.snapshot().status, 'checking');
  assert.equal(describeState(busy.snapshot()).busy, true);
  assert.equal(describeState(busy.snapshot()).canApply, false);
  const second = await busy.check();
  assert.equal(second.busy, true);
  assert.equal(busy.snapshot().status, 'checking');
  while (pending.length) {
    const req = pending.shift();
    req.resolve(githubResponse('1.1.0')(req.url));
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  await checking;
  assert.equal(busy.snapshot().status, 'idle');
  assert.equal(busy.snapshot().updateAvailable, true);

  fs.rmSync(root, { recursive: true, force: true });
});

test('update page and status endpoint are open to owner and admin only, with CSRF and audit', async (t) => {
  const root = makeRoot({ version: '1.0.0' });
  const run = fakeRunner({
    ...cleanRepo,
    'git pull': () => {
      fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'vxpanel', version: '1.1.0' }));
      return { code: 0, stdout: 'Fast-forward\n', stderr: '' };
    },
  });
  const updater = createUpdater({
    root,
    version: '1.0.0',
    fetchImpl: githubResponse('1.1.0'),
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

  for (const client of [member, mod]) {
    assert.equal((await client.get('/admin/update')).status, 403);
    assert.equal((await client.get('/admin/update/status')).status, 403);
    await client.get('/admin/update');
    assert.equal((await client.post('/admin/update/check', {})).status, 403);
    assert.equal((await client.post('/admin/update/apply', { confirm: '1' })).status, 403);
  }
  assert.equal(updater.snapshot().status, 'idle', 'blocked requests never start a task');
  assert.equal(updater.snapshot().updateAvailable, null);

  const page = await owner.get('/admin/update');
  assert.equal(page.status, 200);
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
    'v1.0.0',
  ]) {
    assert.ok(page.text.includes(marker), `/admin/update shows ${marker}`);
  }
  assert.match(page.text, /VxPanel v1\.0\.0/, 'footer shows the central version');
  assert.match(page.text, /Restart required/);

  const overview = await owner.get('/admin');
  assert.match(overview.text, /href="\/admin\/update"/, 'admin overview links to the updater');
  const system = await owner.get('/admin/system');
  assert.match(system.text, /href="\/admin\/update"/, 'admin subnav links to the updater');

  const status = await owner.get('/admin/update/status');
  assert.equal(status.status, 200);
  assert.match(status.headers.get('cache-control'), /no-store/);
  const initial = JSON.parse(status.text);
  assert.equal(initial.status, 'idle');
  assert.equal(initial.currentVersion, '1.0.0');
  assert.equal(initial.updateAvailable, null);
  assert.equal(initial.summary.statusLabel, 'Idle');
  assert.equal(initial.summary.canApply, false);

  // Missing CSRF token is rejected like every other form.
  await owner.get('/admin/update');
  const noCsrf = await owner.post('/admin/update/check', {}, { csrf: null });
  assert.equal(noCsrf.status, 403);
  const noCsrfApply = await owner.post('/admin/update/apply', { confirm: '1' }, { csrf: null });
  assert.equal(noCsrfApply.status, 403);
  assert.equal(updater.snapshot().updateAvailable, null, 'no task ran without CSRF');

  // Admin runs the check through the JSON path the page uses.
  await admin.get('/admin/update');
  const checkRes = await admin.request('/admin/update/check', { method: 'POST', form: [['_csrf', admin.lastCsrf]], headers: { accept: 'application/json' } });
  assert.equal(checkRes.status, 202);
  assert.ok(await waitFor(() => updater.snapshot().status === 'idle' && updater.snapshot().updateAvailable === true), 'check finished in the background');

  const afterCheck = JSON.parse((await admin.get('/admin/update/status')).text);
  assert.equal(afterCheck.updateAvailable, true);
  assert.equal(afterCheck.latestVersion, '1.1.0');
  assert.equal(afterCheck.summary.canApply, true);
  assert.match(afterCheck.summary.message, /Update available: v1\.1\.0/);
  assert.match(afterCheck.summary.checkedLine, /2026/);

  const pageAfter = await owner.get('/admin/update');
  assert.match(pageAfter.text, /Update available: v1\.1\.0 is newer than the installed v1\.0\.0/);

  // Apply without the confirm flag does nothing.
  await owner.get('/admin/update');
  const noConfirm = await owner.request('/admin/update/apply', { method: 'POST', form: [['_csrf', owner.lastCsrf]], headers: { accept: 'application/json' } });
  assert.equal(noConfirm.status, 400);
  assert.equal(updater.snapshot().status, 'idle');

  // The owner starts the update; the page polls the status endpoint until it is done.
  const applyRes = await owner.request('/admin/update/apply', { method: 'POST', form: [['_csrf', owner.lastCsrf], ['confirm', '1']], headers: { accept: 'application/json' } });
  assert.equal(applyRes.status, 202);
  assert.ok(await waitFor(() => updater.snapshot().status === 'done'), 'update finished in the background');
  const done = JSON.parse((await owner.get('/admin/update/status')).text);
  assert.equal(done.status, 'done');
  assert.equal(done.currentVersion, '1.1.0');
  assert.equal(done.restartRequired, true);
  assert.equal(done.restartCommand, 'sudo systemctl restart vxpanel');
  assert.equal(done.summary.statusLabel, 'Done');
  assert.match(done.summary.message, /Restart the panel to load v1\.1\.0/);
  assert.match(done.log, /npm install --omit=dev/);
  assert.equal(fs.readFileSync(path.join(root, '.env'), 'utf8'), 'SESSION_SECRET=keep-me\n');
  assert.equal(fs.readFileSync(path.join(root, 'data', 'db.json'), 'utf8'), '{"users":[]}');

  // Both actions are in the audit log and its update filter.
  assert.ok(await waitFor(() => srv.store.auditEntries({ action: 'update.apply' }).total === 1), 'apply audit entry exists');
  assert.equal(srv.store.auditEntries({ action: 'update.check' }).total, 1);
  const audit = await owner.get('/admin/audit?group=update.');
  assert.match(audit.text, /Checked for panel updates/);
  assert.match(audit.text, /Installed panel update/);
  assert.match(audit.text, /Update available: v1\.1\.0/);

  // The page now shows the installed version, the restart note and the log.
  const pageHtml = (await owner.get('/admin/update')).text;
  assert.match(pageHtml, /data-update-installed>v1\.1\.0</);
  assert.match(pageHtml, /Restart required/);
  assert.match(pageHtml, /npm install --omit=dev/);
});
