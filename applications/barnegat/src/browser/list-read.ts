// Where a page's list stands, for the page to say one thing about it.
interface Read<Output> {
  readonly data: Output | undefined;
  readonly initialError: unknown;
  readonly refreshError: unknown;
}

export type ListStanding = 'loading' | 'failed' | 'stale' | 'current';

/** A list that was read once is shown for as long as nothing newer could be. */
export function standingOf(read: Read<unknown>): ListStanding {
  if (read.data === undefined) return read.initialError == null ? 'loading' : 'failed';
  return read.refreshError == null ? 'current' : 'stale';
}
