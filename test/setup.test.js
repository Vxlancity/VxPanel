'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');

function copyProject() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vxpanel-setup-'));
  for (const dirName of ['src', 'public', 'scripts']) {
    fs.cpSync(path.join(ROOT, dirName), path.join(dir, dirName), { recursive: true });
  }
  for (const fileName of ['package.json', 'package-lock.json', 'server.js', 'setup.sh', 'LICENSE', '.env.example']) {
    fs.copyFileSync(path.join(ROOT, fileName), path.join(dir, fileName));
  }
  return dir;
}

function runSetup(dir, args, input) {
  return spawnSync('bash', [path.join(dir, 'setup.sh'), ...args], {
    cwd: dir,
    input,
    encoding: 'utf8',
    timeout: 240000,
    env: { ...process.env, NO_COLOR: '1' },
  });
}

test('setup.sh help, bad option and syntax', () => {
  const syntax = spawnSync('bash', ['-n', path.join(ROOT, 'setup.sh')], { encoding: 'utf8' });
  assert.equal(syntax.status, 0, syntax.stderr);
  const help = spawnSync('bash', [path.join(ROOT, 'setup.sh'), '--help'], { encoding: 'utf8' });
  assert.equal(help.status, 0);
  assert.match(help.stdout, /VxPanel setup/);
  assert.match(help.stdout, /--password-stdin/);
  assert.match(help.stdout, /--force-unsupported/);
  const bad = spawnSync('bash', [path.join(ROOT, 'setup.sh'), '--does-not-exist'], { encoding: 'utf8' });
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /Unknown option/);
  const badPort = spawnSync('bash', [path.join(ROOT, 'setup.sh'), '--port', 'abc'], { encoding: 'utf8' });
  assert.equal(badPort.status, 1);
  assert.match(badPort.stderr, /port must be a number/);
});

test('setup.sh --no-service writes .env, creates the owner and the panel starts', { timeout: 300000 }, async (t) => {
  const dir = copyProject();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const res = runSetup(dir, ['--no-service', '--port', '34567', '--email', 'owner@test.local', '--name', 'Test Owner', '--password-stdin'], 'owner-password-123\n');
  assert.equal(res.status, 0, `stdout:\n${res.stdout}\nstderr:\n${res.stderr}`);
  assert.match(res.stdout, /Local setup complete/);
  assert.match(res.stdout, /http:\/\/localhost:34567\//);

  const env = fs.readFileSync(path.join(dir, '.env'), 'utf8');
  assert.match(env, /^PORT=34567$/m);
  assert.match(env, /^HOST=0\.0\.0\.0$/m);
  assert.match(env, /^NODE_ENV=production$/m);
  const secret = /^SESSION_SECRET=([0-9a-f]+)$/m.exec(env);
  assert.ok(secret && secret[1].length >= 64, 'session secret is long and random');
  assert.doesNotMatch(env, /owner-password/);

  const db = JSON.parse(fs.readFileSync(path.join(dir, 'data', 'db.json'), 'utf8'));
  const ownerRole = db.roles.find((r) => r.slug === 'owner');
  const owner = db.users.find((u) => u.email === 'owner@test.local');
  assert.ok(owner, 'owner account exists');
  assert.equal(owner.roleId, ownerRole.id);
  assert.equal(owner.name, 'Test Owner');
  assert.match(owner.passwordHash, /^scrypt\$/);
  assert.equal(JSON.stringify(db).includes('owner-password-123'), false, 'passwords are not stored in plain text');

  // Start the panel from the generated setup and sign in with the owner.
  const child = spawn(process.execPath, [path.join(dir, 'server.js')], {
    cwd: dir,
    env: { ...process.env, PORT: '34567', HOST: '127.0.0.1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => child.kill('SIGTERM'));
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('server did not start in time')), 15000);
    child.stdout.on('data', (chunk) => {
      if (String(chunk).includes('is running')) {
        clearTimeout(timer);
        resolve();
      }
    });
    child.stderr.on('data', (chunk) => process.stderr.write(chunk));
    child.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`server exited early with code ${code}`));
    });
  });

  const base = 'http://127.0.0.1:34567';
  const page = await fetch(`${base}/login`);
  assert.equal(page.status, 200);
  const html = await page.text();
  const csrf = /name="_csrf" value="([^"]+)"/.exec(html)[1];
  const cookie = page.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  const login = await fetch(`${base}/login`, {
    method: 'POST',
    redirect: 'manual',
    headers: { 'content-type': 'application/x-www-form-urlencoded', cookie },
    body: new URLSearchParams({ email: 'owner@test.local', password: 'owner-password-123', _csrf: csrf }).toString(),
  });
  assert.equal(login.status, 302);
  assert.equal(login.headers.get('location'), '/');
  const sessionCookie = login.headers.getSetCookie().find((c) => c.startsWith('vxpanel_session='));
  assert.ok(sessionCookie, 'session cookie is set');
  assert.match(sessionCookie, /HttpOnly/);
  assert.match(sessionCookie, /SameSite=Lax/);
  assert.doesNotMatch(sessionCookie, /Secure/, 'plain HTTP request: Secure flag stays off until HTTPS');

  // Running setup again keeps .env but updates the owner password.
  child.kill('SIGTERM');
  const again = runSetup(dir, ['--no-service', '--email', 'owner@test.local', '--password-stdin'], 'another-owner-password-1\n');
  assert.equal(again.status, 0, `stdout:\n${again.stdout}\nstderr:\n${again.stderr}`);
  assert.match(again.stdout, /\.env already exists/);
  assert.match(again.stdout, /owner account updated/);
  assert.equal(fs.readFileSync(path.join(dir, '.env'), 'utf8'), env, '.env is not overwritten');
  const db2 = JSON.parse(fs.readFileSync(path.join(dir, 'data', 'db.json'), 'utf8'));
  assert.equal(db2.users.filter((u) => u.email === 'owner@test.local').length, 1);
});

test('setup.sh runs from a pipe (curl | bash) without the BASH_SOURCE unbound error', (t) => {
  const script = fs.readFileSync(path.join(ROOT, 'setup.sh'), 'utf8');
  const help = spawnSync('bash', ['-s', '--', '--help'], {
    input: script,
    encoding: 'utf8',
    env: { ...process.env, NO_COLOR: '1' },
  });
  assert.equal(help.status, 0, `stdout:\n${help.stdout}\nstderr:\n${help.stderr}`);
  assert.match(help.stdout, /VxPanel setup/);
  assert.equal(help.stderr.includes('unbound variable'), false, 'no unbound variable on a pipe start');

  const dir = copyProject();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const res = spawnSync('bash', ['-s', '--', '--no-service', '--port', '34569', '--email', 'owner@test.local'], {
    cwd: dir,
    input: fs.readFileSync(path.join(dir, 'setup.sh'), 'utf8'),
    encoding: 'utf8',
    timeout: 240000,
    env: { ...process.env, NO_COLOR: '1' },
  });
  assert.equal(res.status, 0, `stdout:\n${res.stdout}\nstderr:\n${res.stderr}`);
  assert.equal(res.stderr.includes('unbound variable'), false, 'no unbound variable in the pipe setup');
  assert.match(res.stdout, /Local setup complete/);
  assert.ok(fs.existsSync(path.join(dir, '.env')), '.env was created from the pipe setup');
});

/**
 * Prepare a copy that pretends to be root on Ubuntu 26.04 and without systemd,
 * so the unsupported-system check runs without touching the real system.
 */
function patchSetupToUnsupportedSystem(dir) {
  const fixture = path.join(dir, 'os-release-unsupported');
  fs.writeFileSync(fixture, 'ID=ubuntu\nVERSION_ID="26.04"\nPRETTY_NAME="Ubuntu 26.04 LTS"\n');
  const file = path.join(dir, 'setup.sh');
  let text = fs.readFileSync(file, 'utf8');
  text = text.replace('if [ -r /etc/os-release ]; then', `if [ -r "${fixture}" ]; then`);
  text = text.replace('. /etc/os-release', `. "${fixture}"`);
  text = text.replace('[ "$(id -u)" -ne 0 ]', '[ 0 -ne 0 ]');
  text = text.replace('[ ! -d /run/systemd/system ]', `[ ! -d "${path.join(dir, 'no-systemd')}" ]`);
  assert.match(text, /os-release-unsupported/, 'test copy reads the fixture');
  assert.match(text, /no-systemd/, 'test copy has no systemd');
  fs.writeFileSync(file, text);
}

test('setup.sh asks on an unsupported system: default no, yes continues as a test run', (t) => {
  const hasScript = spawnSync('bash', ['-c', 'command -v script'], { encoding: 'utf8' }).status === 0;
  if (!hasScript) {
    t.skip('util-linux script is not available to emulate a terminal');
    return;
  }
  for (const [label, input, shouldContinue] of [
    ['no', 'n\n', false],
    ['empty (default)', '\n', false],
    ['yes', 'y\n', true],
    ['ja', 'ja\n', true],
  ]) {
    const dir = copyProject();
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    patchSetupToUnsupportedSystem(dir);
    const command = `bash "${path.join(dir, 'setup.sh')}" 2>&1`;
    const res = spawnSync('script', ['-qec', command, '/dev/null'], {
      cwd: dir,
      input,
      encoding: 'utf8',
      timeout: 60000,
      env: { ...process.env, NO_COLOR: '1' },
    });
    const output = `${res.stdout}\n${res.stderr}`;
    assert.match(output, /not supported yet \(ubuntu 26\.04\)/, `${label}: asks first`);
    assert.match(output, /test run/, `${label}: says it is a test run`);
    assert.match(output, /\[y\/N\]/, `${label}: default is No`);
    if (shouldContinue) {
      assert.match(output, /Continuing as a test run/, `${label}: continues after yes`);
      assert.match(output, /systemd was not found/, `${label}: next check runs after yes`);
    } else {
      assert.match(output, /Nothing was installed/, `${label}: stops after no`);
      assert.equal(output.includes('systemd was not found'), false, `${label}: stops before later checks`);
    }
    assert.equal(fs.existsSync(path.join(dir, '.env')), false, `${label}: nothing is installed`);
  }
});

test('setup.sh on an unsupported system without a TTY stops, unless --force-unsupported is set', (t) => {
  const dir = copyProject();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  patchSetupToUnsupportedSystem(dir);

  // Pipe without input: even a "y" on stdin must not count without a terminal.
  for (const input of ['', 'y\n']) {
    const res = spawnSync('bash', [path.join(dir, 'setup.sh')], {
      cwd: dir,
      input,
      encoding: 'utf8',
      timeout: 60000,
      env: { ...process.env, NO_COLOR: '1' },
    });
    assert.equal(res.status, 1, `no TTY: exit code (input ${JSON.stringify(input)})`);
    assert.match(res.stderr, /Unsupported system: ubuntu 26\.04/, 'no TTY: clear message');
    assert.match(res.stderr, /Unsupported system[^\n]*Nothing was installed/, 'no TTY: stops with the old result');
    assert.match(res.stderr, /--force-unsupported/, 'no TTY: names the flag');
    assert.equal(res.stderr.includes('systemd was not found'), false, 'no TTY: does not continue');
    assert.equal(fs.existsSync(path.join(dir, '.env')), false, 'no TTY: nothing is installed');
  }

  const forced = spawnSync('bash', [path.join(dir, 'setup.sh'), '--force-unsupported'], {
    cwd: dir,
    input: '',
    encoding: 'utf8',
    timeout: 60000,
    env: { ...process.env, NO_COLOR: '1' },
  });
  assert.equal(forced.status, 1, 'forced: stops at the next check in this test copy');
  assert.match(forced.stderr, /Continuing because --force-unsupported is set/, 'forced: warns');
  assert.match(forced.stderr, /test run/, 'forced: says it is a test run');
  assert.match(forced.stderr, /systemd was not found/, 'forced: continues past the system check');
  assert.equal(fs.existsSync(path.join(dir, '.env')), false, 'forced: nothing is installed');
});

test('setup.sh rejects a weak owner password with a clear error', { timeout: 300000 }, (t) => {
  const dir = copyProject();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const res = runSetup(dir, ['--no-service', '--port', '34568', '--email', 'owner@test.local', '--password-stdin'], 'short\n');
  assert.equal(res.status, 1);
  assert.match(res.stderr, /at least 10 characters/);
  const dbFile = path.join(dir, 'data', 'db.json');
  if (fs.existsSync(dbFile)) {
    const db = JSON.parse(fs.readFileSync(dbFile, 'utf8'));
    assert.equal(db.users.length, 0, 'no owner account was created');
  }
});
