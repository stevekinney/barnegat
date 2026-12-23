import { describe, expect, test } from 'bun:test';

import {
  asBrowserSentIt,
  isLocalRequest,
  isRecognizedHost,
  isSameOriginWrite,
  isWrite,
} from './guards.ts';

const production = {
  environment: 'production',
  publicOrigin: 'https://tasks.example.test',
} as const;
const development = {
  environment: 'development',
  publicOrigin: 'https://main.barnegat.localhost',
} as const;

describe('isRecognizedHost', () => {
  test.each([
    ['the public origin', production, 'https://tasks.example.test/inbox', true],
    [
      'the public origin over the proxy scheme',
      development,
      'http://main.barnegat.localhost/',
      true,
    ],
    ['another name pointed at the server', production, 'https://tasks.attacker.test/', false],
    ['the public host on another port', production, 'https://tasks.example.test:8443/', false],
    ['a subdomain of the public host', production, 'https://evil.tasks.example.test/', false],
    ['loopback in development', development, 'http://127.0.0.1:6368/', true],
    ['localhost in development', development, 'http://localhost:8787/', true],
    ['IPv6 loopback in development', development, 'http://[::1]:8787/', true],
    ['another local name in development', development, 'http://other.barnegat.localhost/', false],
    ['a rebinding name in development', development, 'http://attacker.test:6368/', false],
    ['loopback in production', production, 'http://127.0.0.1/', false],
    ['localhost in production', production, 'http://localhost/', false],
  ])('%s', (_label, settings, address, expected) => {
    expect(isRecognizedHost(new URL(address), settings)).toBe(expected);
  });
});

describe('isWrite', () => {
  test.each([
    ['GET', false],
    ['HEAD', false],
    ['OPTIONS', false],
    ['get', false],
    ['POST', true],
    ['PUT', true],
    ['PATCH', true],
    ['DELETE', true],
  ])('%s', (method, expected) => {
    expect(isWrite(method)).toBe(expected);
  });
});

const write = (address: string, origin: string | undefined) =>
  new Request(address, { method: 'POST', headers: origin === undefined ? {} : { origin } });

describe('isSameOriginWrite', () => {
  test.each([
    [
      'its own origin',
      production,
      'https://tasks.example.test/api/jsonrpc',
      'https://tasks.example.test',
      true,
    ],
    [
      'another site',
      production,
      'https://tasks.example.test/api/jsonrpc',
      'https://attacker.test',
      false,
    ],
    [
      'a subdomain',
      production,
      'https://tasks.example.test/api/jsonrpc',
      'https://x.tasks.example.test',
      false,
    ],
    [
      'the same host over plain HTTP',
      production,
      'https://tasks.example.test/inbox',
      'http://tasks.example.test',
      false,
    ],
    ['no origin at all', production, 'https://tasks.example.test/inbox', undefined, false],
    [
      'the opaque origin of a sandboxed page',
      production,
      'https://tasks.example.test/inbox',
      'null',
      false,
    ],
    [
      'the proxy-rewritten origin in development',
      development,
      'http://main.barnegat.localhost/inbox',
      'http://main.barnegat.localhost',
      true,
    ],
    [
      'the public origin in development',
      development,
      'http://main.barnegat.localhost/inbox',
      'https://main.barnegat.localhost',
      true,
    ],
    [
      'loopback to itself in development',
      development,
      'http://127.0.0.1:6368/inbox',
      'http://127.0.0.1:6368',
      true,
    ],
    [
      'another local application in development',
      development,
      'http://127.0.0.1:6368/inbox',
      'http://127.0.0.1:3000',
      false,
    ],
    [
      'another checkout in development',
      development,
      'http://main.barnegat.localhost/inbox',
      'https://other.barnegat.localhost',
      false,
    ],
  ])('a write from %s', (_label, settings, address, origin, expected) => {
    expect(isSameOriginWrite(write(address, origin), settings)).toBe(expected);
  });
});

describe('asBrowserSentIt', () => {
  test.each([
    [
      'a write through the proxy that rewrote its origin',
      development,
      ['http://main.barnegat.localhost/inbox?page=2', 'http://main.barnegat.localhost'],
      ['https://main.barnegat.localhost/inbox?page=2', 'https://main.barnegat.localhost'],
    ],
    [
      'a write through the proxy that left its origin alone',
      development,
      ['http://main.barnegat.localhost/inbox', 'https://main.barnegat.localhost'],
      ['https://main.barnegat.localhost/inbox', 'https://main.barnegat.localhost'],
    ],
    [
      'loopback, which has no proxy',
      development,
      ['http://127.0.0.1:6368/inbox', 'http://127.0.0.1:6368'],
      ['http://127.0.0.1:6368/inbox', 'http://127.0.0.1:6368'],
    ],
    [
      'the deployed address',
      production,
      ['https://tasks.example.test/inbox', 'https://tasks.example.test'],
      ['https://tasks.example.test/inbox', 'https://tasks.example.test'],
    ],
  ])('%s', (_label, settings, [address = '', origin], expected) => {
    const sent = asBrowserSentIt(write(address, origin), settings);
    expect([sent.url, sent.headers.get('origin')]).toEqual([...expected]);
    expect(sent.method).toBe('POST');
  });
});

describe('isLocalRequest', () => {
  test.each([
    ['the named local address', development, 'http://main.barnegat.localhost/', true],
    ['loopback', development, 'http://127.0.0.1:6368/', true],
    ['a public name in development', development, 'https://tasks.example.test/', false],
    ['a local name in production', production, 'http://main.barnegat.localhost/', false],
    ['loopback in production', production, 'http://127.0.0.1/', false],
  ])('%s', (_label, settings, address, expected) => {
    expect(isLocalRequest(new URL(address), settings)).toBe(expected);
  });
});
