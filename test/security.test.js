'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  hashPassword,
  verifyPassword,
  validatePassword,
  isValidEmail,
  normalizeEmail,
  randomToken,
  sha256,
  safeEqual,
  hmac,
} = require('../src/security');

test('hashPassword creates a unique salted scrypt hash and verifyPassword accepts it', async () => {
  const a = await hashPassword('correct horse battery');
  const b = await hashPassword('correct horse battery');
  assert.notEqual(a, b);
  assert.match(a, /^scrypt\$16384\$8\$1\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
  assert.equal(await verifyPassword('correct horse battery', a), true);
  assert.equal(await verifyPassword('wrong password', a), false);
  assert.equal(await verifyPassword('correct horse battery', b), true);
});

test('verifyPassword rejects malformed and empty hashes', async () => {
  assert.equal(await verifyPassword('x', ''), false);
  assert.equal(await verifyPassword('x', 'plain-text-password'), false);
  assert.equal(await verifyPassword('x', 'scrypt$1$2$3$zz$zz'), false);
  assert.equal(await verifyPassword('', await hashPassword('abc')), false);
  assert.equal(await verifyPassword('x', null), false);
});

test('validatePassword enforces the password policy', () => {
  assert.match(validatePassword('short'), /at least 10/);
  assert.match(validatePassword('password123'), /too common/);
  assert.match(validatePassword('aaaaaaaaaaaa'), /repeated/);
  assert.match(validatePassword('x'.repeat(201)), /at most 200/);
  assert.equal(validatePassword('rainy-tundra-42-lamp'), null);
});

test('isValidEmail and normalizeEmail', () => {
  assert.equal(isValidEmail('Owner@Example.com'), true);
  assert.equal(normalizeEmail('  Owner@Example.COM '), 'owner@example.com');
  assert.equal(isValidEmail('not-an-email'), false);
  assert.equal(isValidEmail('a@b'), false);
  assert.equal(isValidEmail('a b@example.com'), false);
  assert.equal(isValidEmail(''), false);
});

test('token, hash and compare helpers', () => {
  const token = randomToken(32);
  assert.ok(token.length >= 40);
  assert.equal(sha256('abc').length, 64);
  assert.equal(safeEqual('abc', 'abc'), true);
  assert.equal(safeEqual('abc', 'abd'), false);
  assert.equal(safeEqual('abc', 'abcd'), false);
  assert.notEqual(hmac('secret', 'value'), hmac('secret2', 'value'));
});
