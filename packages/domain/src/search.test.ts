import { describe, expect, it } from 'bun:test';

import { matchesSearch, searchExcerpt } from './index.ts';

const marked = (text: string, query: string): string =>
  searchExcerpt(text, query)
    .map((part) => (part.matched ? `[${part.text}]` : part.text))
    .join('');

describe('matchesSearch', () => {
  it.each([
    ['any part of the words', 'Record the podcast intro', 'cast', true],
    ['words in another case', 'Record the Podcast intro', 'pODCAST', true],
    ['letters outside English, in another case', 'ÉCRIRE À ZOË', 'écrire à zoë', true],
    ['an accent typed as two characters', 'café', 'cafe\u0301', true],
    ['words the writer made bold', '**Call** Ana', 'call ana', true],
    ['words on two lines', 'Call\nAna', 'call ana', true],
    ['the address inside a link', '[plan](https://example.com/budget)', 'example.com', true],
    ['the marks themselves', 'use ** for power', '**', true],
    ['a wildcard, which is only a character', 'Buy stamps', '%', false],
    ['a wildcard that is there', '50% off', '0%', true],
    ['words without the punctuation between them', 'Pay Acme, Inc.', 'acme inc', true],
    ['words with punctuation the writer left out', 'Pay Acme Inc', 'Acme, Inc.', true],
    ['a word without its apostrophe', 'Dana still hasn’t sent it', 'hasnt', true],
    ['a word without its accent', 'Book the café', 'cafe', true],
    ['a word with an accent the writer left out', 'Book the cafe', 'café', true],
    ['a word with one wrong letter', 'Send the invoice', 'invoise', true],
    ['a word with two letters swapped', 'Send the invoice', 'invocie', true],
    ['a word with a letter missing', 'Send the invoice', 'invice', true],
    ['a word with a letter too many', 'Send the invoice', 'invooice', true],
    ['the start of a word with a wrong letter', 'Send the invoice', 'invoe', true],
    ['two words, in another order, one misspelled', 'Send the invoice to Ana', 'ana invoise', true],
    ['a word with two wrong letters', 'Send the invoice', 'imvoise', false],
    // One letter of three is a different word, and would find most of a history.
    ['a short word with a wrong letter', 'Buy a car', 'cat', false],
    ['two words of which one is not there', 'Send the invoice', 'send envelopes', false],
    ['a picture', 'Party 🎉 plans', '🎉', true],
    ['a picture that is not there', 'Party plans', '🎉', false],
    ['words that are not there', 'Buy stamps', 'envelopes', false],
    ['spaces around the words', 'Buy stamps', '  stamps  ', true],
    ['nothing, which matches everything', 'Buy stamps', '   ', true],
  ])('finds %s', (_label, text, query, found) => {
    expect(matchesSearch(text, query)).toBe(found);
  });
});

describe('searchExcerpt', () => {
  it.each([
    ['no search', 'Send the invoice', ' ', 'Send the invoice'],
    ['a match', 'Send the invoice', 'INVOICE', 'Send the [invoice]'],
    ['every match', 'cats and cats', 'cat', '[cat]s and [cat]s'],
    ['a match across punctuation', 'Pay Acme, Inc. today', 'acme inc', 'Pay [Acme, Inc]. today'],
    ['a match with an accent', 'Book the café now', 'cafe', 'Book the [café] now'],
    ['a misspelled word', 'Send the invoice', 'invoise', 'Send the [invoice]'],
    ['words in another order', 'Send Ana the invoice', 'invoice ana', 'Send [Ana] the [invoice]'],
    ['a picture', 'Party 🎉 plans', '🎉', 'Party [🎉] plans'],
    ['nothing to mark', 'Buy stamps', 'envelopes', 'Buy stamps'],
    // The address of a link is searched and isn't shown.
    ['a match outside the words shown', '[plan](https://example.com)', 'example', 'plan'],
  ])('with %s', (_label, text, query, shown) => {
    expect(marked(text, query)).toBe(shown);
  });

  it('starts nearer a match that a clipped line would not show', () => {
    const text = `${'word '.repeat(60)}then the invoice and ${'more '.repeat(60)}`;
    const shown = marked(text, 'invoice');
    expect(shown).toStartWith('…word');
    expect(shown).toContain('then the [invoice] and more');
    expect(shown).toEndWith('…');
    expect(shown.length).toBeLessThan(130);
  });
});
