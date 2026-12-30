import { describe, expect, test } from 'bun:test';

import type { DraftStorage } from './capture-draft.ts';
import {
  EMPTY_DRAFT,
  afterConflict,
  afterFailing,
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
      name: 'a line written under them while they were being saved is all that is left',
      since: { text: 'Alpha\n\nBeta' },
      left: { text: 'Beta', note: '' },
    },
    {
      name: 'that line keeps a note written for it',
      since: { text: 'Alpha\n\nBeta', note: 'Why not' },
      left: { text: 'Beta', note: 'Why not' },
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

/**
 * What can happen to the sheet, in any order. Each step that writes uses words of its own:
 *
 * - `line` writes a line under the others, and `more` adds to the last one.
 * - `hand` closes the sheet and hands it words from the palette, which can come during a save.
 * - `add` and `split` press the buttons, or "Try again" after a failure. Nothing else is sent
 *   while a save is on its way.
 * - `saved`, `refused` and `lost` answer that save. `lost` saves the words and says it failed.
 */
type Step = 'line' | 'more' | 'hand' | 'add' | 'split' | 'saved' | 'refused' | 'lost';

/** The sheet with a server that saves each id once, which is what the real one promises. */
function sheetAndServer() {
  const server = new Map<string, string>();
  const newId = maker();
  let made = 0;
  let held = EMPTY_DRAFT;
  let pressed: 'add' | 'split' = 'add';
  let onItsWay: ReadonlyMap<string, string> | undefined;

  const send = (split: boolean): void => {
    if (onItsWay !== undefined || held.text === '') return;
    pressed = split ? 'split' : 'add';
    const lines = split ? held.text.split(/\n+/) : [held.text];
    const attempt = attemptAt(held, lines.length, newId);
    held = afterSending(held, attempt);
    onItsWay = new Map(attempt.ids.map((id, index) => [id, lines[index] ?? '']));
  };
  const answer = (saves: boolean, says: 'saved' | 'failed'): void => {
    if (onItsWay === undefined) return;
    if (saves) for (const [id, words] of onItsWay) server.set(id, words);
    onItsWay = undefined;
    held = says === 'saved' ? afterSaving(held) : afterFailing(held);
  };
  const word = (): string => `w${String((made += 1))}`;
  const steps: Record<Step, () => void> = {
    line: () => {
      held = { ...held, text: held.text === '' ? word() : `${held.text}\n\n${word()}` };
    },
    more: () => {
      if (held.text !== '') held = { ...held, text: `${held.text} ${word()}` };
    },
    hand: () => {
      held = withHandedWords(held, { text: word() });
    },
    add: () => {
      send(false);
    },
    split: () => {
      send(true);
    },
    saved: () => {
      answer(true, 'saved');
    },
    refused: () => {
      answer(false, 'failed');
    },
    lost: () => {
      answer(true, 'failed');
    },
  };
  return {
    server: () => [...server.values()],
    text: () => held.text,
    words: () => Array.from({ length: made }, (_, index) => `w${String(index + 1)}`),
    take: (step: Step) => {
      steps[step]();
    },
    /** Lets the last save through, and saves what is left the same way. */
    finish: () => {
      for (const step of ['saved', pressed, 'saved'] as const) steps[step]();
    },
  };
}

describe('no order of writing, closing, handing over, failing and trying again loses a word', () => {
  test.each<{ name: string; steps: Step[]; left: string; server: string[] }>([
    {
      name: 'handed over before anything is sent',
      steps: ['line', 'hand', 'add', 'saved'],
      left: '',
      server: ['w1\n\nw2'],
    },
    {
      name: 'handed over during a save that works, so only the new words are left',
      steps: ['line', 'add', 'hand', 'saved'],
      left: 'w2',
      server: ['w1'],
    },
    {
      name: 'handed over during a save that fails, so both are left in order',
      steps: ['line', 'add', 'hand', 'refused'],
      left: 'w1\n\nw2',
      server: [],
    },
    {
      name: 'handed over twice during a save, and more typed after',
      steps: ['line', 'add', 'hand', 'more', 'hand', 'saved'],
      left: 'w2 w3\n\nw4',
      server: ['w1'],
    },
    {
      name: 'a line written during a save, then words handed over',
      steps: ['line', 'add', 'line', 'hand', 'saved'],
      left: 'w2\n\nw3',
      server: ['w1'],
    },
    {
      name: 'the same, and the save fails',
      steps: ['line', 'add', 'line', 'hand', 'refused'],
      left: 'w1\n\nw2\n\nw3',
      server: [],
    },
    {
      name: 'handed over during a split that works',
      steps: ['line', 'line', 'split', 'hand', 'saved'],
      left: 'w3',
      server: ['w1', 'w2'],
    },
    {
      name: 'handed over after a split that failed, and split again',
      steps: ['line', 'line', 'split', 'refused', 'hand', 'split', 'saved'],
      left: '',
      server: ['w1', 'w2', 'w3'],
    },
    {
      name: 'changed to one line after a split that failed, and saved as what it says',
      steps: ['line', 'split', 'refused', 'more', 'split', 'saved'],
      left: '',
      server: ['w1 w2'],
    },
    {
      name: 'a split whose answer was lost, tried again unchanged, adds nothing',
      steps: ['line', 'line', 'split', 'lost', 'split', 'saved'],
      left: '',
      server: ['w1', 'w2'],
    },
    {
      name: 'a second press during a save sends nothing',
      steps: ['line', 'add', 'split', 'add', 'saved'],
      left: '',
      server: ['w1'],
    },
    {
      name: 'a line changed during a save is another version of it, and is left whole',
      steps: ['line', 'add', 'more', 'saved'],
      left: 'w1 w2',
      server: ['w1'],
    },
    {
      // Nothing says whether they were saved, and they can't be told apart from words that weren't.
      name: 'words changed after an answer was lost are another capture',
      steps: ['line', 'add', 'lost', 'hand', 'add', 'saved'],
      left: '',
      server: ['w1', 'w1\n\nw2'],
    },
  ])('$name', ({ steps, left, server }) => {
    const sheet = sheetAndServer();
    for (const step of steps) sheet.take(step);
    expect(sheet.text()).toBe(left);
    expect(sheet.server()).toEqual(server);
  });

  test('in every order of seven steps', () => {
    const STEPS: Step[] = ['line', 'more', 'hand', 'add', 'split', 'saved', 'refused', 'lost'];
    /**
     * Whether these steps can save a word twice, for the two reasons in the table above: a line
     * changed while it was being saved, and words that aren't the same once an answer was lost.
     */
    const mayRepeat = (steps: readonly Step[]): boolean => {
      let press: 'add' | 'split' | undefined;
      let isOnItsWay = false;
      let changed = false;
      let isLost = false;
      for (const step of steps) {
        if (step === 'add' || step === 'split') {
          if (isOnItsWay) continue;
          if (isLost && (changed || step !== press)) return true;
          press = step;
          isOnItsWay = true;
          changed = false;
        } else if (step === 'line' || step === 'more' || step === 'hand') {
          if (step === 'more' && isOnItsWay) return true;
          changed = true;
        } else if (isOnItsWay) {
          isOnItsWay = false;
          isLost = step === 'lost' || (isLost && step === 'refused');
        }
      }
      return isLost && changed;
    };
    const wrong: string[] = [];
    let orders = 0;
    const follow = (steps: readonly Step[]): void => {
      if (steps.length === 7) {
        orders += 1;
        const sheet = sheetAndServer();
        for (const step of steps) sheet.take(step);
        sheet.finish();
        const saved = sheet.server().join(' ').split(/\s+/);
        for (const word of sheet.words()) {
          const times = saved.filter((one) => one === word).length;
          if (times === 0 || (times > 1 && !mayRepeat(steps))) {
            wrong.push(`${steps.join(', ')}: ${word} saved ${String(times)} times`);
          }
        }
        return;
      }
      for (const step of STEPS) follow([...steps, step]);
    };
    follow(['line']);
    expect(orders).toBe(STEPS.length ** 6);
    expect(wrong.slice(0, 5)).toEqual([]);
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
    const sent = afterFailing(sentOnce(draft('Alpha\n\nBeta', 'Why'), 2, maker()));
    expect(keepLongerDraft(tab, 'ada', sent)).toBe(true);
    expect(takeKeptLongerDraft(tab, 'grace')).toBeUndefined();
    expect(takeKeptLongerDraft(tab, 'ada')).toEqual(sent);
    expect(takeKeptLongerDraft(tab, 'ada')).toBeUndefined();
  });

  test('comes back whole when part of it was still being saved', () => {
    const tab = storage();
    const saving = sentOnce(draft('Alpha', 'Why'), 1, maker());
    keepLongerDraft(tab, 'ada', withHandedWords(saving, { text: 'Beta' }));
    expect(takeKeptLongerDraft(tab, 'ada')).toMatchObject({ text: 'Alpha\n\nBeta', note: 'Why' });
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
