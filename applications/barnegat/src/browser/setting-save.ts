// Saving a setting that has no Save button: a pick shows at once and is sent at once. Saves of one
// setting go one at a time, so two quick picks can't reach the server out of order, and the last
// pick is the one that is kept. A pick that couldn't be saved stays on screen until it is.

export type SettingSaveState<Value> =
  | { readonly status: 'idle' }
  | { readonly status: 'saving' | 'saved' | 'failed'; readonly chosen: Value };

export interface SettingSave<Value> {
  readonly state: SettingSaveState<Value>;
  /** Shows `value` and saves it. */
  pick(value: Value): void;
  /** Sends the pick that failed again. */
  retry(): void;
  /** Takes no more picks and tells nobody anything more. The last pick is still sent. */
  dispose(): void;
}

export interface SettingSaveOptions<Value> {
  /** Saves the value, and settles once the page has the answer. */
  readonly save: (value: Value) => Promise<void>;
  readonly onChange: (state: SettingSaveState<Value>) => void;
}

/**
 * What to show, given the value the server has: the pick until it is saved, and the server's value
 * from then on, since another device can change it. It is "saved" only while they agree.
 */
export function shownSetting<Value>(
  state: SettingSaveState<Value>,
  stored: Value,
): { readonly value: Value; readonly saved: boolean } {
  if (state.status === 'saving' || state.status === 'failed') {
    return { value: state.chosen, saved: false };
  }
  return { value: stored, saved: state.status === 'saved' && state.chosen === stored };
}

export function createSettingSave<Value>({
  save,
  onChange,
}: SettingSaveOptions<Value>): SettingSave<Value> {
  let state: SettingSaveState<Value> = { status: 'idle' };
  let sending = false;
  let disposed = false;

  function become(next: SettingSaveState<Value>): void {
    state = next;
    onChange(next);
  }

  async function send(value: Value): Promise<void> {
    sending = true;
    let status: 'saved' | 'failed' = 'saved';
    try {
      await save(value);
    } catch {
      status = 'failed';
    }
    sending = false;
    if (state.status === 'idle') return;
    // Another value was picked meanwhile. This save's outcome no longer matters; that value does,
    // even when the person has left the setting since.
    if (state.chosen !== value) void send(state.chosen);
    else if (!disposed) become({ status, chosen: value });
  }

  function start(value: Value): void {
    if (disposed) return;
    become({ status: 'saving', chosen: value });
    if (!sending) void send(value);
  }

  return {
    get state() {
      return state;
    },
    pick: start,
    retry() {
      if (state.status === 'failed') start(state.chosen);
    },
    dispose() {
      disposed = true;
    },
  };
}
