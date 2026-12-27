'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { startTestServer, OWNER_PASSWORD } = require('./helpers');
const { demoServers } = require('../src/demoServers');
const { demoSeries, demoMetrics, sparkGeometry, METRICS, POINTS } = require('../src/demometrics');
const { sampleConsoleLines, bootLines, versionLines } = require('../src/consolePreview');

const ROOT = path.resolve(__dirname, '..');

test('demo resource curves are deterministic, calm and stay in range', () => {
  const servers = demoServers();
  assert.equal(servers.length, 3);
  for (const server of servers) {
    const metrics = demoMetrics(server);
    assert.equal(metrics.length, METRICS.length);
    for (const metric of metrics) {
      assert.equal(metric.demo, true);
      assert.equal(metric.series.length, POINTS);
      assert.ok(metric.series.every((value) => value >= 0 && value <= 100), 'values stay in 0..100');
      for (let i = 1; i < metric.series.length; i += 1) {
        const delta = Math.abs(metric.series[i] - metric.series[i - 1]);
        assert.ok(delta <= 4, `${server.id} ${metric.key} moves gently (delta ${delta})`);
      }
      assert.deepEqual(demoSeries(server, METRICS.find((m) => m.key === metric.key)), metric.series, 'same input, same curve');
      assert.equal(metric.latest, Math.round(metric.series[metric.series.length - 1]));
      assert.match(metric.note, /demo/i);
    }
  }
  const first = demoMetrics(servers[0]);
  const second = demoMetrics(servers[1]);
  assert.notDeepEqual(first[0].series, second[0].series, 'each sample server has its own curve');

  const geo = sparkGeometry(first[0].series);
  assert.equal(geo.line.split(' ').length, POINTS);
  assert.ok(geo.area.startsWith(geo.line), 'the filled area follows the line');
  assert.match(geo.area, /^[\d.,\s-]+$/);
});

test('console preview sample lines and boot text are clearly marked', () => {
  const lines = sampleConsoleLines(demoServers()[0]);
  const levels = new Set(lines.map((line) => line.level));
  assert.ok(levels.has('info') && levels.has('warn') && levels.has('error'), 'all three log levels exist');
  for (const line of lines) {
    assert.match(line.ts, /^\d{2}:\d{2}:\d{2}$/, 'every line has a timestamp');
    assert.ok(line.text.length > 0);
  }
  const warn = lines.filter((line) => line.level !== 'info');
  for (const line of warn) assert.match(line.text, /sample line, not a real event/);
  assert.deepEqual(sampleConsoleLines(demoServers()[0]), lines, 'sample lines are stable');

  const boot = bootLines('9.9.9');
  assert.match(boot[0].text, /VxPanel v9\.9\.9/);
  assert.match(boot.map((line) => line.text).join('\n'), /Vxwings node daemon\s+not built/);
  const version = versionLines('9.9.9');
  assert.match(version[0].text, /VxPanel v9\.9\.9 · VxPanel License 1\.0 · Made by Vxlancity and xTobiiLive/);
});

test('server pages show demo sparklines and stay an honest preview', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  await srv.addUser({ name: 'Ada Owner', email: 'owner@example.com', password: OWNER_PASSWORD, roleSlug: 'owner' });
  const c = srv.client();
  await c.login('owner@example.com', OWNER_PASSWORD);

  const list = await c.get('/servers');
  assert.equal(list.status, 200);
  assert.match(list.text, /Server management is coming soon/);
  assert.match(list.text, /Interface preview/);
  assert.match(list.text, /Not connected/);
  assert.match(list.text, /Demo values · not measured/);
  assert.match(list.text, /class="spark-row"/);
  assert.equal((list.text.match(/class="spark-mini"/g) || []).length, 9, 'three mini sparklines per sample server');
  assert.equal((list.text.match(/status-dot--demo/g) || []).length, 3, 'each sample card has a pulsing demo dot');
  assert.match(list.text, /aria-label="Demo curve for CPU load: about \d+% \(sample values, not measured\)"/);
  assert.match(list.text, /About|about/);

  const overview = await c.get('/servers/demo-survival');
  assert.equal(overview.status, 200);
  assert.match(overview.text, /Demo resource curves/);
  assert.match(overview.text, /They are not readings from a machine/);
  assert.equal((overview.text.match(/class="spark"/g) || []).length, 3, 'one curve each for CPU, memory and disk');
  assert.match(overview.text, /allocated when live/);
  assert.match(overview.text, /Not connected/, 'the server status stays Not connected');
});

test('console preview has levels, timestamps, filters, history and the vxpanel easter egg', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  await srv.addUser({ name: 'Ada Owner', email: 'owner@example.com', password: OWNER_PASSWORD, roleSlug: 'owner' });
  const c = srv.client();
  await c.login('owner@example.com', OWNER_PASSWORD);

  const res = await c.get('/servers/demo-survival?tab=console');
  assert.equal(res.status, 200);
  assert.match(res.text, /Console preview\. No server is connected\./);
  assert.match(res.text, /Interface preview/);
  assert.match(res.text, /class="log-line log-line--info"/);
  assert.match(res.text, /class="log-line log-line--warn"/);
  assert.match(res.text, /class="log-line log-line--error"/);
  assert.match(res.text, /class="log-ts">\d{2}:\d{2}:\d{2}</);
  assert.match(res.text, /data-console-search/);
  assert.match(res.text, /data-console-level="all"/);
  assert.match(res.text, /data-console-level="warn"/);
  assert.match(res.text, /data-console-level="error"/);
  assert.match(res.text, /data-console-empty hidden/);
  assert.match(res.text, /data-console-form/);
  assert.match(res.text, /id="console-cmd"[^>]*placeholder="Preview command line · type vxpanel --help"/);
  assert.match(res.text, /type="submit" disabled title="No server is connected"/);
  assert.match(res.text, /Preview command line: nothing is sent to a server/);
  assert.match(res.text, /id="console-boot"/);
  assert.match(res.text, /VxPanel v[\d.]+ · boot log/);
  assert.match(res.text, /Easter egg found\. Hello from Vxlancity and xTobiiLive\./);
  assert.match(res.text, /id="console-version"/);
  assert.match(res.text, /VxPanel License 1\.0/);

  // The client-side script carries the palette, skeleton, history and easter egg logic.
  const script = fs.readFileSync(path.join(ROOT, 'public', 'js', 'app.js'), 'utf8');
  assert.match(script, /vxpanel --help/);
  assert.match(script, /vxpanel --version/);
  assert.match(script, /console-boot/);
  assert.match(script, /ArrowUp/);
  assert.match(script, /ArrowDown/);
  assert.match(script, /'k'/);
  assert.match(script, /aria-activedescendant/);
  assert.match(script, /is-navigating/);
});

test('command palette, skeleton and dark color scheme are in the layout', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  await srv.addUser({ name: 'Ada Owner', email: 'owner@example.com', password: OWNER_PASSWORD, roleSlug: 'owner' });
  await srv.addUser({ name: 'Max Member', email: 'member@example.com', password: 'member-password-123', roleSlug: 'member' });
  const owner = srv.client();
  await owner.login('owner@example.com', OWNER_PASSWORD);

  const res = await owner.get('/');
  assert.equal(res.status, 200);
  assert.match(res.text, /<meta name="color-scheme" content="dark">/);
  assert.match(res.text, /data-palette hidden/);
  assert.match(res.text, /role="dialog" aria-modal="true" aria-label="Command palette"/);
  assert.match(res.text, /data-palette-open/);
  assert.match(res.text, /aria-label="Search pages and servers"/);
  assert.match(res.text, /data-palette-input/);
  assert.match(res.text, /data-palette-list/);
  assert.match(res.text, /data-palette-empty hidden/);
  assert.match(res.text, /data-route-skeleton/);
  assert.match(res.text, /class="route-bar"/);
  assert.match(res.text, /class="sk sk-card"/);

  const data = /<script type="application\/json" id="vx-palette-data">([\s\S]*?)<\/script>/.exec(res.text);
  assert.ok(data, 'palette data block exists');
  const items = JSON.parse(data[1]);
  const hrefs = items.map((item) => item.href);
  assert.ok(hrefs.includes('/'), 'dashboard page is searchable');
  assert.ok(hrefs.includes('/servers'), 'servers page is searchable');
  assert.ok(hrefs.includes('/settings'), 'settings page is searchable');
  assert.ok(hrefs.includes('/servers/demo-survival'), 'sample servers are searchable');
  assert.ok(items.every((item) => item.label && item.hint && item.href), 'each palette entry has a label, hint and link');
  assert.equal(items.some((item) => item.label === 'Survival SMP'), true);

  const member = srv.client();
  await member.login('member@example.com', 'member-password-123');
  const memberRes = await member.get('/');
  const memberData = /<script type="application\/json" id="vx-palette-data">([\s\S]*?)<\/script>/.exec(memberRes.text);
  const memberHrefs = JSON.parse(memberData[1]).map((item) => item.href);
  assert.ok(memberHrefs.includes('/servers/demo-cs2'), 'members can jump to servers');
  assert.equal(memberHrefs.some((href) => href.startsWith('/admin') || href === '/users'), false, 'palette only lists pages the user may open');

  // No accent color picker in the settings.
  const settings = await owner.get('/settings');
  assert.doesNotMatch(settings.text, /type="color"/);
  assert.doesNotMatch(settings.text, /name="accent/i);
  assert.doesNotMatch(settings.text, /accent color/i);
});

test('empty states use the repo artwork and the credit watermark stays', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  await srv.addUser({ name: 'Ada Owner', email: 'owner@example.com', password: OWNER_PASSWORD, roleSlug: 'owner' });
  const c = srv.client();
  await c.login('owner@example.com', OWNER_PASSWORD);

  const dash = await c.get('/');
  assert.match(dash.text, /<img class="empty-art" src="\/assets\/img\/empty\/servers\.svg" width="160" height="96" alt="" loading="lazy">/);
  assert.match(dash.text, /No server is connected yet/);
  assert.match(dash.text.replace(/<[^>]*>/g, ''), /Made by Vxlancity and xTobiiLive/);

  const files = await c.get('/servers/demo-survival?tab=files');
  assert.match(files.text, /\/assets\/img\/empty\/files\.svg/);
  const backups = await c.get('/servers/demo-survival?tab=backups');
  assert.match(backups.text, /\/assets\/img\/empty\/backups\.svg/);
  const api = await c.get('/settings?tab=api');
  assert.match(api.text, /\/assets\/img\/empty\/key\.svg/);
  assert.match(api.text, /No API keys yet/);

  const dir = path.join(ROOT, 'public', 'img', 'empty');
  const artFiles = fs.readdirSync(dir).sort();
  assert.deepEqual(artFiles, ['activity.svg', 'backups.svg', 'files.svg', 'generic.svg', 'key.svg', 'servers.svg', 'users.svg']);
  for (const file of artFiles) {
    const svg = fs.readFileSync(path.join(dir, file), 'utf8');
    assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 160 96"/);
    assert.doesNotMatch(svg, /href=|url\(|https?:\/\/(?!www\.w3\.org)/, `${file} has no external references`);
  }

  const served = await fetch(`${srv.base}/assets/img/empty/files.svg`);
  assert.equal(served.status, 200);
  assert.match(served.headers.get('content-type') || '', /svg/);
});
