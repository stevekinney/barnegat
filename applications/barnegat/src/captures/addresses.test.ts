import { describe, expect, it } from 'bun:test';

import { catalog } from '@barnegat/protocol';

import {
  doneListInput,
  historyAddress,
  historyListInput,
  inboxAddress,
  inboxListInput,
  readHistoryAddress,
  readInboxAddress,
} from './addresses.ts';

const at = (path: string): URL => new URL(path, 'https://barnegat.test');

describe('the Inbox’s address', () => {
  it.each([
    ['/inbox', 'all', undefined],
    ['/inbox?show=drafts', 'drafts', undefined],
    ['/inbox?show=skipped&after=12.1', 'skipped', '12.1'],
    ['/inbox?show=done&after=30.12.0', 'done', '30.12.0'],
  ] as const)('%s round-trips', (path, show, after) => {
    expect(readInboxAddress(at(path))).toEqual({ show, after });
    expect(inboxAddress({ show, after })).toBe(path);
  });

  it.each([
    ['/inbox?show=everything', 'all'],
    ['/inbox?after=nonsense', 'all'],
    // A place among the done captures is no place among the waiting ones, and the reverse.
    ['/inbox?after=30.12.0', 'all'],
    ['/inbox?show=done&after=12.1', 'done'],
  ] as const)('%s, typed by hand, still opens a page', (path, show) => {
    expect(readInboxAddress(at(path))).toEqual({ show, after: undefined });
  });
});

describe('capture history’s address', () => {
  it('keeps the filter, the search and the place', () => {
    const read = { show: 'discarded', search: 'car & van', after: '30.12.0' } as const;
    expect(readHistoryAddress(at(historyAddress(read)))).toEqual(read);
    expect(historyAddress({ show: 'all', search: '' })).toBe('/history');
  });

  it('never asks for a longer search than the operation takes', () => {
    const { search } = readHistoryAddress(at(historyAddress({ search: 'a'.repeat(300) })));
    expect(catalog['history.list'].input.safeParse({ query: search }).success).toBe(true);
  });
});

describe('an operation’s input', () => {
  it('leaves out what an address does not say, so the first page has one key', () => {
    expect(inboxListInput('all', undefined)).toEqual({});
    expect(doneListInput(undefined)).toEqual({});
    expect(historyListInput({ show: 'all', search: ' ', after: undefined })).toEqual({});
  });

  it('says the filter, the search and the place', () => {
    expect(inboxListInput('drafts', '12.1')).toEqual({ filter: 'drafts', cursor: '12.1' });
    expect(doneListInput('30.12.0')).toEqual({ cursor: '30.12.0' });
    expect(historyListInput({ show: 'done', search: 'van', after: '30.12.0' })).toEqual({
      filter: 'done',
      query: 'van',
      cursor: '30.12.0',
    });
  });
});
