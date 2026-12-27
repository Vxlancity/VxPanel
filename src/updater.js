'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');

/**
 * Panel updater.
 *
 * The check reads package.json from the public Vxlancity/VxPanel repository on
 * GitHub. The update pulls the same branch into the panel folder, then runs
 * `npm install --omit=dev`. It never touches .env or data/db.json: both are
 * ignored by git, and the updater refuses to run if the remote tree tracks
 * them. The panel process is not restarted from inside itself; the result says
 * "Restart required" with the command to run.
 */

const REPO = 'Vxlancity/VxPanel';
const BRANCH = 'main';
const API_BASE = 'https://api.github.com';
const MAX_LOG = 4000;
const STATUSES = ['idle', 'checking', 'downloading', 'installing', 'done', 'failed'];
const BUSY_STATUSES = ['checking', 'downloading', 'installing'];

function parseVersion(value) {
  if (typeof value !== 'string') return null;
  const match = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(value.trim());
  if (!match) return null;
  return { major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]), prerelease: match[4] || '' };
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

function shortDate(iso) {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${String(date.getUTCDate()).padStart(2, '0')} ${months[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

/** Turn a state snapshot into the words and flags the page and the JSON endpoint show. */
function describeState(state) {
  const busy = BUSY_STATUSES.includes(state.status);
  let tone = 'muted';
  if (state.status === 'checking' || state.status === 'downloading' || state.status === 'installing') tone = 'warn';
  else if (state.status === 'done') tone = 'accent';
  else if (state.status === 'failed') tone = 'danger';
  else if (state.status === 'idle' && state.updateAvailable === true) tone = 'accent';

  let message;
  if (state.error) {
    message = state.error;
  } else if (state.status === 'checking') {
    message = 'Checking GitHub for the newest version…';
  } else if (state.status === 'downloading') {
    message = 'Downloading the update from GitHub and pulling it into the panel folder…';
  } else if (state.status === 'installing') {
    message = 'Installing production dependencies with npm install --omit=dev…';
  } else if (state.status === 'done') {
    message = `Update installed. Restart the panel to load v${state.currentVersion}.`;
  } else if (state.updateAvailable === true) {
    message = `Update available: v${state.latestVersion} is newer than the installed v${state.currentVersion}.`;
  } else if (state.updateAvailable === false) {
    message =
      state.latestVersion && state.latestVersion !== state.currentVersion
        ? `You are on the newest version. Installed v${state.currentVersion}, newest on GitHub v${state.latestVersion}.`
        : `You are on the newest version. Installed and newest are both v${state.currentVersion}.`;
  } else {
    message = 'Not checked yet. Press “Check for updates” to ask GitHub for the newest version.';
  }

  return {
    statusLabel: STATUS_LABELS[state.status] || 'Idle',
    tone,
    busy,
    canCheck: !busy,
    canApply: !busy && state.updateAvailable === true,
    message,
    installedLine: `v${state.currentVersion}`,
    latestLine: state.latestVersion ? `v${state.latestVersion}` : '—',
    releaseLine: state.releaseDate ? `${shortDate(state.releaseDate)}${state.releaseCommit ? ` · commit ${state.releaseCommit}` : ''}` : '—',
    checkedLine: state.checkedAt ? `${shortDate(state.checkedAt)} UTC` : 'Never',
    logText: state.log || 'No update run yet.',
    restartRequired: Boolean(state.restartRequired),
    restartCommand: state.restartCommand || null,
    restartText: state.restartText || '',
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
    currentVersion: initialVersion,
    latestVersion: null,
    releaseDate: null,
    releaseCommit: null,
    updateAvailable: null,
    checkedAt: null,
    error: null,
    log: '',
    restartRequired: false,
    restartCommand: null,
    restartText: restart.text,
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
      throw new Error(`The ${repo} repository or its ${branch} branch was not found.`);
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

  async function check() {
    if (busy()) return { ok: false, busy: true, state: snapshot() };
    state.status = 'checking';
    state.error = null;
    state.updateAvailable = null;
    state.latestVersion = null;
    state.releaseDate = null;
    state.releaseCommit = null;
    state.startedAt = now();
    state.finishedAt = null;

    try {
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

      let releaseDate = null;
      let releaseCommit = null;
      try {
        const commits = await githubJson(`/repos/${repo}/commits?path=package.json&per_page=1`);
        if (Array.isArray(commits) && commits.length > 0) {
          releaseDate = commits[0].commit && commits[0].commit.committer ? commits[0].commit.committer.date : null;
          releaseCommit = typeof commits[0].sha === 'string' ? commits[0].sha.slice(0, 7) : null;
        }
      } catch {
        // The version is still useful without the commit date; keep it honest.
        appendLog('Could not read the date of the version commit.');
      }

      state.latestVersion = version;
      state.releaseDate = releaseDate;
      state.releaseCommit = releaseCommit;
      state.updateAvailable = isNewer(version, state.currentVersion) === true;
      state.checkedAt = now();
      state.status = 'idle';
      appendLog(
        `Checked GitHub: installed v${state.currentVersion}, newest v${version}${releaseCommit ? ` (commit ${releaseCommit})` : ''}.`
      );
      return { ok: true, busy: false, state: snapshot() };
    } catch (err) {
      state.status = 'failed';
      state.error = err.message;
      state.checkedAt = now();
      state.finishedAt = now();
      appendLog(`Check failed: ${err.message}`);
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

  async function apply() {
    if (busy()) return { ok: false, busy: true, state: snapshot() };
    if (state.updateAvailable !== true) {
      return {
        ok: false,
        busy: false,
        error: 'No newer version is known. Check for updates first.',
        state: snapshot(),
      };
    }

    const envFile = path.join(root, '.env');
    const dataFile = path.join(root, 'data', 'db.json');
    const envBefore = fileDigest(envFile);
    const dataBefore = fileDigest(dataFile);

    state.status = 'downloading';
    state.error = null;
    state.log = '';
    state.startedAt = now();
    state.finishedAt = null;
    state.restartRequired = false;
    state.restartCommand = null;
    appendLog(`Update started: v${state.currentVersion} → v${state.latestVersion}.`);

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

    const fetchRes = await step(`git fetch origin ${branch}`, git, gitArgs(['fetch', '--prune', 'origin', branch]), 120000);
    if (fetchRes.code !== 0) {
      return fail('Could not fetch the update from GitHub. Check the network connection and the git remote. Nothing was installed.');
    }

    // Refuse to update when the remote tree would overwrite the local secrets or data file.
    const tree = await run(git, gitArgs(['ls-tree', '-r', '--name-only', `origin/${branch}`]), { cwd: root, timeoutMs: 30000 });
    if (tree.code === 0) {
      const tracked = String(tree.stdout).split('\n').map((line) => line.trim());
      for (const guarded of ['.env', 'data/db.json']) {
        if (tracked.includes(guarded)) {
          return fail(`The remote tree tracks ${guarded}. The updater will not overwrite local secrets or data. Nothing was changed.`);
        }
      }
    }

    const pullRes = await step(`git pull --ff-only origin ${branch}`, git, gitArgs(['pull', '--ff-only', 'origin', branch]), 120000);
    if (pullRes.code !== 0) {
      return fail('Could not fast-forward to the newest commit. The checkout may have diverged. Nothing was installed.');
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
    state.updateAvailable = isNewer(newVersion, state.latestVersion) === true ? true : false;
    state.restartRequired = true;
    state.restartCommand = restart.command;
    state.finishedAt = now();
    appendLog(`Installed v${newVersion}. .env and data/db.json were not touched.`);
    appendLog(`Restart required: ${restart.command}`);
    return { ok: true, busy: false, state: snapshot() };
  }

  return { check, apply, snapshot, state, root, repo, branch, statuses: STATUSES.slice() };
}

module.exports = {
  REPO,
  BRANCH,
  STATUSES,
  BUSY_STATUSES,
  STATUS_LABELS,
  parseVersion,
  compareVersions,
  isNewer,
  readLocalVersion,
  describeState,
  createUpdater,
};
