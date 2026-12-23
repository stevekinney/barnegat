import { describe, expect, test } from 'bun:test';

import {
  afterConflict,
  afterSaving,
  afterSending,
  captureIdOf,
  type CaptureDraft,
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
