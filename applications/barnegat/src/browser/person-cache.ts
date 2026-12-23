// One TanStack Query cache for each person. A cache never holds two people's records, so signing
// in as someone else can't show what the last person read.
import { QueryClient } from '@tanstack/svelte-query';

export interface PersonCaches {
  /** The cache that belongs to this person, made the first time it is asked for. */
  for(personId: string): QueryClient;
}

export function createPersonCaches(): PersonCaches {
  const caches = new Map<string, QueryClient>();
  return {
    for(personId) {
      if (personId === '') throw new Error('A cache belongs to a person');
      let cache = caches.get(personId);
      if (cache === undefined) {
        cache = new QueryClient();
        caches.set(personId, cache);
      }
      return cache;
    },
  };
}

const tabCaches = createPersonCaches();

/**
 * The cache for a person on this page. A browser tab keeps one for each person for as long as it
 * is open. A Worker renders pages for many people in one isolate, so there each render gets a
 * cache of its own that is dropped with it.
 */
export function personCache(personId: string): QueryClient {
  return typeof document === 'undefined'
    ? createPersonCaches().for(personId)
    : tabCaches.for(personId);
}
