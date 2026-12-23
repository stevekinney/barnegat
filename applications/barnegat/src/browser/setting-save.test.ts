// A setting saves the moment it is picked, so picks can overlap with saves, with each other and
// with news from another device. Each row below is one order those can happen in.
import { describe, expect, test } from 'bun:test';

import { createSettingSave, type SettingSaveState, shownSetting } from './setting-save.ts';

type Appearance = 'system' | 'light' | 'dark';

/** A server that answers when told to, in the order told, and keeps the last value it accepted. */
function harness() {
  const sent: Appearance[] = [];
  const waiting: Array<{ value: Appearance; resolve: () => void; reject: () => void }> = [];
  let stored: Appearance = 'system';
  const states: Array<SettingSaveState<Appearance>> = [];
  const setting = createSettingSave<Appearance>({
    save(value) {
      sent.push(value);
      return new Promise((resolve, reject) => {
        waiting.push({
          value,
          resolve() {
            stored = value;
            resolve();
          },
          reject() {
            reject(new Error('offline'));
          },
        });
      });
    },
    onChange: (state) => states.push(state),
  });
  const settle = async (outcome: 'resolve' | 'reject'): Promise<void> => {
    const next = waiting.shift();
    if (next === undefined) throw new Error('Nothing is being saved');
    next[outcome]();
    // The save's own callbacks run in the microtasks after it settles.
    await Promise.resolve();
    await Promise.resolve();
  };
  return {
    setting,
    sent,
    states,
    get stored() {
      return stored;
    },
    get inFlight() {
      return waiting.length;
    },
    answer: () => settle('resolve'),
    fail: () => settle('reject'),
  };
}

type Harness = ReturnType<typeof harness>;
type Step = (at: Harness) => void | Promise<void>;

const pick =
  (value: Appearance): Step =>
  ({ setting }) => {
    setting.pick(value);
  };
const retry: Step = ({ setting }) => {
  setting.retry();
};
const answer: Step = (at) => at.answer();
const fail: Step = (at) => at.fail();

const cases: ReadonlyArray<{
  name: string;
  steps: readonly Step[];
  sent: readonly Appearance[];
  ends: SettingSaveState<Appearance>;
  stored: Appearance;
}> = [
  {
    name: 'a pick shows at once and says nothing until it is saved',
    steps: [pick('dark')],
    sent: ['dark'],
    ends: { status: 'saving', chosen: 'dark' },
    stored: 'system',
  },
  {
    name: 'a saved pick',
    steps: [pick('dark'), answer],
    sent: ['dark'],
    ends: { status: 'saved', chosen: 'dark' },
    stored: 'dark',
  },
  {
    name: 'a second pick waits for the first save, so the two can never land out of order',
    steps: [pick('dark'), pick('light')],
    sent: ['dark'],
    ends: { status: 'saving', chosen: 'light' },
    stored: 'system',
  },
  {
    name: 'the second pick is saved after the first, and only then is it "Saved"',
    steps: [pick('dark'), pick('light'), answer],
    sent: ['dark', 'light'],
    ends: { status: 'saving', chosen: 'light' },
    stored: 'dark',
  },
  {
    name: 'the last of several quick picks wins, and the ones between are never sent',
    steps: [pick('dark'), pick('light'), pick('system'), answer, answer],
    sent: ['dark', 'system'],
    ends: { status: 'saved', chosen: 'system' },
    stored: 'system',
  },
  {
    name: 'going back to the pick being saved does not send it twice',
    steps: [pick('dark'), pick('light'), pick('dark'), answer],
    sent: ['dark'],
    ends: { status: 'saved', chosen: 'dark' },
    stored: 'dark',
  },
  {
    name: 'a failed save keeps the pick',
    steps: [pick('dark'), fail],
    sent: ['dark'],
    ends: { status: 'failed', chosen: 'dark' },
    stored: 'system',
  },
  {
    name: 'trying again saves the same pick',
    steps: [pick('dark'), fail, retry, answer],
    sent: ['dark', 'dark'],
    ends: { status: 'saved', chosen: 'dark' },
    stored: 'dark',
  },
  {
    name: 'trying again can fail again',
    steps: [pick('dark'), fail, retry, fail],
    sent: ['dark', 'dark'],
    ends: { status: 'failed', chosen: 'dark' },
    stored: 'system',
  },
  {
    name: 'a double press of "Try again" sends once',
    steps: [pick('dark'), fail, retry, retry],
    sent: ['dark', 'dark'],
    ends: { status: 'saving', chosen: 'dark' },
    stored: 'system',
  },
  {
    name: 'a failure is not reported once a newer pick replaced it',
    steps: [pick('dark'), pick('light'), fail],
    sent: ['dark', 'light'],
    ends: { status: 'saving', chosen: 'light' },
    stored: 'system',
  },
  {
    name: 'a failed pick can be replaced by another',
    steps: [pick('dark'), fail, pick('light'), answer],
    sent: ['dark', 'light'],
    ends: { status: 'saved', chosen: 'light' },
    stored: 'light',
  },
  {
    name: 'trying again with nothing failed does nothing',
    steps: [retry],
    sent: [],
    ends: { status: 'idle' },
    stored: 'system',
  },
];

describe('saving a setting', () => {
  test.each([...cases])('$name', async ({ steps, sent, ends, stored }) => {
    const at = harness();
    for (const step of steps) await step(at);
    expect(at.sent).toEqual([...sent]);
    expect(at.setting.state).toEqual(ends);
    expect(at.stored).toBe(stored);
    expect(at.inFlight).toBeLessThanOrEqual(1);
    // Whoever draws the setting was told of the state it ended in.
    if (at.states.length > 0) expect(at.states.at(-1)).toEqual(ends);
  });

  test.each<[string, readonly Step[], readonly Appearance[], Appearance]>([
    ['the pick being saved', [answer], ['dark', 'light'], 'dark'],
    ['the pick that waited, once the first is saved', [answer, answer], ['dark', 'light'], 'light'],
    ['the pick that waited, once the first fails', [fail, answer], ['dark', 'light'], 'light'],
    ['nothing twice, when the pick that waited fails', [answer, fail], ['dark', 'light'], 'dark'],
  ])(
    'put away with a pick waiting, still saves %s, and tells nobody',
    async (_name, steps, sent, stored) => {
      const at = harness();
      at.setting.pick('dark');
      at.setting.pick('light');
      at.setting.dispose();
      const told = at.states.length;
      for (const step of steps) await step(at);
      expect(at.sent).toEqual([...sent]);
      expect(at.stored).toBe(stored);
      expect(at.states).toHaveLength(told);
      expect(at.inFlight).toBeLessThanOrEqual(1);
    },
  );

  test('put away, takes no more picks', () => {
    const at = harness();
    at.setting.dispose();
    at.setting.pick('dark');
    expect(at.sent).toEqual([]);
  });
});

describe('what a setting shows beside news from elsewhere', () => {
  test.each<[string, readonly Step[], Appearance, Appearance, boolean]>([
    ['with nothing picked, the stored value', [], 'light', 'light', false],
    ['while saving, the pick', [pick('dark')], 'light', 'dark', false],
    ['after a failure, the pick', [pick('dark'), fail], 'light', 'dark', false],
    ['once saved, the stored value', [pick('dark'), answer], 'dark', 'dark', true],
    [
      'once saved and changed on another device, the other value, no longer "Saved"',
      [pick('dark'), answer],
      'light',
      'light',
      false,
    ],
  ])('%s', async (_name, steps, stored, value, saved) => {
    const at = harness();
    for (const step of steps) await step(at);
    expect(shownSetting(at.setting.state, stored)).toEqual({ value, saved });
  });
});
