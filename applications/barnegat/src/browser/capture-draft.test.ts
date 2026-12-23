import { describe, expect, test } from 'bun:test';

import {
  afterConflict,
  afterSaving,
  afterSending,
  captureIdOf,
  captureProblem,
  keepDraft,
  takeKeptDraft,
  type CaptureDraft,
  type DraftStorage,
} from './capture-draft.ts';

const draft = (text: string): CaptureDraft => ({ text, freshId: 'first', sent: undefined });

describe('a capture draft', () => {
  test('sends the same words again with the same id', () => {
    const sent = afterSending(draft('Alpha'), 'second');
    expect(captureIdOf(sent)).toBe('first');
    expect(captureIdOf(afterSending(sent, 'third'))).toBe('first');
  });

  test('sends words changed before the answer arrives with their own id', () => {
    const sent = afterSending(draft('Alpha'), 'second');
    const changed = { ...sent, text: 'Beta' };
    expect(captureIdOf(changed)).toBe('second');
    // The first words were not saved as far as the page knows, so going back keeps their id.
    expect(captureIdOf({ ...changed, text: 'Alpha' })).toBe('first');
    // Words written after both get an id neither used.
    expect(captureIdOf({ ...afterSending(changed, 'third'), text: 'Gamma' })).toBe('third');
  });

  test('empties the field once its words are saved, and saves them again under a new id', () => {
    const saved = afterSaving(afterSending(draft('Alpha'), 'second'));
    expect(saved.text).toBe('');
    expect(captureIdOf({ ...saved, text: 'Alpha' })).toBe('second');
  });

  test('keeps words typed while the ones before them were being saved', () => {
    const sent = afterSending(draft('First thought'), 'second');
    const saved = afterSaving({ ...sent, text: 'Second thought' });
    expect(saved.text).toBe('Second thought');
    expect(captureIdOf(saved)).toBe('second');
  });

  test('tries refused words again with a new id', () => {
    const refused = afterConflict(afterSending(draft('Alpha'), 'second'));
    expect(refused.text).toBe('Alpha');
    expect(captureIdOf(refused)).toBe('second');
  });
});

/** A tab's storage, or as much of it as a draft needs. */
const storage = (): (() => DraftStorage) => {
  const kept = new Map<string, string>();
  return () => ({
    getItem: (key) => kept.get(key) ?? null,
    setItem: (key, value) => void kept.set(key, value),
    removeItem: (key) => void kept.delete(key),
  });
};

const refusing = (): DraftStorage => {
  throw new Error('blocked');
};

describe('a draft kept while its person is signed out', () => {
  test('comes back once, with the id it was sent with, and only to that person', () => {
    const tab = storage();
    const sent = afterSending(draft('Alpha'), 'second');
    expect(keepDraft(tab, 'ada', sent)).toBe(true);
    expect(takeKeptDraft(tab, 'grace')).toBeUndefined();
    const back = takeKeptDraft(tab, 'ada');
    expect(back).toEqual(sent);
    expect(back && captureIdOf(back)).toBe('first');
    expect(takeKeptDraft(tab, 'ada')).toBeUndefined();
  });

  test('is not kept by a browser that refuses, and what is not a draft is not read as one', () => {
    expect(keepDraft(refusing, 'ada', draft('Alpha'))).toBe(false);
    expect(takeKeptDraft(refusing, 'ada')).toBeUndefined();
    for (const stored of ['{', '{"text":7}', 'null']) {
      expect(
        takeKeptDraft(() => ({ ...storage()(), getItem: () => stored }), 'ada'),
      ).toBeUndefined();
    }
  });
});

test.each([
  ['   ', 'Enter something to capture.'],
  ['a'.repeat(10_001), 'A capture is at most 10,000 characters.'],
  ['a'.repeat(10_000), undefined],
])('says why words can’t be captured', (text, problem) => {
  expect(captureProblem(text)).toBe(problem);
});
