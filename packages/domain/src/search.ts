// Finding captures by their words. Somebody searching rarely types exactly what somebody capturing
// did, so case, accents, punctuation and one wrong letter in a word don't matter.
import { captureLine, onOneLine, plainTextOf } from './capture-text.ts';

/** Where in a text something was found. */
interface Range {
  readonly start: number;
  readonly end: number;
}

/** A text as it is compared: small letters and digits, with one space between words. */
interface Folded {
  readonly text: string;
  /** Where each of its characters came from. */
  readonly from: readonly Range[];
}

function fold(source: string): Folded {
  let text = '';
  const from: Range[] = [];
  let at = 0;
  for (const character of source) {
    const place = { start: at, end: at + character.length };
    at = place.end;
    // An apostrophe is inside its word, and is left out as often as not.
    if (/['’‘]/.test(character)) continue;
    for (const part of character.normalize('NFD').toLowerCase()) {
      if (/\p{M}/u.test(part)) continue;
      const kept = /[\p{L}\p{N}]/u.test(part) ? part : ' ';
      if (kept === ' ' && (text === '' || text.endsWith(' '))) continue;
      text += kept;
      for (let index = 0; index < kept.length; index += 1) from.push(place);
    }
  }
  return { text, from };
}

/** Below this many letters, one wrong letter makes a different word. */
const FORGIVING_FROM = 4;

/** Whether two words are the same but for one letter added, dropped, changed or swapped. */
function nearlySame(one: string, other: string): boolean {
  let start = 0;
  while (start < one.length && one[start] === other[start]) start += 1;
  const [rest, otherRest] = [one.slice(start), other.slice(start)];
  return (
    rest.slice(1) === otherRest.slice(1) ||
    rest.slice(1) === otherRest ||
    rest === otherRest.slice(1) ||
    (rest.slice(2) === otherRest.slice(2) && rest[0] === otherRest[1] && rest[1] === otherRest[0])
  );
}

function everyPlace(text: string, wanted: string): Range[] {
  const found: Range[] = [];
  for (let at = text.indexOf(wanted); at !== -1; at = text.indexOf(wanted, at + wanted.length)) {
    found.push({ start: at, end: at + wanted.length });
  }
  return found;
}

/** Where a word is, or a word that starts nearly like it: a search is read as it is typed. */
function nearPlaces(text: string, wanted: string): Range[] {
  if (wanted.length < FORGIVING_FROM) return [];
  const found: Range[] = [];
  for (const { 0: word, index } of text.matchAll(/[^ ]+/g)) {
    const near = [wanted.length, wanted.length - 1, wanted.length + 1].some(
      (length) => length <= word.length && nearlySame(wanted, word.slice(0, length)),
    );
    if (near) found.push({ start: index, end: index + word.length });
  }
  return found;
}

/** Where `text` holds the search, or nothing when it doesn't. */
function placesOf(text: string, query: string): Range[] | undefined {
  const { text: wanted } = fold(query);
  const phrase = wanted.trim();
  if (phrase === '') {
    // Nothing but marks and pictures, which are looked for as they are.
    const exact = everyPlace(text, onOneLine(query));
    return exact.length > 0 ? exact : undefined;
  }
  const folded = fold(text);
  let found = everyPlace(folded.text, phrase);
  if (found.length === 0) {
    for (const word of phrase.split(' ')) {
      const exact = everyPlace(folded.text, word);
      const places = exact.length > 0 ? exact : nearPlaces(folded.text, word);
      if (places.length === 0) return undefined;
      found = [...found, ...places];
    }
  }
  return found.map(({ start, end }) => ({
    start: folded.from[start]?.start ?? 0,
    end: folded.from[end - 1]?.end ?? text.length,
  }));
}

/**
 * Whether a capture holds `query`, anywhere in what was typed or in the words as they are shown. An
 * empty query matches everything.
 */
export function matchesSearch(markdown: string, query: string): boolean {
  if (query.trim() === '') return true;
  return (
    placesOf(onOneLine(markdown), query) !== undefined ||
    placesOf(plainTextOf(markdown), query) !== undefined
  );
}

export interface ExcerptPart {
  readonly text: string;
  /** Whether this is what the search found. */
  readonly matched: boolean;
}

/** How much of a long capture comes before the match it was found by. */
const BEFORE_MATCH = 40;

/** A capture on one line, clipped around what a search found in it, in parts to mark the match. */
export function searchExcerpt(markdown: string, query: string): ExcerptPart[] {
  const line = captureLine(markdown);
  const unmarked = [{ text: line, matched: false }];
  if (query.trim() === '') return unmarked;
  const shown = placesOf(line, query);
  if (shown !== undefined) return partsOf(line, shown);
  const plain = plainTextOf(markdown);
  const first = placesOf(plain, query)?.toSorted((one, other) => one.start - other.start)[0];
  if (first === undefined) return unmarked;
  const from = plain.indexOf(' ', Math.max(0, first.start - BEFORE_MATCH)) + 1;
  const around = `…${captureLine(plain.slice(Math.min(from, first.start)))}`;
  return partsOf(around, placesOf(around, query) ?? []);
}

function partsOf(text: string, places: readonly Range[]): ExcerptPart[] {
  const parts: ExcerptPart[] = [];
  let at = 0;
  for (const { start, end } of places.toSorted((one, other) => one.start - other.start)) {
    if (start < at) continue;
    if (start > at) parts.push({ text: text.slice(at, start), matched: false });
    parts.push({ text: text.slice(start, end), matched: true });
    at = end;
  }
  if (at < text.length) parts.push({ text: text.slice(at), matched: false });
  return parts;
}
