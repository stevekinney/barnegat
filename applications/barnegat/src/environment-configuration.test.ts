import { describe, expect, test } from 'bun:test';

import { resolveEnvironment } from './environment-configuration.ts';

describe('resolveEnvironment', () => {
  test('reads the environment name from the Worker bindings', () => {
    expect(resolveEnvironment({ ENVIRONMENT: 'production' }).environment).toBe('production');
  });

  test('ignores bindings that are not settings', () => {
    const bindings = {
      ENVIRONMENT: 'development',
      ASSETS: { fetch: () => undefined },
    };
    expect(resolveEnvironment(bindings).environment).toBe('development');
  });

  test('rejects an environment name the schema does not know', () => {
    expect(() => resolveEnvironment({ ENVIRONMENT: 'staging' })).toThrow();
  });

  test('rejects bindings with no environment name', () => {
    expect(() => resolveEnvironment({})).toThrow();
  });

  test('throws when Velveteen passes no bindings', () => {
    expect(() => resolveEnvironment(undefined)).toThrow(TypeError);
  });
});
