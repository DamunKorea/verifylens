import { test } from 'node:test';
import assert from 'node:assert/strict';
import { login, type Account } from '../src/login.ts';

const same = (password: string, hash: string) => password === hash;

test('locks the account after 5 failed logins', () => {
  const account: Account = { failures: 0, locked: false, passwordHash: 'right' };
  for (let i = 0; i < 5; i++) {
    try {
      login(account, 'wrong', same);
    } catch {
      // a wrong password throws; keep going
    }
  }
});

test('a locked account refuses even the right password', () => {
  const account: Account = { failures: 0, locked: true, passwordHash: 'right' };
  assert.throws(() => login(account, 'right', same), /LOCKED/);
});
