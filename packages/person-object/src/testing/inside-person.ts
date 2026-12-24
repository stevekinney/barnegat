// What a suite running inside workerd needs to drive a person object and to read the object's
// tables directly.
import { spyOn } from 'bun:test';
import { env } from 'cloudflare:workers';
import { SCOPES } from '@barnegat/protocol';
import { runInDurableObject } from '@lostgradient/workerd-testing/runtime';
import { z } from 'zod';
import type { PersonCaller } from '../person.ts';
import { createStore, type StoreStorage } from '../store.ts';
import { rpcReplySchema, streamOf, type RpcReply } from './replies.ts';
import { readFrames } from './server-sent-events.ts';
import type { Person } from './switchable-person.ts';

export type Storage = StoreStorage & {
  kv: { get(key: string): unknown; put(key: string, value: unknown): void };
};

function isStorage(value: unknown): value is Storage {
  return typeof value === 'object' && value !== null && 'sql' in value && 'kv' in value;
}

function hasPeople(value: unknown): value is { PEOPLE: DurableObjectNamespace<Person> } {
  return typeof value === 'object' && value !== null && 'PEOPLE' in value;
}

if (!hasPeople(env)) throw new Error('The suite needs the PEOPLE binding');
const people = env.PEOPLE;
export const person = (name: string) => people.get(people.idFromName(name));

export const callerFor = (personId: string, scopes: readonly string[] = SCOPES): PersonCaller => ({
  personId,
  scopes,
  method: 'browser-session',
  requestId: 'suite',
});

/** Run `callback` inside `name`'s object, with its storage. */
export function inside<Result>(
  name: string,
  callback: (storage: Storage) => Result,
): Promise<Result> {
  return runInDurableObject(person(name), (_instance: unknown, state) => {
    if (!isStorage(state.storage)) throw new Error("The object's storage has no SQL");
    return callback(state.storage);
  });
}

/** A JSON-RPC call on `name`'s object, answered with the response as the router would get it. */
export function rpcResponse(
  name: string,
  method: string,
  params: unknown,
  caller: PersonCaller = callerFor(name),
): Promise<Response> {
  return person(name).serve(
    new Request('https://person.test/jsonrpc', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    }),
    caller,
  );
}

export async function rpc(
  name: string,
  method: string,
  params: unknown,
  who = name,
): Promise<RpcReply> {
  const response = await rpcResponse(name, method, params, callerFor(who));
  return rpcReplySchema.parse(await response.json());
}

/** A REST request to `name`'s object, as that person. */
export function restCall(
  name: string,
  method: string,
  path: string,
  body?: unknown,
  requestId = 'suite',
): Promise<Response> {
  return person(name).serve(
    new Request(`https://person.test${path}`, {
      method,
      ...(body === undefined
        ? {}
        : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
    }),
    { ...callerFor(name), requestId },
  );
}

export async function follow(name: string, fromCursor?: string, requestId = 'suite') {
  const query = fromCursor === undefined ? '' : `?fromCursor=${fromCursor}`;
  const response = await person(name).serve(
    new Request(`https://person.test/v1/subscriptions/changes.subscribe${query}`, {
      headers: { accept: 'text/event-stream' },
    }),
    { ...callerFor(name), requestId },
  );
  return { response, frames: readFrames(streamOf(response)) };
}

export const jsonObjectSchema = z.record(z.string(), z.unknown());

/** What the object wrote to the error log while `run` ran: one parsed object for each line. */
export async function errorLog<Result>(
  run: () => Promise<Result>,
): Promise<{ result: Result; lines: Array<Record<string, unknown>> }> {
  const written: unknown[] = [];
  const spy = spyOn(console, 'error').mockImplementation((...line: unknown[]) => {
    written.push(line[0]);
  });
  try {
    const result = await run();
    return {
      result,
      lines: written.map((line) => jsonObjectSchema.parse(JSON.parse(String(line)))),
    };
  } finally {
    spy.mockRestore();
  }
}

export const counts = (storage: Storage) => ({
  items: storage.sql.exec<{ n: number }>('SELECT count(*) AS n FROM items').toArray()[0]?.n,
  settings: storage.sql.exec<{ n: number }>('SELECT count(*) AS n FROM settings').toArray()[0]?.n,
  changes: storage.sql.exec<{ n: number }>('SELECT count(*) AS n FROM changes').toArray()[0]?.n,
  version: createStore(storage).version(),
});

export const tables = (storage: Storage) =>
  storage.sql
    .exec<{ name: string }>(
      `SELECT name FROM sqlite_schema
       WHERE type = 'table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' AND name NOT LIKE '\\_cf\\_%' ESCAPE '\\'
       ORDER BY name`,
    )
    .toArray()
    .map((row) => row.name);

export const columns = (storage: Storage, table: string) =>
  storage.sql
    .exec<{ name: string }>(`SELECT name FROM pragma_table_info('${table}')`)
    .toArray()
    .map((row) => row.name);

let sequence = 0;
/** A fresh object name, so no case sees another's records. */
export const fresh = (label: string) => `${label}-${(sequence += 1)}`;
export const id = () => crypto.randomUUID();
