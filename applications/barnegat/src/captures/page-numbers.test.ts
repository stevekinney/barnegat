import { describe, expect, test } from 'bun:test';

import { pageNumbers } from './page-numbers.ts';

describe('the numbered pages beside a page', () => {
  test.each([
    ['the only page', 0, false, [undefined, false, undefined, 1, undefined]],
    ['the first page', 0, true, [undefined, false, undefined, 1, 2]],
    ['the second', 50, true, [undefined, false, 1, 2, 3]],
    ['the third, beside the first', 100, true, [1, false, 2, 3, 4]],
    ['a later one, last', 200, false, [1, true, 4, 5, undefined]],
    ['one that starts partway, after some were taken away', 47, true, [undefined, false, 1, 2, 3]],
  ] as const)('%s', (_, before, hasNext, expected) => {
    const { first, gap, previous, current, next } = pageNumbers({ before, hasNext });
    expect([first, gap, previous, current, next]).toEqual([...expected]);
  });
});
