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
  normalizeChannel,
  readLocalVersion,
  describeState,
  createUpdater,
  NIGHTLY_WARNING,
} = require('../src/updater');
const { startTestServer, OWNER_PASSWORD, ADMIN_PASSWORD, MEMBER_PASSWORD } = require('./helpers');

const ROOT = path.resolve(__dirname, '..');

/**
 * Fake GitHub API. `spec` holds the tag list (stable) and main package.json +
 * newest commit (nightly). Set `fail` to a status code or 'network' to test errors.
 */
function githubFake(spec = {}) {
  const tags = spec.tags || [{ name: 'v0.0.2', commit: { sha: 'abc1234def5678901234567890abcdef12345678' } }];
  const mainVersion = spec.mainVersion || '0.0.2';
  const mainCommit = spec.mainCommit || { sha: 'def5678abc1234567890abcdef12345678abc123', commit: { committer: { date: '2026-12-22T09:00:00Z' } } };
  const tagDates = spec.tagDates || { abc1234def5678901234567890abcdef12345678: '2026-12-20T10:00:00Z' };
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    if (spec.fail === 'network') throw new Error('getaddrinfo ENOTFOUND');
    if (typeof spec.fail === 'number') return { status: spec.fail, ok: false, json: async () => ({}) };
    if (url.includes('/tags')) return { status: 200, ok: true, json: async () => tags };
    if (url.includes('/contents/package.json')) {
      return { status: 200, ok: true, json: async () => ({ content: Buffer.from(JSON.stringify({ name: 'vxpanel', version: mainVersion }), 'utf8').toString('base64') }) };
    }
    if (url.includes('/commits?')) return { status: 200, ok: true, json: async () => [mainCommit] };
    const commitMatch = /\/commits\/([0-9a-f]+)$/i.exec(url);
    if (commitMatch) {
      const date = tagDates[commitMatch[1]];
      if (!date) return { status: 404, ok: false, json: async () => ({}) };
      return { status: 200, ok: true, json: async () => ({ sha: commitMatch[1], commit: { committer: { date } } }) };
    }
    return { status: 404, ok: false, json: async () => ({}) };
  };
  fetchImpl.calls = calls;
  return fetchImpl;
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

function makeRoot({ version = '0.0.1' } = {}) {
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
  'rev-parse HEAD': { code: 0, stdout: '1111111aaaa2222bbbb3333cccc4444dddd5555\n' },
  'ls-tree': { code: 0, stdout: 'package.json\nsrc/app.js\nserver.js\n' },
  'git fetch': { code: 0, stdout: '', stderr: 'From https://github.com/Vxlancity/VxPanel' },
  'git pull': { code: 0, stdout: 'Fast-forward\n', stderr: '' },
  'git checkout': { code: 0, stdout: '', stderr: '' },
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


test('version comparison handles 0.0.x ordering, prefixes, prereleases and bad input', () => {
  assert.deepEqual(parseVersion('v0.0.1'), { major: 0, minor: 0, patch: 1, prerelease: '' });
  assert.deepEqual(parseVersion('0.0.10'), { major: 0, minor: 0, patch: 10, prerelease: '' });
  assert.deepEqual(parseVersion('0.0.2-beta.1'), { major: 0, minor: 0, patch: 2, prerelease: 'beta.1' });
  assert.equal(parseVersion('1.2'), null);
  assert.equal(parseVersion('latest'), null);
  assert.equal(parseVersion(null), null);

  // The 0.0.x scheme compares numbers, not text: 0.0.10 is newer than 0.0.9.
  assert.equal(compareVersions('0.0.10', '0.0.9'), 1);
  assert.equal(compareVersions('0.0.9', '0.0.10'), -1);
  assert.equal(compareVersions('0.0.1', '0.0.1'), 0);
  assert.equal(compareVersions('v0.0.1', '0.0.1'), 0);
  assert.equal(compareVersions('0.0.1', '0.0.2'), -1);
  assert.equal(compareVersions('0.0.2', '0.0.10'), -1);
  assert.equal(compareVersions('0.0.10', '0.0.11'), -1);
  assert.equal(compareVersions('0.0.1', '0.0.0'), 1);
  assert.equal(compareVersions('0.1.0', '0.0.99'), 1);
  assert.equal(compareVersions('1.0.0', '0.0.10'), 1);
  assert.equal(compareVersions('0.0.2-beta', '0.0.2'), -1);
  assert.equal(compareVersions('0.0.2', '0.0.2-beta'), 1);
  assert.equal(compareVersions('nope', '0.0.1'), null);

  assert.equal(isNewer('0.0.2', '0.0.1'), true);
  assert.equal(isNewer('0.0.10', '0.0.9'), true);
  assert.equal(isNewer('0.0.1', '0.0.1'), false);
  assert.equal(isNewer('0.0.9', '0.0.10'), false);
  assert.equal(isNewer('0.0.1', '0.0.2'), false);
  assert.equal(isNewer('bad', '0.0.1'), null);

  assert.equal(normalizeChannel('nightly'), 'nightly');
  assert.equal(normalizeChannel('Stable'), 'stable');
  assert.equal(normalizeChannel('beta'), 'stable');
  assert.equal(normalizeChannel(undefined), 'stable');

  // The panel follows the 0.0.x scheme: the repo version is 0.0.3.
  const pkg = require('../package.json');
  const lock = require('../package-lock.json');
  assert.equal(readLocalVersion(ROOT), pkg.version);
  assert.equal(pkg.version, '0.0.3', 'the panel version is 0.0.3');
  assert.equal(lock.version, '0.0.3', 'the lockfile carries the same version');
  assert.equal(lock.packages[''].version, '0.0.3', 'the lockfile root package carries the same version');
  assert.match(pkg.version, /^0\.0\.\d+$/, 'versions use the 0.0.x scheme');
  assert.equal(readLocalVersion(path.join(ROOT, 'does-not-exist')), null);
});

test('Stable channel reads the newest release tag and reports honestly', async () => {
  const root = makeRoot({ version: '0.0.1' });
  const fake = githubFake({
    tags: [
      { name: 'latest', commit: { sha: 'notsemver' } },
      { name: 'v0.0.1', commit: { sha: 'oldtag000111222333444555' } },
      { name: 'v0.0.2', commit: { sha: 'smalltag000111222333444' } },
      { name: 'v0.0.9', commit: { sha: 'midTag000111222333444' } },
      { name: 'v0.0.10', commit: { sha: 'abc1234def5678901234567890abcdef12345678' } },
    ],
    tagDates: { abc1234def5678901234567890abcdef12345678: '2026-12-20T10:00:00Z' },
  });
  const updater = createUpdater({ root, version: '0.0.1', channel: 'stable', fetchImpl: fake, run: fakeRunner(cleanRepo) });
  const res = await updater.check();
  assert.equal(res.ok, true);
  const s = updater.snapshot();
  assert.equal(s.status, 'idle');
  assert.equal(s.channel, 'stable');
  assert.equal(s.checkedChannel, 'stable');
  assert.equal(s.latestVersion, '0.0.10', 'highest version tag wins: 0.0.10 beats 0.0.9 and the first list entry');
  assert.equal(s.releaseTag, 'v0.0.10');
  assert.equal(s.releaseCommit, 'abc1234');
  assert.equal(s.releaseDate, '2026-12-20T10:00:00Z');
  assert.equal(s.updateAvailable, true);
  assert.match(s.log, /Checked GitHub \(Stable\): installed v0\.0\.1, newest tag v0\.0\.10 \(v0\.0\.10, commit abc1234\)/);
  const d = describeState(s);
  assert.equal(d.channelLabel, 'Stable');
  assert.equal(d.channel, 'stable');
  assert.equal(d.canApply, true);
  assert.equal(d.tone, 'accent');
  assert.match(d.message, /Update available on Stable: v0\.0\.10 \(commit abc1234, 20 Dec 2026\) is newer than the installed v0\.0\.1/);
  assert.match(d.channelNote, /release tag/);

  const same = createUpdater({ root, version: '0.0.10', channel: 'stable', fetchImpl: fake, run: fakeRunner(cleanRepo) });
  await same.check();
  assert.equal(same.snapshot().updateAvailable, true, 'same version but a different commit than the local checkout is still an update');
  const sameCommit = createUpdater({
    root,
    version: '0.0.10',
    channel: 'stable',
    fetchImpl: fake,
    run: fakeRunner({ ...cleanRepo, 'rev-parse HEAD': { code: 0, stdout: 'abc1234def5678901234567890abcdef12345678\n' } }),
  });
  await sameCommit.check();
  assert.equal(sameCommit.snapshot().updateAvailable, false);
  assert.match(describeState(sameCommit.snapshot()).message, /newest Stable version\. Installed and newest are both v0\.0\.10/);

  const ahead = createUpdater({ root, version: '0.0.99', channel: 'stable', fetchImpl: fake, run: fakeRunner(cleanRepo) });
  await ahead.check();
  assert.equal(ahead.snapshot().updateAvailable, false);
  assert.match(describeState(ahead.snapshot()).message, /Installed v0\.0\.99, newest on GitHub v0\.0\.10/);

  const noTags = createUpdater({ root, version: '0.0.1', channel: 'stable', fetchImpl: githubFake({ tags: [{ name: 'beta', commit: { sha: 'x' } }] }), run: fakeRunner(cleanRepo) });
  const noTagsRes = await noTags.check();
  assert.equal(noTagsRes.ok, false);
  assert.equal(noTags.snapshot().status, 'failed');
  assert.match(noTags.snapshot().error, /No stable release tag was found in Vxlancity\/VxPanel/);
  assert.equal(noTags.snapshot().updateAvailable, null);
  assert.equal(describeState(noTags.snapshot()).canApply, false);

  const offline = createUpdater({ root, version: '0.0.1', channel: 'stable', fetchImpl: githubFake({ fail: 'network' }), run: fakeRunner(cleanRepo) });
  await offline.check();
  assert.equal(offline.snapshot().status, 'failed');
  assert.match(offline.snapshot().error, /Could not reach GitHub/);

  const limited = createUpdater({ root, version: '0.0.1', channel: 'stable', fetchImpl: githubFake({ fail: 403 }), run: fakeRunner(cleanRepo) });
  await limited.check();
  assert.equal(limited.snapshot().status, 'failed');
  assert.match(limited.snapshot().error, /rate limit/i);

  fs.rmSync(root, { recursive: true, force: true });
});

test('Nightly channel reads the newest commit on main and warns about test versions', async () => {
  const root = makeRoot({ version: '0.0.1' });

  const newer = createUpdater({ root, version: '0.0.1', channel: 'nightly', fetchImpl: githubFake({ mainVersion: '0.0.3' }), run: fakeRunner(cleanRepo) });
  await newer.check();
  const s = newer.snapshot();
  assert.equal(s.channel, 'nightly');
  assert.equal(s.latestVersion, '0.0.3');
  assert.equal(s.releaseCommit, 'def5678');
  assert.equal(s.releaseDate, '2026-12-22T09:00:00Z');
  assert.equal(s.releaseTag, null);
  assert.equal(s.localCommit, '1111111');
  assert.equal(s.updateAvailable, true);
  assert.match(s.log, /Checked GitHub \(Nightly\): installed v0\.0\.1 \(commit 1111111\), newest main v0\.0\.3 \(commit def5678\)/);
  const d = describeState(s);
  assert.equal(d.channelLabel, 'Nightly');
  assert.equal(d.tone, 'accent');
  assert.equal(d.canApply, true);
  assert.match(d.message, /Update available on Nightly: v0\.0\.3 \(commit def5678, 22 Dec 2026\)/);
  assert.match(d.channelNote, /Nightly follows every new commit on main and can contain unfinished test builds\./);
  assert.equal(d.channelWarning, NIGHTLY_WARNING);
  assert.match(d.channelWarning, /Nightly follows every new commit on main and can contain unfinished test builds\. Things can break, stop working or change without notice\./);
  assert.match(d.channelWarning, /For major security issues, the VxPanel developers reserve the right to put all panels into maintenance mode until a fix is available\./);
  assert.equal((d.channelNote.match(/Nightly follows every new commit on main/g) || []).length, 1, 'Nightly text is not repeated');
  assert.equal((d.channelNote.match(/unfinished test builds/g) || []).length, 1, 'unfinished builds are named once');
  assert.match(d.channelNote, /until a fix is available\. Use Stable for releases\.$/);
  assert.equal(d.channelWarning.includes('Use Stable for releases'), false, 'the confirm dialog text has no Stable closing line');
  assert.equal(describeState({ ...s, channel: 'stable' }).channelWarning, null, 'no Nightly warning on Stable');

  // Same version, new commit on main: Nightly still offers the update.
  const newCommit = createUpdater({ root, version: '0.0.1', channel: 'nightly', fetchImpl: githubFake({ mainVersion: '0.0.1' }), run: fakeRunner(cleanRepo) });
  await newCommit.check();
  assert.equal(newCommit.snapshot().updateAvailable, true, 'every new commit counts on Nightly');
  assert.match(describeState(newCommit.snapshot()).message, /Update available on Nightly: v0\.0\.1 \(commit def5678/);

  // Same version and same commit: up to date.
  const sameCommit = createUpdater({
    root,
    version: '0.0.1',
    channel: 'nightly',
    fetchImpl: githubFake({ mainVersion: '0.0.1', mainCommit: { sha: '1111111aaaa2222bbbb3333cccc4444dddd5555', commit: { committer: { date: '2026-12-22T09:00:00Z' } } } }),
    run: fakeRunner(cleanRepo),
  });
  await sameCommit.check();
  assert.equal(sameCommit.snapshot().updateAvailable, false);
  assert.match(describeState(sameCommit.snapshot()).message, /newest Nightly version\. Installed and newest are both v0\.0\.1 \(commit 1111111\)/);

  // Without a git checkout the version alone decides.
  const noGit = createUpdater({
    root,
    version: '0.0.1',
    channel: 'nightly',
    fetchImpl: githubFake({ mainVersion: '0.0.1' }),
    run: fakeRunner({ ...cleanRepo, 'rev-parse HEAD': { code: 128, stdout: '', stderr: 'fatal: not a git repository' } }),
  });
  await noGit.check();
  assert.equal(noGit.snapshot().localCommit, null);
  assert.equal(noGit.snapshot().updateAvailable, false);

  const broken = createUpdater({ root, version: '0.0.1', channel: 'nightly', fetchImpl: githubFake({ mainVersion: 'not-a-version' }), run: fakeRunner(cleanRepo) });
  await broken.check();
  assert.equal(broken.snapshot().status, 'failed');
  assert.match(broken.snapshot().error, /without a valid version/);

  fs.rmSync(root, { recursive: true, force: true });
});

test('channel switch keeps the choice, drops old results and is shown in the status text', async () => {
  const root = makeRoot({ version: '0.0.1' });
  const updater = createUpdater({ root, version: '0.0.1', fetchImpl: githubFake(), run: fakeRunner(cleanRepo) });
  assert.equal(updater.snapshot().channel, 'stable');
  await updater.check();
  assert.equal(updater.snapshot().updateAvailable, true);
  assert.equal(updater.snapshot().checkedChannel, 'stable');

  updater.setChannel('nightly');
  assert.equal(updater.snapshot().channel, 'nightly');
  assert.equal(updater.snapshot().updateAvailable, null, 'old check result is dropped on a channel change');
  assert.equal(updater.snapshot().latestVersion, null);
  assert.equal(updater.snapshot().checkedChannel, null);
  assert.match(updater.snapshot().log, /Channel set to Nightly\./);
  assert.match(describeState(updater.snapshot()).message, /newest Nightly version/);

  // Applying after a channel change without a new check is refused.
  const res = await updater.apply('nightly');
  assert.equal(res.ok, false);
  assert.match(res.error, /Check for updates first/);

  updater.setChannel('nightly');
  assert.equal((updater.snapshot().log.match(/Channel set to Nightly\./g) || []).length, 1, 'same channel does not log again');
  updater.setChannel('nonsense');
  assert.equal(updater.snapshot().channel, 'stable', 'unknown channel falls back to stable');
  fs.rmSync(root, { recursive: true, force: true });
});

test('Stable update checks out the release tag on main, installs deps and keeps secrets and data', async () => {
  const root = makeRoot({ version: '0.0.1' });
  let updater = null;
  const statusDuring = {};
  const run = fakeRunner({
    ...cleanRepo,
    'git checkout': () => {
      statusDuring.checkout = updater.snapshot().status;
      fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'vxpanel', version: '0.0.2' }));
      return { code: 0, stdout: 'Switched to a new branch main\n', stderr: '' };
    },
    'npm install': () => {
      statusDuring.install = updater.snapshot().status;
      return { code: 0, stdout: 'added 1 package', stderr: '' };
    },
  });
  updater = createUpdater({
    root,
    version: '0.0.1',
    channel: 'stable',
    fetchImpl: githubFake(),
    run,
    restart: { command: 'sudo systemctl restart vxpanel', text: 'Run this on the host:' },
  });
  await updater.check();
  const result = await updater.apply();
  assert.equal(result.ok, true);
  const s = updater.snapshot();
  assert.equal(s.status, 'done');
  assert.equal(s.currentVersion, '0.0.2');
  assert.equal(s.error, null);
  assert.equal(s.restartRequired, true);
  assert.equal(s.restartCommand, 'sudo systemctl restart vxpanel');
  assert.equal(s.previousCommit, '1111111');
  assert.equal(statusDuring.checkout, 'downloading');
  assert.equal(statusDuring.install, 'installing');
  assert.match(s.log, /Update started \(Stable tag v0\.0\.2\): v0\.0\.1 → v0\.0\.2\./);
  assert.match(s.log, /git fetch --prune --tags origin/);
  assert.match(s.log, /git checkout -B main refs\/tags\/v0\.0\.2/);
  assert.match(s.log, /Roll back with: git -C ".*" checkout -B main 1111111aaaa2222bbbb3333cccc4444dddd5555/);
  assert.match(s.log, /Installed v0\.0\.2 from the Stable tag v0\.0\.2/);
  assert.match(s.log, /Restart required: sudo systemctl restart vxpanel/);
  assert.equal(run.calls.some((c) => c.includes('git pull')), false, 'Stable checks out the tag instead of pulling main');
  assert.equal(fs.readFileSync(path.join(root, '.env'), 'utf8'), 'SESSION_SECRET=keep-me\n');
  assert.equal(fs.readFileSync(path.join(root, 'data', 'db.json'), 'utf8'), '{"users":[]}');
  const d = describeState(s);
  assert.equal(d.statusLabel, 'Done');
  assert.equal(d.message, 'Update installed from the Stable channel. Restart the panel to load v0.0.2.');
  assert.equal(d.canApply, false);
  fs.rmSync(root, { recursive: true, force: true });
});

test('Nightly update fast-forwards main, keeps the previous commit and asks for a restart', async () => {
  const root = makeRoot({ version: '0.0.1' });
  let updater = null;
  const statusDuring = {};
  const run = fakeRunner({
    ...cleanRepo,
    'git pull': () => {
      statusDuring.pull = updater.snapshot().status;
      fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'vxpanel', version: '0.0.3' }));
      return { code: 0, stdout: 'Fast-forward\n', stderr: '' };
    },
    'npm install': () => {
      statusDuring.install = updater.snapshot().status;
      return { code: 0, stdout: 'added 1 package', stderr: '' };
    },
  });
  updater = createUpdater({ root, version: '0.0.1', channel: 'nightly', fetchImpl: githubFake({ mainVersion: '0.0.3' }), run });
  await updater.check();
  const result = await updater.apply();
  assert.equal(result.ok, true);
  const s = updater.snapshot();
  assert.equal(s.status, 'done');
  assert.equal(s.currentVersion, '0.0.3');
  assert.equal(s.channel, 'nightly');
  assert.equal(s.restartRequired, true);
  assert.equal(s.previousCommit, '1111111');
  assert.equal(statusDuring.pull, 'downloading');
  assert.equal(statusDuring.install, 'installing');
  assert.match(s.log, /Update started \(Nightly\): v0\.0\.1 → v0\.0\.3\./);
  assert.match(s.log, /git fetch --prune origin main/);
  assert.match(s.log, /git pull --ff-only origin main/);
  assert.match(s.log, /Installed v0\.0\.3 from main \(Nightly\)/);
  assert.equal(run.calls.some((c) => c.includes('git checkout')), false, 'Nightly does not check out tags');
  const joined = run.calls.join('\n');
  assert.match(joined, /npm install --omit=dev --no-audit --no-fund/);
  assert.equal(fs.readFileSync(path.join(root, '.env'), 'utf8'), 'SESSION_SECRET=keep-me\n');
  assert.equal(fs.readFileSync(path.join(root, 'data', 'db.json'), 'utf8'), '{"users":[]}');
  const d = describeState(s);
  assert.equal(d.restartRequired, true);
  assert.equal(d.message, 'Update installed from the Nightly channel. Restart the panel to load v0.0.3.');
  fs.rmSync(root, { recursive: true, force: true });
});

test('update refuses to run on local changes, a missing git checkout or a wrong branch', async () => {
  const root = makeRoot({ version: '0.0.1' });

  const dirtyRun = fakeRunner({ ...cleanRepo, 'status --porcelain': { code: 0, stdout: ' M src/app.js\n M README.md\n' } });
  const dirty = createUpdater({ root, version: '0.0.1', channel: 'nightly', fetchImpl: githubFake(), run: dirtyRun });
  await dirty.check();
  const resDirty = await dirty.apply();
  assert.equal(resDirty.ok, false);
  assert.equal(dirty.snapshot().status, 'failed');
  assert.match(dirty.snapshot().error, /Local changes found in 2 files/);
  assert.equal(dirtyRun.calls.some((c) => c.includes('git pull')), false, 'no pull after local changes');
  assert.equal(dirtyRun.calls.some((c) => c.includes('git checkout')), false, 'no checkout after local changes');
  assert.equal(dirty.snapshot().restartRequired, false);
  assert.equal(describeState(dirty.snapshot()).tone, 'danger');

  const nogitRun = fakeRunner({ ...cleanRepo, '--is-inside-work-tree': { code: 128, stdout: '', stderr: 'fatal: not a git repository' } });
  const nogit = createUpdater({ root, version: '0.0.1', channel: 'stable', fetchImpl: githubFake(), run: nogitRun });
  await nogit.check();
  await nogit.apply();
  assert.equal(nogit.snapshot().status, 'failed');
  assert.match(nogit.snapshot().error, /not a git checkout/);
  assert.equal(nogitRun.calls.some((c) => c.includes('git fetch')), false);

  const wrongBranchRun = fakeRunner({ ...cleanRepo, '--abbrev-ref HEAD': { code: 0, stdout: 'feature/test\n' } });
  const wrongBranch = createUpdater({ root, version: '0.0.1', channel: 'nightly', fetchImpl: githubFake(), run: wrongBranchRun });
  await wrongBranch.check();
  await wrongBranch.apply();
  assert.equal(wrongBranch.snapshot().status, 'failed');
  assert.match(wrongBranch.snapshot().error, /branch "feature\/test", not main/);
  assert.equal(wrongBranchRun.calls.some((c) => c.includes('git pull')), false);

  fs.rmSync(root, { recursive: true, force: true });
});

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

  // Admin pages use the admin layout with its own sidebar and "Back to panel".
  for (const pathname of ['/admin', '/admin/users', '/admin/roles', '/admin/system', '/admin/update', '/admin/audit']) {
    const page = await owner.get(pathname);
    assert.equal(page.status, 200, pathname);
    for (const marker of ['class="app-html admin-html"', 'class="app-body admin-body"', 'class="admin-side"', 'class="admin-nav"', 'admin-nav-item', 'Admin area', 'Back to panel', 'data-admin-toggle', 'data-admin-close', '/assets/img/vx-mark.svg', 'href="/"']) {
      assert.ok(page.text.includes(marker), `${pathname} has ${marker}`);
    }
    for (const panelMarker of ['class="topbar"', 'class="dock"', 'class="rail-scrim"', 'class="subnav"']) {
      assert.equal(page.text.includes(panelMarker), false, `${pathname} must not carry the panel chrome ${panelMarker}`);
    }
    const side = /<nav class="admin-nav"[^>]*>([\s\S]*?)<\/nav>/.exec(page.text);
    assert.ok(side, `${pathname} has the admin sidebar nav`);
    const labels = [...side[1].matchAll(/<span>([^<]+)<\/span>/g)].map((m) => m[1]);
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
