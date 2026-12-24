import { describe, expect, it } from 'bun:test';
import { captureLine, matchesSearch, plainTextOf } from './index.ts';

describe('plainTextOf', () => {
  it.each([
    ['plain words', 'Call the dentist', 'Call the dentist'],
    ['spaces and lines', '  Call \n\n the\tdentist ', 'Call the dentist'],
    ['a heading', '## Kitchen', 'Kitchen'],
    ['a hash that is not a heading', '#1 priority', '#1 priority'],
    ['bullets', '- milk\n* eggs\n+ bread', 'milk eggs bread'],
    ['a numbered list', '1. first\n2) second', 'first second'],
    ['a task list', '- [ ] buy\n- [x] sell', 'buy sell'],
    ['a quote', '> so she said\n> > again', 'so she said again'],
    [
      'bold, italic and struck text',
      '**Call** *Ana* __now__ _or_ ~~never~~',
      'Call Ana now or never',
    ],
    ['marks inside marks', '**call *Ana* now**', 'call Ana now'],
    ['code', 'run `bun **test**`', 'run bun **test**'],
    ['a code block', '```ts\nconst a = 1;\n```', 'const a = 1;'],
    ['a link', 'read [the plan](https://example.com/a_b_c)', 'read the plan'],
    ['a link with bold words', '[**the** plan](https://example.com)', 'the plan'],
    ['an address in angle brackets', '<https://example.com>', 'https://example.com'],
    ['an image', '![a cat](https://example.com/cat.png)', 'a cat'],
    ['escaped marks', '1 \\* 2 \\_not italic\\_', '1 * 2 _not italic_'],
    ['written-out characters', 'Q&amp;A&#x20;today', 'Q&A today'],
    ['a rule between two lines', 'one\n\n---\n\ntwo', 'one two'],
    ['underscores inside a word', 'the snake_case_name file', 'the snake_case_name file'],
    ['stars used for arithmetic', '2 * 3 * 4', '2 * 3 * 4'],
    ['a mark nobody closed', '**half', '**half'],
    ['markup typed as text', '<script>alert(1)</script>', '<script>alert(1)</script>'],
    ['nothing but marks', '---', '---'],
  ])('reads %s', (_label, markdown, plain) => {
    expect(plainTextOf(markdown)).toBe(plain);
  });

  it.each(['[', '*', '_', '`', '![', '**', '~~', '<', '&', '> ', '\\'])(
    'reads the longest capture made only of %j',
    (mark) => {
      const text = mark.repeat(Math.floor(10_000 / mark.length));
      expect(plainTextOf(text).length).toBeGreaterThan(0);
    },
  );
});

describe('captureLine', () => {
  it('shows a short capture whole, on one line', () => {
    expect(captureLine('- **Call** Ana\n- Buy stamps')).toBe('Call Ana Buy stamps');
  });

  it('clips a long one at a word, to at most 120 characters and an ellipsis', () => {
    const line = captureLine('Remember the garden gate, '.repeat(20));
    expect(line).toEndWith('…');
    expect(line.length).toBeLessThanOrEqual(121);
    expect(line).not.toMatch(/[\s,.;:]…$/);
  });

  it('clips a long word where it must, and never through an emoji', () => {
    expect(captureLine('a'.repeat(200))).toBe(`${'a'.repeat(120)}…`);
    const line = captureLine(`a${'\u{1f600}'.repeat(100)}`);
    expect(line.isWellFormed()).toBe(true);
  });
});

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
    ['words that are not there', 'Buy stamps', 'envelopes', false],
    ['spaces around the words', 'Buy stamps', '  stamps  ', true],
    ['nothing, which matches everything', 'Buy stamps', '   ', true],
  ])('finds %s', (_label, text, query, found) => {
    expect(matchesSearch(text, query)).toBe(found);
  });
});
