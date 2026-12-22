import { describe, expect, test } from 'bun:test';
import { inspect } from 'node:util';
import { secret } from '@lostgradient/environmentalist';
import { z } from 'zod';

import {
  UNRELEASED,
  environmentSchema,
  readSettings,
  resolveEnvironment,
} from './environment-configuration.ts';

const COMMIT = '38b11b6d959c99b272e92e22fafe4a3729bdaa72';
const settings = {
  ENVIRONMENT: 'production',
  PUBLIC_ORIGIN: 'https://tasks.example.test',
  COMMIT,
};

describe('resolveEnvironment', () => {
  test('reads each setting from the Worker bindings under a camelCase key', () => {
    const environment = resolveEnvironment({ ...settings });
    expect(environment.environment).toBe('production');
    expect(environment.publicOrigin).toBe('https://tasks.example.test');
    expect(environment.commit).toBe(COMMIT);
  });

  test('builds the settings from the bindings of the request it is handed', () => {
    const first = resolveEnvironment({ ...settings, PUBLIC_ORIGIN: 'https://one.example.test' });
    const second = resolveEnvironment({ ...settings, PUBLIC_ORIGIN: 'https://two.example.test' });
    expect(first.publicOrigin).toBe('https://one.example.test');
    expect(second.publicOrigin).toBe('https://two.example.test');
  });

  test('resolves one binding record once', () => {
    const bindings = { ...settings };
    expect(resolveEnvironment(bindings)).toBe(resolveEnvironment(bindings));
  });

  test('ignores bindings that are not settings', () => {
    const bindings = { ...settings, ASSETS: { fetch: () => undefined } };
    expect(resolveEnvironment(bindings).environment).toBe('production');
  });

  test('accepts a build that was not made from a pushed commit', () => {
    expect(resolveEnvironment({ ...settings, COMMIT: UNRELEASED }).commit).toBe(UNRELEASED);
  });

  test.each([
    ['an environment name the schema does not know', { ENVIRONMENT: 'staging' }],
    ['an origin with a path', { PUBLIC_ORIGIN: 'https://tasks.example.test/app' }],
    ['a plain HTTP origin that is not local', { PUBLIC_ORIGIN: 'http://tasks.example.test' }],
    ['a commit that is not a full hash', { COMMIT: '38b11b6' }],
  ])('rejects %s', (_label, override) => {
    expect(() => resolveEnvironment({ ...settings, ...override })).toThrow();
  });

  test.each(Object.keys(environmentSchema.shape))('rejects bindings with no %s', (key) => {
    const bindings: Record<string, string> = { ...settings };
    delete bindings[key];
    expect(() => resolveEnvironment(bindings)).toThrow();
  });

  test('throws when Velveteen passes no bindings', () => {
    expect(() => resolveEnvironment(undefined)).toThrow(TypeError);
  });
});

describe('a secret', () => {
  const schema = environmentSchema.extend({ EXAMPLE_API_KEY: secret(z.string()) });
  const value = 'not-a-real-key-4f1c';
  const environment = readSettings(schema, { ...settings, EXAMPLE_API_KEY: value });

  test('is readable by the code that needs it', () => {
    expect(environment.exampleApiKey).toBe(value);
  });

  test.each([
    ['JSON', () => JSON.stringify(environment)],
    ['a log line', () => inspect(environment)],
    ['a template string of its JSON', () => `settings: ${JSON.stringify(environment)}`],
  ])('is redacted in %s', (_label, print) => {
    const printed = print();
    expect(printed).not.toContain(value);
    expect(printed).toContain('[redacted]');
    // The settings that are not secret still print, so the redaction is the secret's alone.
    expect(printed).toContain('https://tasks.example.test');
  });

  test('is named when it is missing', () => {
    expect(() => readSettings(schema, { ...settings })).toThrow(/exampleApiKey/);
  });

  test('is left out of the error when its value is refused', () => {
    const strict = environmentSchema.extend({ EXAMPLE_API_KEY: secret(z.string().min(64)) });
    let message = '';
    try {
      readSettings(strict, { ...settings, EXAMPLE_API_KEY: value });
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toContain('exampleApiKey');
    expect(message).not.toContain(value);
  });
});

describe('the configuration module', () => {
  test('reads no file and no process', async () => {
    const source = await Bun.file(
      new URL('./environment-configuration.ts', import.meta.url),
    ).text();
    const imports = [...source.matchAll(/from\s+'([^']+)'/g)].map((match) => String(match[1]));
    expect(imports.filter((name) => name.startsWith('node:') || name === 'process')).toEqual([]);
    expect(source).not.toMatch(/\bprocess\.env\b|\bBun\.env\b|import\.meta\.env/);
  });
});
