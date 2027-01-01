'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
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
const { githubFake, fakeRunner, makeRoot, cleanRepo } = require('./updater-helpers');

const ROOT = path.resolve(__dirname, '..');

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

