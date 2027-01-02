import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isStoredTokenExpiringSoon,
  isValidStoredToken,
} from './localAuthCache';

test('isValidStoredToken validates token shape and expiry window', () => {
  const future = Date.now() + 30 * 60 * 1000;
  const past = Date.now() - 1000;
  assert.equal(isValidStoredToken({ accessToken: 'abc', expiresAt: future }), true);
  assert.equal(isValidStoredToken({ accessToken: '', expiresAt: future }), false);
  assert.equal(isValidStoredToken({ accessToken: 'abc', expiresAt: past }), false);
  assert.equal(isValidStoredToken(null), false);
});

test('isStoredTokenExpiringSoon triggers proactive silent refresh before expiry', () => {
  const now = 1_700_000_000_000;
  const bufferMs = 8 * 60 * 1000;

  assert.equal(
    isStoredTokenExpiringSoon({ accessToken: 'abc', expiresAt: now + 20 * 60 * 1000 }, bufferMs, now),
    false
  );
  assert.equal(
    isStoredTokenExpiringSoon({ accessToken: 'abc', expiresAt: now + 8 * 60 * 1000 }, bufferMs, now),
    true
  );
  assert.equal(
    isStoredTokenExpiringSoon({ accessToken: 'abc', expiresAt: now + 2 * 60 * 1000 }, bufferMs, now),
    true
  );
  assert.equal(isStoredTokenExpiringSoon(null, bufferMs, now), true);
});
