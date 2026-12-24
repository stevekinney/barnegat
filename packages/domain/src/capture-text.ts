/**
 * A capture's Markdown read as plain words, for a list's one line and for search.
 *
 * This only reads. What is stored is what was typed, and showing Markdown as formatted text is the
 * Markdown package's work. The result is text: a page that puts it in an element shows any markup
 * in it as the characters they are.
 *
 * @module capture-text
 */

/** How much of a capture a list shows on its one line. */
export const CAPTURE_LINE_MAXIMUM_LENGTH = 120;

/** What starts a line and is not one of its words: a quote, a heading, a list item, a task box. */
const LINE_MARK = /^(?:>\s?|#{1,6}(?:\s+|$)|(?:[-*+]|\d{1,9}[.)])\s+(?:\[[ xX]\]\s+)?)/;
/** A line that is all marks: a code fence or a rule. */
const MARKS_ONLY = /^(?:(?:```|~~~).*|([-*_])(?:\s*\1){2,})$/;

// Each mark must close within this many characters. It keeps reading quick for text that opens a
// great many marks and closes none.
const INLINE = new RegExp(
  [
    String.raw`\\(?<escaped>[!-/:-@[-\x60{-~])`,
    String.raw`(?<fence>\x60{1,3})(?<code>[^\x60]{1,1000})\k<fence>`,
    String.raw`!?\[(?<label>[^\[\]]{0,1000})\]\([^()\s]{0,2000}(?:\s+"[^"]{0,200}")?\)`,
    String.raw`<(?<address>(?:https?|mailto):[^<>\s]{1,2000})>`,
    String.raw`(?<strong>\*\*|__|~~)(?=\S)(?<bold>[^]{1,1000}?)(?<=\S)\k<strong>`,
    String.raw`\*(?=[^\s*])(?<starred>[^*]{1,1000})(?<=\S)\*`,
    String.raw`(?<![\p{L}\p{N}_])_(?=[^\s_])(?<underlined>[^]{1,1000}?)(?<=\S)_(?![\p{L}\p{N}_])`,
    String.raw`&(?:#x(?<hexadecimal>[0-9a-fA-F]{1,6})|#(?<decimal>\d{1,7})|(?<entity>amp|lt|gt|quot|nbsp));`,
  ].join('|'),
  'gu',
);

const ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  nbsp: ' ',
};

function characterAt(codePoint: number): string {
  const valid =
    codePoint > 0 && codePoint <= 0x10ffff && !(codePoint >= 0xd800 && codePoint <= 0xdfff);
  return valid ? String.fromCodePoint(codePoint) : '\ufffd';
}

/** A run of text with its inline marks gone. Marks can sit inside marks, so this calls itself. */
function withoutInlineMarks(text: string): string {
  return text.replace(INLINE, (whole: string, ...rest: unknown[]) => {
    const found = rest.at(-1);
    const read = (name: string): string | undefined => {
      const value: unknown =
        typeof found === 'object' && found !== null ? Reflect.get(found, name) : undefined;
      return typeof value === 'string' ? value : undefined;
    };
    const literal = read('escaped') ?? read('code') ?? read('address');
    if (literal !== undefined) return literal;
    const marked = read('label') ?? read('bold') ?? read('starred') ?? read('underlined');
    if (marked !== undefined) return withoutInlineMarks(marked);
    const hexadecimal = read('hexadecimal');
    if (hexadecimal !== undefined) return characterAt(Number.parseInt(hexadecimal, 16));
    const decimal = read('decimal');
    if (decimal !== undefined) return characterAt(Number(decimal));
    return ENTITIES[read('entity') ?? ''] ?? whole;
  });
}

function withoutLineMarks(line: string): string {
  let rest = line.trim();
  while (rest !== '') {
    if (MARKS_ONLY.test(rest)) return '';
    const mark = LINE_MARK.exec(rest)?.[0];
    if (mark === undefined || mark === '') return rest;
    rest = rest.slice(mark.length).trimStart();
  }
  return rest;
}

const onOneLine = (text: string): string => text.replace(/\s+/g, ' ').trim();

/** The words of `markdown` on one line, without the marks that format them. */
export function plainTextOf(markdown: string): string {
  const lines = markdown.split(/\r\n|[\r\n]/).map(withoutLineMarks);
  const plain = onOneLine(withoutInlineMarks(lines.join('\n')));
  // A capture that is nothing but marks still has to be recognizable.
  return plain === '' ? onOneLine(markdown) : plain;
}

/** A capture on one line, clipped at a word when it is longer than `maximum`. */
export function captureLine(markdown: string, maximum = CAPTURE_LINE_MAXIMUM_LENGTH): string {
  const plain = plainTextOf(markdown);
  if (plain.length <= maximum) return plain;
  const cut = plain.slice(0, maximum);
  const space = cut.lastIndexOf(' ');
  // A clip through the middle of an emoji would leave half of one.
  const kept = space > maximum * 0.6 ? cut.slice(0, space) : cut.replace(/[\ud800-\udbff]$/, '');
  return `${kept.replace(/[\s,.;:]+$/, '')}…`;
}

const normalized = (text: string): string => onOneLine(text.normalize('NFC').toLowerCase());

/**
 * Whether a capture holds `query`, ignoring case, anywhere in what was typed or in the words as
 * they are shown. An empty query matches everything.
 */
export function matchesSearch(markdown: string, query: string): boolean {
  const wanted = normalized(query);
  return (
    wanted === '' ||
    normalized(markdown).includes(wanted) ||
    normalized(plainTextOf(markdown)).includes(wanted)
  );
}
