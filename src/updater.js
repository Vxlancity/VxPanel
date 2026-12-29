'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');

/**
 * Panel updater with two channels.
 *
 * Stable  – the newest version tag (GitHub tag like v0.0.1 in the public
 *           Vxlancity/VxPanel repository. The update checks out that tag on
 *           the main branch.
 * Nightly – the newest commit on main, including unfinished test versions.
 *           The update fast-forwards the main branch.
 *
 * Both channels refuse to run when the folder is not a clean git checkout on
 * main, and never touch .env or data/db.json. The panel process is not
 * restarted from inside itself; the result says "Restart required" with the
 * command to run and keeps the previous commit for a rollback.
 */

const REPO = 'Vxlancity/VxPanel';
const BRANCH = 'main';
const API_BASE = 'https://api.github.com';
const MAX_LOG = 4000;
const STATUSES = ['idle', 'checking', 'downloading', 'installing', 'done', 'failed'];
const BUSY_STATUSES = ['checking', 'downloading', 'installing'];
const CHANNELS = ['stable', 'nightly'];
const CHANNEL_LABELS = { stable: 'Stable', nightly: 'Nightly' };

function normalizeChannel(value) {
  return CHANNELS.includes(value) ? value : 'stable';
}

function parseVersion(value) {
  if (typeof value !== 'string') return null;
  const match = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(value.trim());
  if (!match) return null;
  return { major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]), prerelease: match[4] || '' };
}

function cleanVersion(value) {
  const parsed = parseVersion(value);
  if (!parsed) return null;
  return `${parsed.major}.${parsed.minor}.${parsed.patch}${parsed.prerelease ? `-${parsed.prerelease}` : ''}`;
}

/** Compare two version strings. Returns -1, 0, 1, or null for invalid input. */
function compareVersions(a, b) {
  const left = parseVersion(a);
  const right = parseVersion(b);
  if (!left || !right) return null;
  for (const part of ['major', 'minor', 'patch']) {
    if (left[part] !== right[part]) return left[part] > right[part] ? 1 : -1;
  }
  if (left.prerelease === right.prerelease) return 0;
  if (!left.prerelease) return 1;
  if (!right.prerelease) return -1;
  return left.prerelease > right.prerelease ? 1 : -1;
}

function isNewer(latest, current) {
  const result = compareVersions(latest, current);
  return result === null ? null : result > 0;
}

function readLocalVersion(root) {
  try {
    const raw = fs.readFileSync(path.join(root, 'package.json'), 'utf8');
    const pkg = JSON.parse(raw);
    return parseVersion(pkg.version) ? pkg.version : null;
  } catch {
    return null;
  }
}

function fileDigest(file) {
  try {
    return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  } catch {
    return null;
  }
}

const STATUS_LABELS = {
  idle: 'Idle',
  checking: 'Checking',
  downloading: 'Downloading',
  installing: 'Installing',
  done: 'Done',
  failed: 'Failed',
};

const NIGHTLY_WARNING =
  'Nightly contains unfinished test builds. Things can break, stop working or change without notice. For major security issues, the VxPanel developers reserve the right to put all panels into maintenance mode until a fix is available.';

const CHANNEL_NOTES = {
  stable: 'Stable uses the newest release tag (for example v0.0.1) in the GitHub repository.',
  nightly: `Nightly follows every new commit on main, including test versions that are not finished. ${NIGHTLY_WARNING} Use Stable for releases.`,
};

function shortDate(iso) {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${String(date.getUTCDate()).padStart(2, '0')} ${months[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

function shortSha(value) {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, 7) : null;
}

/** Turn a state snapshot into the words and flags the page and the JSON endpoint show. */
function describeState(state) {
  const busy = BUSY_STATUSES.includes(state.status);
  const channel = normalizeChannel(state.channel);
  const channelLabel = CHANNEL_LABELS[channel];
  let tone = 'muted';
  if (state.status === 'checking' || state.status === 'downloading' || state.status === 'installing') tone = 'warn';
  else if (state.status === 'done') tone = 'accent';
  else if (state.status === 'failed') tone = 'danger';
  else if (state.status === 'idle' && state.updateAvailable === true) tone = 'accent';

  let message;
  if (state.error) {
    message = state.error;
  } else if (state.status === 'checking') {
    message = `Checking GitHub for the newest ${channelLabel} version…`;
  } else if (state.status === 'downloading') {
    message = channel === 'stable' ? 'Fetching the Stable tag from GitHub and checking it out…' : 'Fetching the newest commit from main on GitHub…';
  } else if (state.status === 'installing') {
    message = 'Installing production dependencies with npm install --omit=dev…';
  } else if (state.status === 'done') {
    message = `Update installed from the ${channelLabel} channel. Restart the panel to load v${state.currentVersion}.`;
  } else if (state.updateAvailable === true) {
    const bits = [state.releaseCommit ? `commit ${state.releaseCommit}` : '', state.releaseDate ? shortDate(state.releaseDate) : ''].filter(Boolean);
    message = `Update available on ${channelLabel}: v${state.latestVersion}${bits.length ? ` (${bits.join(', ')})` : ''} is newer than the installed v${state.currentVersion}.`;
  } else if (state.updateAvailable === false) {
    if (state.latestVersion && state.latestVersion !== state.currentVersion) {
      message = `You are on the newest ${channelLabel} version. Installed v${state.currentVersion}, newest on GitHub v${state.latestVersion}.`;
    } else {
      message = `You are on the newest ${channelLabel} version. Installed and newest are both v${state.currentVersion}${state.releaseCommit ? ` (commit ${state.releaseCommit})` : ''}.`;
    }
  } else {
    message = `Not checked yet. Press “Check for updates” to ask GitHub for the newest ${channelLabel} version.`;
  }

  return {
    statusLabel: STATUS_LABELS[state.status] || 'Idle',
    tone,
    busy,
    canCheck: !busy,
    canApply: !busy && state.updateAvailable === true,
    message,
    channel,
    channelLabel,
    channelNote: CHANNEL_NOTES[channel],
    channelWarning: channel === 'nightly' ? NIGHTLY_WARNING : null,
    installedLine: `v${state.currentVersion}`,
    latestLine: state.latestVersion ? `v${state.latestVersion}` : '—',
    releaseLine: state.releaseDate || state.releaseCommit ? `${shortDate(state.releaseDate)}${state.releaseCommit ? ` · commit ${state.releaseCommit}` : ''}` : '—',
    checkedLine: state.checkedAt ? `${shortDate(state.checkedAt)} UTC` : 'Never',
    logText: state.log || 'No update run yet.',
    restartRequired: Boolean(state.restartRequired),
    restartCommand: state.restartCommand || null,
    restartText: state.restartText || '',
    previousCommit: state.previousCommit || null,
  };
}

/** Detect how this process was started so the restart hint is honest. */
function detectRestart() {
  if (process.env.INVOCATION_ID || process.env.JOURNAL_STREAM) {
    return {
      command: 'sudo systemctl restart vxpanel',
      text: 'The panel runs as the vxpanel systemd service. Run this command on the host:',
    };
  }
  return {
    command: 'sudo systemctl restart vxpanel',
    text: 'Stop the panel process and start it again to load the new code. On a systemd host:',
  };
}

function defaultRun(command, args, { cwd, timeoutMs = 120000 } = {}) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(command, args, { cwd, env: process.env, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (err) {
      resolve({ code: 127, stdout: '', stderr: err.message });
      return;
    }
    let stdout = '';
    let stderr = '';
    let settled = false;
    const finish = (code) => {
      if (settled) return;
      settled = true;
      resolve({ code, stdout, stderr });
    };
    const timer = setTimeout(() => {
      try {
        child.kill('SIGTERM');
      } catch {
        // The process already exited.
      }
      finish(124);
    }, timeoutMs);
    child.stdout.on('data', (chunk) => {
      stdout = (stdout + chunk.toString()).slice(-MAX_LOG);
    });
    child.stderr.on('data', (chunk) => {
      stderr = (stderr + chunk.toString()).slice(-MAX_LOG);
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      stderr = `${stderr}${err.message}`;
      finish(127);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      finish(code === null ? 1 : code);
    });
  });
}

function createUpdater(options = {}) {
  const root = options.root || process.cwd();
  const repo = options.repo || REPO;
  const branch = options.branch || BRANCH;
  const apiBase = options.apiBase || API_BASE;
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const run = options.run || defaultRun;
  const now = options.now || (() => new Date().toISOString());
  const restart = options.restart || detectRestart();
  const npmCommand = options.npmCommand || (process.platform === 'win32' ? 'npm.cmd' : 'npm');
  const git = options.gitCommand || 'git';

  const initialVersion = options.version || readLocalVersion(root) || '0.0.0';
  const state = {
    status: 'idle',
    channel: normalizeChannel(options.channel),
    checkedChannel: null,
    currentVersion: initialVersion,
    localCommit: null,
    latestVersion: null,
    releaseDate: null,
    releaseCommit: null,
    releaseSha: null,
    releaseTag: null,
    updateAvailable: null,
    checkedAt: null,
    error: null,
    log: '',
    restartRequired: false,
    restartCommand: null,
    restartText: restart.text,
    previousCommit: null,
    source: `${repo}@${branch}`,
    startedAt: null,
    finishedAt: null,
  };

  function snapshot() {
    return { ...state };
  }

  function appendLog(line) {
    const next = `${state.log}${state.log ? '\n' : ''}${line}`;
    state.log = next.length > MAX_LOG ? next.slice(next.length - MAX_LOG) : next;
  }

  function busy() {
    return BUSY_STATUSES.includes(state.status);
  }

  async function localHead() {
    try {
      const res = await run(git, ['-C', root, 'rev-parse', 'HEAD'], { cwd: root, timeoutMs: 15000 });
      if (res.code === 0) {
        const sha = String(res.stdout || '').trim();
        if (/^[0-9a-f]{7,40}$/i.test(sha)) return sha;
      }
    } catch {
      // No git checkout: the version alone decides.
    }
    return null;
  }

  async function githubJson(pathname) {
    let res;
    try {
      res = await fetchImpl(`${apiBase}${pathname}`, {
        headers: { accept: 'application/vnd.github+json', 'user-agent': 'VxPanel-updater' },
      });
    } catch {
      throw new Error('Could not reach GitHub. Check the network connection and try again.');
    }
    if (res.status === 403 || res.status === 429) {
      throw new Error('GitHub rate limit reached. Wait a few minutes and try again.');
    }
    if (res.status === 404) {
      const err = new Error(`The ${repo} repository or its ${branch} branch was not found.`);
      err.status = 404;
      throw err;
    }
    if (!res.ok) {
      throw new Error(`GitHub returned HTTP ${res.status}. Try again later.`);
    }
    try {
      return await res.json();
    } catch {
      throw new Error('GitHub returned a response that could not be read. Try again later.');
    }
  }

  async function commitDate(sha) {
    try {
      const commit = await githubJson(`/repos/${repo}/commits/${sha}`);
      return commit && commit.commit && commit.commit.committer ? commit.commit.committer.date || null : null;
    } catch {
      return null;
    }
  }

  function resetCheckResult() {
    state.latestVersion = null;
    state.releaseDate = null;
    state.releaseCommit = null;
    state.releaseSha = null;
    state.releaseTag = null;
    state.updateAvailable = null;
    state.checkedAt = null;
    state.error = null;
    state.checkedChannel = null;
  }

  /** Save the channel choice. A channel change drops the old check result. */
  function setChannel(value) {
    const channel = normalizeChannel(value);
    if (busy()) return snapshot();
    if (channel !== state.channel) {
      state.channel = channel;
      resetCheckResult();
      appendLog(`Channel set to ${CHANNEL_LABELS[channel]}.`);
    }
    return snapshot();
  }

  async function checkStable() {
    const tags = await githubJson(`/repos/${repo}/tags?per_page=100`);
    const candidates = (Array.isArray(tags) ? tags : [])
      .map((tag) => ({ tag, name: tag && typeof tag.name === 'string' ? tag.name : '', version: cleanVersion(tag && tag.name) }))
      .filter((entry) => entry.version);
    if (candidates.length === 0) {
      throw new Error(`No stable release tag was found in ${repo}. Publish a tag like v0.0.1 or switch to Nightly.`);
    }
    candidates.sort((a, b) => compareVersions(b.version, a.version));
    const best = candidates[0];
    const sha = best.tag.commit && best.tag.commit.sha ? best.tag.commit.sha : null;
    const date = sha ? await commitDate(sha) : null;
    return { version: best.version, tag: best.tag.name, sha, date };
  }

  async function checkNightly() {
    const file = await githubJson(`/repos/${repo}/contents/package.json?ref=${encodeURIComponent(branch)}`);
    let version = null;
    if (file && typeof file.content === 'string') {
      try {
        const parsed = JSON.parse(Buffer.from(file.content, 'base64').toString('utf8'));
        version = parsed.version;
      } catch {
        version = null;
      }
    }
    if (!parseVersion(version)) {
      throw new Error('GitHub returned a package.json without a valid version. Nothing was changed.');
    }
    const commits = await githubJson(`/repos/${repo}/commits?sha=${encodeURIComponent(branch)}&per_page=1`);
    const top = Array.isArray(commits) && commits.length > 0 ? commits[0] : null;
    const sha = top && typeof top.sha === 'string' ? top.sha : null;
    const date = top && top.commit && top.commit.committer ? top.commit.committer.date || null : null;
    return { version: cleanVersion(version), tag: null, sha, date };
  }

  async function check(channelArg) {
    if (busy()) return { ok: false, busy: true, state: snapshot() };
    const channel = normalizeChannel(channelArg === undefined ? state.channel : channelArg);
    state.channel = channel;
    resetCheckResult();
    state.status = 'checking';
    state.startedAt = now();
    state.finishedAt = null;
    state.localCommit = shortSha(await localHead()) || state.localCommit;

    try {
      const target = channel === 'stable' ? await checkStable() : await checkNightly();
      const commit7 = shortSha(target.sha);
      state.latestVersion = target.version;
      state.releaseDate = target.date;
      state.releaseCommit = commit7;
      state.releaseSha = target.sha;
      state.releaseTag = target.tag;

      // Newer version wins. On the same version a different commit also counts:
      // Nightly tracks every commit, Stable pins the tag commit.
      const newerVersion = isNewer(target.version, state.currentVersion) === true;
      const sameVersion = target.version === state.currentVersion;
      const commitDiffers = sameVersion && Boolean(commit7) && Boolean(state.localCommit) && commit7 !== state.localCommit;
      state.updateAvailable = newerVersion || commitDiffers;
      state.checkedChannel = channel;
      state.checkedAt = now();
      state.status = 'idle';
      if (channel === 'stable') {
        appendLog(
          `Checked GitHub (Stable): installed v${state.currentVersion}, newest tag ${target.tag} (v${target.version}${commit7 ? `, commit ${commit7}` : ''}).`
        );
      } else {
        appendLog(
          `Checked GitHub (Nightly): installed v${state.currentVersion}${state.localCommit ? ` (commit ${state.localCommit})` : ''}, newest main v${target.version}${commit7 ? ` (commit ${commit7})` : ''}.`
        );
      }
      return { ok: true, busy: false, state: snapshot() };
    } catch (err) {
      const message =
        channel === 'stable' && err && err.status === 404
          ? `No stable release tag was found in ${repo}. Publish a tag like v0.0.1 or switch to Nightly.`
          : err.message;
      state.status = 'failed';
      state.error = message;
      state.checkedAt = now();
      state.finishedAt = now();
      appendLog(`Check failed: ${message}`);
      return { ok: false, busy: false, state: snapshot() };
    }
  }

  function fail(message) {
    state.status = 'failed';
    state.error = message;
    state.finishedAt = now();
    appendLog(`Failed: ${message}`);
    return { ok: false, busy: false, state: snapshot() };
  }

  async function apply(channelArg) {
    if (busy()) return { ok: false, busy: true, state: snapshot() };
    const channel = normalizeChannel(channelArg === undefined ? state.channel : channelArg);
    if (state.updateAvailable !== true || state.checkedChannel !== channel) {
      return {
        ok: false,
        busy: false,
        error: 'No newer version is known for this channel. Check for updates first.',
        state: snapshot(),
      };
    }
    if (channel === 'stable' && (!state.releaseTag || !state.releaseSha)) {
      return { ok: false, busy: false, error: 'No stable tag is known. Check for updates first.', state: snapshot() };
    }

    const envFile = path.join(root, '.env');
    const dataFile = path.join(root, 'data', 'db.json');
    const envBefore = fileDigest(envFile);
    const dataBefore = fileDigest(dataFile);
    const channelLabel = CHANNEL_LABELS[channel];

    state.status = 'downloading';
    state.error = null;
    state.log = '';
    state.startedAt = now();
    state.finishedAt = null;
    state.restartRequired = false;
    state.restartCommand = null;
    state.previousCommit = null;
    appendLog(
      channel === 'stable'
        ? `Update started (Stable tag ${state.releaseTag}): v${state.currentVersion} → v${state.latestVersion}.`
        : `Update started (Nightly): v${state.currentVersion} → v${state.latestVersion}.`
    );

    const gitArgs = (args) => ['-C', root, ...args];
    const step = async (label, command, args, timeoutMs) => {
      appendLog(`$ ${label}`);
      const result = await run(command, args, { cwd: root, timeoutMs });
      const output = `${result.stdout || ''}${result.stderr || ''}`.trim();
      if (output) appendLog(output.slice(-1200));
      return result;
    };

    const inside = await run(git, gitArgs(['rev-parse', '--is-inside-work-tree']), { cwd: root, timeoutMs: 15000 });
    if (inside.code !== 0 || String(inside.stdout).trim() !== 'true') {
      return fail('The panel folder is not a git checkout. Update it with git clone or reinstall the panel. Nothing was changed.');
    }

    const status = await run(git, gitArgs(['status', '--porcelain']), { cwd: root, timeoutMs: 20000 });
    if (status.code !== 0) {
      return fail('Could not read the state of the git checkout. Nothing was changed.');
    }
    const dirty = String(status.stdout).trim();
    if (dirty) {
      const count = dirty.split('\n').filter(Boolean).length;
      return fail(`Local changes found in ${count} ${count === 1 ? 'file' : 'files'}. Commit or stash them, then try again. Nothing was changed.`);
    }

    const branchRes = await run(git, gitArgs(['rev-parse', '--abbrev-ref', 'HEAD']), { cwd: root, timeoutMs: 15000 });
    const currentBranch = String(branchRes.stdout).trim();
    if (branchRes.code !== 0 || currentBranch !== branch) {
      return fail(`The panel is on branch "${currentBranch || 'unknown'}", not ${branch}. Switch to ${branch} first. Nothing was changed.`);
    }

    const headRes = await run(git, gitArgs(['rev-parse', 'HEAD']), { cwd: root, timeoutMs: 15000 });
    const previousSha = headRes.code === 0 ? String(headRes.stdout).trim() : '';
    const previous7 = shortSha(previousSha);

    let targetRef;
    if (channel === 'stable') {
      const fetchRes = await step('git fetch --prune --tags origin', git, gitArgs(['fetch', '--prune', '--tags', 'origin']), 120000);
      if (fetchRes.code !== 0) {
        return fail('Could not fetch the update from GitHub. Check the network connection and the git remote. Nothing was installed.');
      }
      targetRef = `refs/tags/${state.releaseTag}`;
    } else {
      const fetchRes = await step(`git fetch --prune origin ${branch}`, git, gitArgs(['fetch', '--prune', 'origin', branch]), 120000);
      if (fetchRes.code !== 0) {
        return fail('Could not fetch the update from GitHub. Check the network connection and the git remote. Nothing was installed.');
      }
      targetRef = `origin/${branch}`;
    }

    // Refuse to update when the target tree would overwrite the local secrets or data file.
    const tree = await run(git, gitArgs(['ls-tree', '-r', '--name-only', targetRef]), { cwd: root, timeoutMs: 30000 });
    if (tree.code === 0) {
      const tracked = String(tree.stdout).split('\n').map((line) => line.trim());
      for (const guarded of ['.env', 'data/db.json']) {
        if (tracked.includes(guarded)) {
          return fail(`The remote tree tracks ${guarded}. The updater will not overwrite local secrets or data. Nothing was changed.`);
        }
      }
    }

    if (channel === 'stable') {
      const checkoutRes = await step(`git checkout -B ${branch} ${targetRef}`, git, gitArgs(['checkout', '-B', branch, targetRef]), 120000);
      if (checkoutRes.code !== 0) {
        return fail(`Could not check out the stable tag ${state.releaseTag}. Nothing was installed.`);
      }
    } else {
      const pullRes = await step(`git pull --ff-only origin ${branch}`, git, gitArgs(['pull', '--ff-only', 'origin', branch]), 120000);
      if (pullRes.code !== 0) {
        return fail('Could not fast-forward to the newest commit. The checkout may have diverged. Nothing was installed.');
      }
    }
    if (previous7) {
      state.previousCommit = previous7;
      appendLog(`Previous commit: ${previous7}. Roll back with: git -C "${root}" checkout -B ${branch} ${previousSha}`);
    }

    state.status = 'installing';
    appendLog('Update files are in place. Installing production dependencies…');
    const installRes = await step('npm install --omit=dev', npmCommand, ['install', '--omit=dev', '--no-audit', '--no-fund'], 300000);
    if (installRes.code !== 0) {
      return fail('Dependencies could not be installed. The code is updated, but the panel may not start. Check the npm output above and run npm install --omit=dev by hand.');
    }

    if (fileDigest(envFile) !== envBefore || fileDigest(dataFile) !== dataBefore) {
      return fail('Local .env or data/db.json changed during the update. Restore them from your backup before you restart the panel.');
    }

    const newVersion = readLocalVersion(root) || state.latestVersion;
    state.currentVersion = newVersion;
    state.status = 'done';
    state.updateAvailable = false;
    state.restartRequired = true;
    state.restartCommand = restart.command;
    state.finishedAt = now();
    appendLog(
      channel === 'stable'
        ? `Installed v${newVersion} from the Stable tag ${state.releaseTag}. .env and data/db.json were not touched.`
        : `Installed v${newVersion} from main (Nightly). .env and data/db.json were not touched.`
    );
    appendLog(`Restart required: ${restart.command}`);
    return { ok: true, busy: false, state: snapshot() };
  }

  return { check, apply, snapshot, setChannel, state, root, repo, branch, statuses: STATUSES.slice(), channels: CHANNELS.slice() };
}

module.exports = {
  REPO,
  BRANCH,
  STATUSES,
  BUSY_STATUSES,
  CHANNELS,
  CHANNEL_LABELS,
  CHANNEL_NOTES,
  NIGHTLY_WARNING,
  normalizeChannel,
  parseVersion,
  compareVersions,
  isNewer,
  readLocalVersion,
  describeState,
  createUpdater,
};
