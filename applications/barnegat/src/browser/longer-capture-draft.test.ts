import { describe, expect, test } from 'bun:test';

import type { DraftStorage } from './capture-draft.ts';
import {
  EMPTY_DRAFT,
  afterConflict,
  afterSaving,
  afterSending,
  asMarkdown,
  attemptAt,
  holdsWords,
  keepLongerDraft,
  takeKeptLongerDraft,
  withHandedWords,
  wordProblems,
  type LongerDraft,
} from './longer-capture-draft.ts';

/** Ids in the order they are made: `id-1`, `id-2` and so on. */
const maker = (): (() => string) => {
  let made = 0;
  return () => `id-${String((made += 1))}`;
};

const draft = (text: string, note = ''): LongerDraft => ({ text, note, sent: undefined });

/** A draft whose words went out once, whole or as that many lines. */
const sentOnce = (words: LongerDraft, count: number, newId: () => string): LongerDraft =>
  afterSending(words, attemptAt(words, count, newId));

describe('the ids a longer capture is sent with', () => {
  test.each<{
    name: string;
    first: LongerDraft;
    firstCount: number;
    change?: Partial<LongerDraft>;
    count: number;
    ids: string[];
  }>([
    {
      name: 'the same words and note keep their id',
      first: draft('Alpha', 'Why'),
      firstCount: 1,
      count: 1,
      ids: ['id-1'],
    },
    {
      name: 'the same split keeps an id for each line, in order',
      first: draft('Alpha\n\nBeta'),
      firstCount: 2,
      count: 2,
      ids: ['id-1', 'id-2'],
    },
    {
      name: 'other words get their own id',
      first: draft('Alpha'),
      firstCount: 1,
      change: { text: 'Beta' },
      count: 1,
      ids: ['id-2'],
    },
    {
      name: 'the same words with another note get their own id',
      first: draft('Alpha', 'Why'),
      firstCount: 1,
      change: { note: 'Because' },
      count: 1,
      ids: ['id-2'],
    },
    {
      name: 'words sent whole and then split are other captures',
      first: draft('Alpha\n\nBeta'),
      firstCount: 1,
      count: 2,
      ids: ['id-2', 'id-3'],
    },
    {
      name: 'words split and then sent whole are another capture',
      first: draft('Alpha\n\nBeta'),
      firstCount: 2,
      count: 1,
      ids: ['id-3'],
    },
  ])('$name', ({ first, firstCount, change, count, ids }) => {
    const newId = maker();
    const sent = sentOnce(first, firstCount, newId);
    expect(attemptAt({ ...sent, ...change }, count, newId).ids).toEqual(ids);
  });

  test('words refused for their id are tried again with a new one', () => {
    const newId = maker();
    const refused = afterConflict(sentOnce(draft('Alpha', 'Why'), 1, newId));
    expect(refused).toMatchObject({ text: 'Alpha', note: 'Why' });
    expect(attemptAt(refused, 1, newId).ids).toEqual(['id-2']);
  });
});

describe('the fields once a longer capture is saved', () => {
  test.each<{ name: string; since: Partial<LongerDraft>; left: { text: string; note: string } }>([
    { name: 'both empty', since: {}, left: { text: '', note: '' } },
    {
      name: 'words written while it was being saved stay, with their note',
      since: { text: 'Alpha and more' },
      left: { text: 'Alpha and more', note: 'Why' },
    },
    {
      name: 'a note changed while it was being saved stays, with its words',
      since: { note: 'Why not' },
      left: { text: 'Alpha', note: 'Why not' },
    },
  ])('$name', ({ since, left }) => {
    const newId = maker();
    const saved = afterSaving({ ...sentOnce(draft('Alpha', 'Why'), 1, newId), ...since });
    expect(saved).toEqual({ ...left, sent: undefined });
    // What is left has not been sent, even when somebody types the saved words again.
    expect(attemptAt({ ...saved, text: 'Alpha', note: 'Why' }, 1, newId).ids).toEqual(['id-2']);
  });
});

describe('words handed over by the palette', () => {
  const sent = { id: 'tried', text: 'Alpha' };
  test.each<{
    name: string;
    held: LongerDraft;
    handed: Parameters<typeof withHandedWords>[1];
    expected: LongerDraft;
  }>([
    {
      name: 'nothing typed leaves what the sheet was keeping',
      held: draft('Kept', 'Note'),
      handed: { text: '  ' },
      expected: draft('Kept', 'Note'),
    },
    {
      name: 'they fill an empty sheet exactly as typed',
      held: EMPTY_DRAFT,
      handed: { text: ' Alpha ' },
      expected: draft(' Alpha '),
    },
    {
      name: 'they follow what the sheet was keeping, so neither is lost',
      held: draft('Kept', 'Note'),
      handed: { text: 'Alpha' },
      expected: draft('Kept\n\nAlpha', 'Note'),
    },
    {
      name: 'they keep a note that was waiting for words',
      held: draft('', 'Note'),
      handed: { text: 'Alpha', sent },
      expected: draft('Alpha', 'Note'),
    },
    {
      name: 'they keep the id the palette tried them with, since it may have saved them',
      held: EMPTY_DRAFT,
      handed: { text: 'Alpha', sent },
      expected: { text: 'Alpha', note: '', sent: { text: 'Alpha', note: '', ids: ['tried'] } },
    },
    {
      name: 'other words don’t take that id',
      held: EMPTY_DRAFT,
      handed: { text: 'Beta', sent },
      expected: draft('Beta'),
    },
  ])('$name', ({ held, handed, expected }) => {
    expect(withHandedWords(held, handed)).toEqual(expected);
  });
});

test.each([
  ['', '', { text: 'Write what has your attention first.' }],
  [' \n ', 'A note', { text: 'Write what has your attention first.' }],
  ['a'.repeat(10_000), 'a'.repeat(10_000), {}],
  ['a'.repeat(10_001), '', { text: 'Keep it under 10,000 characters.' }],
  ['Alpha', 'a'.repeat(10_001), { note: 'Keep it under 10,000 characters.' }],
])('says what is wrong with the words and the note', (text, note, problems) => {
  expect(wordProblems({ text, note })).toEqual(problems);
});

test.each([
  ['', '', false],
  [' \n', '\t', false],
  ['Alpha', '', true],
  ['', 'Why', true],
])('knows when there is something to lose', (text, note, expected) => {
  expect(holdsWords({ text, note })).toBe(expected);
});

const storage = (): (() => DraftStorage) => {
  const kept = new Map<string, string>();
  return () => ({
    getItem: (key) => kept.get(key) ?? null,
    setItem: (key, value) => void kept.set(key, value),
    removeItem: (key) => void kept.delete(key),
  });
};

describe('a longer draft kept while its person is signed out', () => {
  test('comes back once with its note and the ids it was sent with', () => {
    const tab = storage();
    const sent = sentOnce(draft('Alpha\n\nBeta', 'Why'), 2, maker());
    expect(keepLongerDraft(tab, 'ada', sent)).toBe(true);
    expect(takeKeptLongerDraft(tab, 'grace')).toBeUndefined();
    expect(takeKeptLongerDraft(tab, 'ada')).toEqual(sent);
    expect(takeKeptLongerDraft(tab, 'ada')).toBeUndefined();
  });

  test('what is not one is not read as one', () => {
    for (const stored of ['{', '{"text":"Alpha"}', 'null']) {
      expect(
        takeKeptLongerDraft(() => ({ ...storage()(), getItem: () => stored }), 'ada'),
      ).toBeUndefined();
    }
  });
});

describe('what the editor holds, as Markdown to save', () => {
  test.each([
    ['one line', 'Alpha\n', 'Alpha'],
    ['two paragraphs', 'Alpha\n\nBeta\n', 'Alpha\n\nBeta'],
    ['a blank line between', 'Alpha\n\n<br />\n\nBeta\n', 'Alpha\n\n\n\nBeta'],
    ['blank lines at both ends', '<br />\n\nAlpha\n\n<br />\n\n<br />\n', 'Alpha'],
    ['nothing but Return', '<br />\n', ''],
    ['a list item with nothing in it', '- eggs\n- <br />\n', '- eggs'],
    ['an empty item inside an empty item', '- - <br />\n', ''],
    ['an empty task', '- a\n- [ ] <br />\n', '- a'],
    ['only an empty item', '- <br />\n', ''],
    ['a blank line in a quote', '> a\n>\n> <br />\n>\n> b\n', '> a\n>\n>\n>\n> b'],
    ['a line break written out', 'Use \\<br /> here\n', 'Use \\<br /> here'],
    ['a line of that markup, written out', '\\<br />\n', '\\<br />'],
    ['code that holds one', '```\n<br />\n\nx\n```\n', '```\n<br />\n\nx\n```'],
    [
      'code, then a blank line',
      '````\n```\n<br />\n````\n\n<br />\n\nx\n',
      '````\n```\n<br />\n````\n\n\n\nx',
    ],
    ['words with no editor behind them', 'Alpha', 'Alpha'],
  ])('%s', (_, held, saved) => {
    expect(asMarkdown(held)).toBe(saved);
  });
});
