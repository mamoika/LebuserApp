import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const pageSource = readFileSync(new URL('./Login.jsx', import.meta.url), 'utf8');
const migration = readFileSync(
  new URL('../../db/migrations/20261222100000_password_minimum_five_characters.sql', import.meta.url),
  'utf8',
);

test('password setup allows five characters and preserves the byte limit', () => {
  assert.match(pageSource, /password\.trim\(\)\]\.length < 5/);
  assert.match(pageSource, /new TextEncoder\(\)\.encode\(password\)\.length > 72/);

  for (const name of ['set_password_with_code', 'set_new_account_password']) {
    const definition = migration.split(`function public.${name}(`)[1]?.split('$$;')[0] || '';
    assert.match(definition, /length\(trim\(p_password\)\) < 5 or octet_length\(p_password\) > 72/);
  }
});

test('the password setup hint shows the five-character minimum in both languages', () => {
  assert.match(pageSource, /t\('auth\.passwordSetupHint'\)/);
  for (const language of ['pl', 'de']) {
    const locale = JSON.parse(readFileSync(new URL(`../i18n/locales/${language}.json`, import.meta.url), 'utf8'));
    assert.match(locale.auth.passwordSetupHint, /\b5\b/);
    assert.match(locale.auth.passwordSetupRequirements, /\b5\b/);
  }
});
