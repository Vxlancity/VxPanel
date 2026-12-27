#!/usr/bin/env node
'use strict';

/**
 * Create (or update) the owner account of this VxPanel install.
 *
 * Usage:
 *   node scripts/create-owner.js --email owner@example.com [--name "Owner"]
 *   node scripts/create-owner.js --email owner@example.com --password-stdin < file
 *
 * Without --password-stdin the script asks for the password on the terminal.
 * The password is hashed with scrypt before it is stored. Nothing is printed
 * that contains the password.
 */

const fs = require('node:fs');
const path = require('node:path');
const { loadEnvFile, ROOT } = require('../src/config');
const { Store } = require('../src/store');
const { hashPassword, validatePassword, isValidEmail, normalizeEmail } = require('../src/security');

function usage() {
  console.log(`Usage: node scripts/create-owner.js --email EMAIL [options]

Options:
  --email EMAIL       E-mail address of the owner account (required)
  --name NAME         Display name (default: "Owner")
  --password-stdin    Read the password from standard input (first line)
  -h, --help          Show this help

If the e-mail address already exists, the account becomes an active owner
and its password is replaced.

Exit codes: 0 = success, 1 = error (message on standard error).`);
}

function parseArgs(argv) {
  const out = { email: '', name: 'Owner', passwordStdin: false, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') out.help = true;
    else if (arg === '--email') out.email = argv[++i] || '';
    else if (arg.startsWith('--email=')) out.email = arg.slice(8);
    else if (arg === '--name') out.name = argv[++i] || '';
    else if (arg.startsWith('--name=')) out.name = arg.slice(7);
    else if (arg === '--password-stdin') out.passwordStdin = true;
    else throw new Error(`Unknown option: ${arg}. Run with --help for usage.`);
  }
  return out;
}

function readStdinLine() {
  return new Promise((resolve, reject) => {
    let data = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk) => {
      data += chunk;
    });
    process.stdin.on('end', () => resolve(data.split(/\r?\n/)[0] || ''));
    process.stdin.on('error', reject);
  });
}

/** Ask for a password without echoing it. Uses the terminal, not piped stdin. */
function promptHidden(question) {
  return new Promise((resolve, reject) => {
    let input;
    try {
      if (process.stdin.isTTY) input = process.stdin;
      else input = fs.createReadStream('/dev/tty');
    } catch (err) {
      reject(new Error('No terminal available. Use --password-stdin to pass the password.'));
      return;
    }
    process.stdout.write(question);
    let value = '';
    input.setEncoding('utf8');
    input.on('data', (chunk) => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n' || ch === '\u0004') {
          input.pause();
          process.stdout.write('\n');
          resolve(value);
          return;
        }
        if (ch === '\u0003') {
          input.pause();
          process.stdout.write('\n');
          reject(new Error('Cancelled.'));
          return;
        }
        if (ch === '\u007f' || ch === '\b') {
          value = value.slice(0, -1);
          continue;
        }
        value += ch;
      }
    });
    input.on('error', () => reject(new Error('Could not read the password from the terminal. Use --password-stdin.')));
  });
}

async function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`VxPanel: ${err.message}`);
    process.exit(1);
  }
  if (args.help) {
    usage();
    return;
  }

  const email = normalizeEmail(args.email);
  const name = String(args.name || 'Owner').trim().slice(0, 80) || 'Owner';
  if (!isValidEmail(email)) {
    console.error('VxPanel: a valid --email address is required. Run with --help for usage.');
    process.exit(1);
  }

  let password;
  if (args.passwordStdin) {
    password = await readStdinLine();
  } else {
    try {
      password = await promptHidden(`Password for ${email} (at least 10 characters): `);
      const repeat = await promptHidden('Repeat password: ');
      if (password !== repeat) throw new Error('The passwords do not match.');
    } catch (err) {
      console.error(`VxPanel: ${err.message}`);
      process.exit(1);
    }
  }

  const pwError = validatePassword(password);
  if (pwError) {
    console.error(`VxPanel: ${pwError}`);
    process.exit(1);
  }

  loadEnvFile();
  const dataDir = path.resolve(ROOT, process.env.DATA_DIR || './data');
  let store;
  try {
    store = new Store(dataDir).load();
  } catch (err) {
    console.error(`VxPanel: ${err.message}`);
    process.exit(1);
  }

  const ownerRole = store.ownerRole();
  if (!ownerRole) {
    console.error('VxPanel: the Owner role is missing from the data file. Restore the data file or reinstall.');
    process.exit(1);
  }

  const passwordHash = await hashPassword(password);
  const existing = store.userByEmail(email);
  if (existing) {
    existing.passwordHash = passwordHash;
    existing.roleId = ownerRole.id;
    existing.status = 'active';
    existing.name = name;
    existing.updatedAt = new Date().toISOString();
    store.save();
    store.audit({
      action: 'user.update',
      actorName: 'Setup',
      targetType: 'user',
      targetId: existing.id,
      targetLabel: `${existing.name} (${existing.email})`,
      detail: 'Owner account updated by create-owner script',
    });
    store.save();
    console.log(`VxPanel: owner account updated for ${email}.`);
  } else {
    const user = store.createUser({ name, email, passwordHash, roleId: ownerRole.id, status: 'active' });
    store.audit({
      action: 'user.create',
      actorName: 'Setup',
      targetType: 'user',
      targetId: user.id,
      targetLabel: `${user.name} (${user.email})`,
      detail: 'Owner account created by create-owner script',
    });
    store.save();
    console.log(`VxPanel: owner account created for ${email}.`);
  }
}

main().catch((err) => {
  console.error(`VxPanel: ${err.message}`);
  process.exit(1);
});
