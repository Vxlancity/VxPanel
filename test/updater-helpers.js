'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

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

module.exports = { githubFake, fakeRunner, makeRoot, cleanRepo, waitFor };
