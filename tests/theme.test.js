import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveTheme} from '../src/theme.js';
test('temas explícitos e preferência do sistema', () => {
  assert.equal(resolveTheme('light', false), 'light');
  assert.equal(resolveTheme('dark', true), 'dark');
  assert.equal(resolveTheme('system', true), 'light');
  assert.equal(resolveTheme('system', false), 'dark');
  assert.equal(resolveTheme('invalid', true), 'dark');
});
