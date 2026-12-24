// What a capture list's address says, and the operation input it stands for. The server's load and
// the page's own read make their input here, so the answer that comes with a page is the one its
// read starts from.
import {
  HISTORY_FILTERS,
  INBOX_FILTERS,
  SEARCH_MAXIMUM_LENGTH,
  closedPlaceSchema,
  inboxPlaceSchema,
  type OperationInput,
} from '@barnegat/protocol';
import type { z } from 'zod';

export const INBOX_PATH = '/inbox';
export const HISTORY_PATH = '/history';

export type InboxFilter = (typeof INBOX_FILTERS)[number];

export type HistoryFilter = (typeof HISTORY_FILTERS)[number];

export interface InboxAddress {
  /** What waits, under one of its filters, or what is done. */
  readonly show: InboxFilter | 'done';
  /** The place the page starts after. The first page has none. */
  readonly after: string | undefined;
}

export interface HistoryAddress {
  readonly show: HistoryFilter;
  readonly search: string;
  readonly after: string | undefined;
}

function oneOf<const Value extends string>(
  values: readonly Value[],
  value: string | null,
): Value | undefined {
  return values.find((candidate) => candidate === value);
}

/** The place an address names, or none when it isn't one: an address can be typed by hand. */
function placeIn(schema: z.ZodType<string>, value: string | null): string | undefined {
  return schema.safeParse(value).data;
}

export function readInboxAddress(address: URL): InboxAddress {
  const show = oneOf([...INBOX_FILTERS, 'done'], address.searchParams.get('show')) ?? 'all';
  return {
    show,
    after: placeIn(
      show === 'done' ? closedPlaceSchema : inboxPlaceSchema,
      address.searchParams.get('after'),
    ),
  };
}

function withParameters(path: string, parameters: Record<string, string | undefined>): string {
  const given = new URLSearchParams();
  for (const [name, value] of Object.entries(parameters)) if (value) given.set(name, value);
  return given.size === 0 ? path : `${path}?${given.toString()}`;
}

export function inboxAddress({ show, after }: Partial<InboxAddress> = {}): string {
  return withParameters(INBOX_PATH, { show: show === 'all' ? undefined : show, after });
}

export function readHistoryAddress(address: URL): HistoryAddress {
  return {
    show: oneOf(HISTORY_FILTERS, address.searchParams.get('show')) ?? 'all',
    search: (address.searchParams.get('search') ?? '').slice(0, SEARCH_MAXIMUM_LENGTH),
    after: placeIn(closedPlaceSchema, address.searchParams.get('after')),
  };
}

export function historyAddress({ show, search, after }: Partial<HistoryAddress> = {}): string {
  return withParameters(HISTORY_PATH, { show: show === 'all' ? undefined : show, search, after });
}

export function inboxListInput(filter: InboxFilter, after: string | undefined) {
  return {
    ...(filter === 'all' ? {} : { filter }),
    ...(after === undefined ? {} : { cursor: after }),
  } satisfies OperationInput<'inbox.list'>;
}

export function doneListInput(after: string | undefined): OperationInput<'done.list'> {
  return after === undefined ? {} : { cursor: after };
}

export function historyListInput({ show, search, after }: HistoryAddress) {
  return {
    ...(show === 'all' ? {} : { filter: show }),
    ...(search.trim() === '' ? {} : { query: search }),
    ...(after === undefined ? {} : { cursor: after }),
  } satisfies OperationInput<'history.list'>;
}
