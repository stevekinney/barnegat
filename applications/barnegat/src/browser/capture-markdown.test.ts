// Runs under Bun, and again inside workerd from capture-markdown.integration.test.ts, because the
// server draws captures too. The workerd runner has no `test.each`.
import { describe, expect, test } from 'bun:test';
import { CAPTURE_TEXT_MAXIMUM_LENGTH, SPLIT_MAXIMUM_CAPTURES } from '@barnegat/protocol';
import { roundTrip } from '@lostgradient/markdown/pipeline';

import { captureLinesOf, renderCaptureMarkdown } from './capture-markdown.ts';

/** Every element in `html`, with its attributes, as an HTML parser reads it. */
async function elementsIn(html: string) {
  const elements: Array<{ tag: string; attributes: Record<string, string> }> = [];
  await new HTMLRewriter()
    .on('*', {
      element: ({ tagName, attributes }) =>
        void elements.push({ tag: tagName, attributes: Object.fromEntries(attributes) }),
    })
    .transform(new Response(html))
    .text();
  return elements;
}

/** The words of `html` as a reader sees them. */
async function wordsIn(html: string): Promise<string> {
  let words = '';
  await new HTMLRewriter()
    .onDocument({ text: ({ text }) => void (words += text) })
    .transform(new Response(html))
    .text();
  return words
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&amp;', '&')
    .replaceAll(/\s+/g, ' ')
    .trim();
}

/** A table of cases as single tests, which is the form the workerd runner takes. */
function cases<Row extends readonly [label: string, ...unknown[]]>(
  rows: readonly Row[],
  title: (label: string) => string,
  check: (...row: Row) => void | Promise<void>,
): void {
  for (const row of rows) test(title(row[0]), () => check(...row));
}

describe('a capture and its note, shown', () => {
  test('a capture is formatted as its Markdown says', () => {
    const html = renderCaptureMarkdown(
      '# Garden\n\nCall **Ana** about _the gate_, see [the plan](https://example.com/plan).\n\n- [ ] hinges\n- [x] paint',
    );
    for (const part of [
      '<h1>Garden</h1>',
      '<strong>Ana</strong>',
      '<em>the gate</em>',
      '<a href="https://example.com/plan">the plan</a>',
      '<li class="task-list-item"><input type="checkbox" disabled> hinges</li>',
    ]) {
      expect(html).toContain(part);
    }
  });

  test('a note is formatted the same way', () => {
    expect(renderCaptureMarkdown('From **Sam**, `before` noon')).toBe(
      '<p>From <strong>Sam</strong>, <code>before</code> noon</p>',
    );
  });

  test('an empty note shows nothing', () => {
    expect(renderCaptureMarkdown('')).toBe('');
  });
});

describe('Markdown that comes from anywhere', () => {
  const SAFE_ELEMENTS = new Set(
    'a blockquote br code del em h1 h2 h3 h4 h5 h6 hr img input li ol p pre section strong sup table tbody td th thead tr ul'.split(
      ' ',
    ),
  );
  const SAFE_ATTRIBUTES = new Set(
    'align alt checked class data-footnote-backref data-footnotes disabled href id src start title type'.split(
      ' ',
    ),
  );
  const SAFE_ADDRESS = /^(?:https?:|mailto:|tel:|[#/?]|\.{1,2}\/|$)/;

  const hostile: ReadonlyArray<[label: string, markdown: string]> = [
    ['a script', '<script>alert(1)</script>'],
    ['a script among words', 'Call <script>alert(1)</script> Ana'],
    ['a script in odd case, never closed', '<ScRiPt src=//evil.example/x.js>'],
    ['an image that fails and runs', '<img src=x onerror=alert(1)>'],
    ['an event handler', '<p onclick="alert(1)">Click</p>'],
    ['a drawing that runs', '<svg/onload=alert(1)>'],
    ['a frame', '<iframe srcdoc="<script>alert(1)</script>"></iframe>'],
    ['a form', '<form action="https://evil.example"><button>Sign in</button></form>'],
    ['a style', '<style>body{display:none}</style>'],
    ['a redirect', '<meta http-equiv="refresh" content="0;url=https://evil.example">'],
    ['a comment that hides words', '<!-- hidden --> seen'],
    ['a comment never closed', '<!-- hidden'],
    ['a doctype and an instruction', '<!DOCTYPE x>\n\n<?php echo 1 ?>\n\n<![CDATA[x]]>'],
    ['HTML in a list', '- one\n- <img src=x onerror=alert(1)>'],
    ['HTML in a quote', '> <div onmouseover=alert(1)>\n> words\n> </div>'],
    ['HTML in a table', '| a |\n| - |\n| <img src=x onerror=alert(1)> |'],
    ['HTML after a backslash', '\\<script>alert(1)</script>'],
    ['HTML after two backslashes', '\\\\<script>alert(1)</script>'],
    ['HTML written as entities', '&lt;script&gt;alert(1)&lt;/script&gt;'],
    ['a link that runs', '[x](javascript:alert(1))'],
    ['a link that runs, in odd case', '[x](JaVaScRiPt:alert(1))'],
    ['a link that runs, with entities', '[x](java&#x73;cript&colon;alert(1))'],
    ['a link that runs, with a tab', '[x](<java\tscript:alert(1)>)'],
    ['a link that runs, by reference', '[x][r]\n\n[r]: javascript:alert(1)'],
    ['an address that runs', '<javascript:alert(1)>'],
    ['an old script', '[x](vbscript:msgbox(1))'],
    ['a page inside a link', '[x](data:text/html,<script>alert(1)</script>)'],
    ['a file', '[x](file:///etc/passwd)'],
    ['a quote mark that ends an address', '[x](https://a.example/"onmouseover="alert(1))'],
    ['a quote mark that ends a title', '[x](https://a.example "\\"onmouseover=\\"alert(1)")'],
    ['a quote mark that ends a description', '![x"onerror="alert(1)](/y.png)'],
    ['an image that runs', '![x](javascript:alert(1))'],
    ['an image that carries a page', '![x](data:image/svg+xml,<svg onload=alert(1)>)'],
    ['a code block that ends itself', '```"><script>alert(1)</script>\n</code><script>\n```'],
    ['a footnote that ends itself', 'x[^"><script>]\n\n[^"><script>]: <script>alert(1)</script>'],
  ];

  cases(
    hostile,
    (label) => `${label} cannot run`,
    async (_label, markdown) => {
      for (const { tag, attributes } of await elementsIn(renderCaptureMarkdown(markdown))) {
        expect(SAFE_ELEMENTS).toContain(tag);
        for (const [name, value] of Object.entries(attributes)) {
          expect(SAFE_ATTRIBUTES).toContain(name);
          if (name === 'href' || name === 'src') expect(value).toMatch(SAFE_ADDRESS);
          if (tag === 'input' && name === 'type') expect(value).toBe('checkbox');
        }
      }
    },
  );

  cases(
    [
      ['a block', '<div>Buy milk</div>', '<div>Buy milk</div>'],
      ['a script', '<script>alert(1)</script>', '<script>alert(1)</script>'],
      ['words between tags', 'a <b class="x">bold</b> idea', 'a <b class="x">bold</b> idea'],
      ['a comment', 'one <!-- two --> three', 'one <!-- two --> three'],
      ['a tag in a list', '- <mark>one</mark>\n- two', '<mark>one</mark> two'],
      ['several lines', '<ul>\n<li>one</li>\n</ul>', '<ul> <li>one</li> </ul>'],
    ],
    (label) => `${label} in HTML is shown as it was typed`,
    async (_label, markdown, words) => {
      expect(await wordsIn(renderCaptureMarkdown(markdown))).toBe(words);
    },
  );

  cases(
    [
      ['https', '![A cat](https://images.example/cat.png?reader=ana)'],
      ['http', '![A cat](http://images.example/cat.png)'],
      ['no scheme', '![A cat](//images.example/cat.png)'],
      ['a reference', '![A cat][cat]\n\n[cat]: https://images.example/cat.png'],
      ['HTML', '<img alt="A cat" src="https://images.example/cat.png">'],
    ],
    (label) => `an image from another site, by ${label}, is its description and is never fetched`,
    async (...row) => {
      const html = renderCaptureMarkdown(row[1]);
      expect((await elementsIn(html)).map(({ tag }) => tag)).not.toContain('img');
      expect(await wordsIn(html)).toContain('A cat');
    },
  );
});

describe('Markdown saved and read back', () => {
  cases(
    [
      ['words', 'Call Ana'],
      ['paragraphs', 'One\n\nTwo'],
      ['a line break', 'One  \nTwo\\\nThree'],
      ['headings', '# One\n\n### Three'],
      ['emphasis', '**bold** _italic_ ~~gone~~ **both _of_ them**'],
      ['lists in lists', '- one\n  - two\n    1. three\n- four'],
      ['a list from seven', '7. seven\n8. eight'],
      ['a task list', '- [ ] to do\n- [x] done'],
      ['links', '[plan](https://example.com "The plan") <https://example.com> www.example.com'],
      ['a quote', '> one\n>\n> two'],
      ['code', 'run `bun test` or\n\n```sh\nbun  test\n```'],
      ['a table', '| a | b |\n| :- | -: |\n| 1 | 2 |'],
      ['marks meant as characters', '1 \\* 2 \\# 3 \\_x\\_ snake_case'],
      ['HTML', 'a <b>bold</b> idea'],
      ['other scripts', 'écrire à Zoë 漢字 \u{1f600}'],
    ],
    (label) => `${label} mean the same`,
    (_label, markdown) => {
      expect(roundTrip(markdown).passes).toBe(true);
    },
  );
});

const listOf = (count: number): string => '- a line\n'.repeat(count);

describe('a text split into its lines', () => {
  cases<readonly [string, string, string[] | undefined]>(
    [
      [
        'paragraphs',
        'Buy milk\n\nCall Ana\n\n\nPost the letter',
        ['Buy milk', 'Call Ana', 'Post the letter'],
      ],
      ['a bulleted list', '- Buy milk\n- Call Ana', ['Buy milk', 'Call Ana']],
      ['a numbered list', '1. Buy milk\n2) Call Ana', ['Buy milk', 'Call Ana']],
      [
        'a task list, without its boxes',
        '- [ ] Buy milk\n- [x] Call Ana',
        ['Buy milk', 'Call Ana'],
      ],
      [
        'a paragraph before a list',
        'Today:\n\n* Buy milk\n* Call Ana',
        ['Today:', 'Buy milk', 'Call Ana'],
      ],
      [
        'a list in a list',
        '- Shop\n  - milk\n  - eggs\n- Call Ana',
        ['Shop', 'milk', 'eggs', 'Call Ana'],
      ],
      ['words after a list in an item', '- a\n  - b\n\n  c\n- d', ['a', 'b', 'c', 'd']],
      ['items that are empty', '- Buy milk\n-\n- Call Ana\n-', ['Buy milk', 'Call Ana']],
      [
        'formatting, kept',
        '**Buy** milk\n\n[Ana](https://example.com)',
        ['**Buy** milk', '[Ana](https://example.com)'],
      ],
      ['an item of two paragraphs, which is one', '- one\n\n  more\n- two', ['one\n\nmore', 'two']],
      [
        'code, whole and as it was indented',
        '- ```\n  a\n    b\n  ```\n- two',
        ['```\na\n  b\n```', 'two'],
      ],
      ['code of its own', '```\n a\n\n b\n```\n\nafter', ['```\n a\n\n b\n```', 'after']],
      [
        'a quote, a heading and HTML, each whole',
        '> a\n> b\n\n# c\n\n<p>d</p>',
        ['> a\n> b', '# c', '<p>d</p>'],
      ],
      ['a rule between them, which says nothing', 'one\n\n---\n\ntwo', ['one', 'two']],
      ['one line', 'Buy milk', undefined],
      ['one item', '- Buy milk', undefined],
      ['one paragraph wrapped by its writer', 'Buy milk\nand eggs', undefined],
      ['nothing', ' \n\n ', undefined],
      [
        'a link whose address stands apart',
        'See [plan]\n\nCall Ana\n\n[plan]: https://example.com',
        undefined,
      ],
      ['a footnote', 'One[^1]\n\nTwo\n\n[^1]: More', undefined],
    ],
    (label) => label,
    (_label, markdown, lines) => {
      expect(captureLinesOf(markdown)).toEqual(lines);
    },
  );

  test('is offered for as many lines as one split saves, and no more', () => {
    expect(captureLinesOf(listOf(SPLIT_MAXIMUM_CAPTURES))).toHaveLength(SPLIT_MAXIMUM_CAPTURES);
    expect(captureLinesOf(listOf(SPLIT_MAXIMUM_CAPTURES + 1))).toBeUndefined();
  });

  test('never makes a line that is longer than a capture may be', () => {
    const half = 'a'.repeat(CAPTURE_TEXT_MAXIMUM_LENGTH / 2 - 1);
    const lines = captureLinesOf(`${half}\n\n${half}`);
    expect(lines).toEqual([half, half]);
  });
});
