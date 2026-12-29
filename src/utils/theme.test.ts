import test from 'node:test';
import assert from 'node:assert/strict';
import { getThemeMetaConfig, resolveInitialTheme } from './theme';

test('resolveInitialTheme honors explicit saved theme over system preference', () => {
  assert.equal(resolveInitialTheme('dark', false), true);
  assert.equal(resolveInitialTheme('light', true), false);
});

test('resolveInitialTheme falls back to system preference when unset', () => {
  assert.equal(resolveInitialTheme(null, true), true);
  assert.equal(resolveInitialTheme(null, false), false);
});

test('getThemeMetaConfig returns matching dark and light iOS status-bar settings', () => {
  assert.deepEqual(getThemeMetaConfig(true), {
    themeColor: '#13161E',
    rootBg: '#0C0E13',
    statusBarStyle: 'black-translucent',
    colorScheme: 'dark',
  });
  assert.deepEqual(getThemeMetaConfig(false), {
    themeColor: '#FFFFFF',
    rootBg: '#F7F7F6',
    statusBarStyle: 'default',
    colorScheme: 'light',
  });
});
