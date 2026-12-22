import { describe, expect, test } from 'bun:test';

import { resolveEnvironment } from './environment-configuration.ts';

describe("a person object's settings", () => {
  test('come from the bindings it is handed, under typed names', () => {
    const settings = resolveEnvironment({
      PUBLIC_ORIGIN: 'https://tasks.example.test',
      // The Worker's other bindings are there too; the object reads only its own.
      ENVIRONMENT: 'production',
      PEOPLE: {},
    });
    expect(settings.publicOrigin).toBe('https://tasks.example.test');
    expect(Object.keys(settings)).toEqual(['publicOrigin']);
  });

  test.each([
    ['is missing', {}],
    ['is not an address', { PUBLIC_ORIGIN: 'tasks.example.test' }],
    ['has a path', { PUBLIC_ORIGIN: 'https://tasks.example.test/api' }],
    ['is plain HTTP away from this machine', { PUBLIC_ORIGIN: 'http://tasks.example.test' }],
  ])('are refused when the public origin %s', (_label, bindings) => {
    expect(() => resolveEnvironment(bindings)).toThrow();
  });

  test('allow plain HTTP on this machine', () => {
    expect(resolveEnvironment({ PUBLIC_ORIGIN: 'http://localhost:8787' }).publicOrigin).toBe(
      'http://localhost:8787',
    );
  });

  test.each([undefined, null, 'bindings'])('need bindings, not %p', (bindings) => {
    expect(() => resolveEnvironment(bindings)).toThrow(TypeError);
  });
});
