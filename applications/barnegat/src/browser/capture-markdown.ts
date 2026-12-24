// The rules for the Markdown a person writes in a capture or its note. What is stored is what was
// typed; this only shows it and splits it. The server and the browser both use it.
import { SPLIT_MAXIMUM_CAPTURES } from '@barnegat/protocol';
import { parse, type Content, type Root } from '@lostgradient/markdown/pipeline';
import { renderMarkdown } from '@lostgradient/markdown/rendering';

type MarkdownNode = Root | Content;

const childrenOf = (node: MarkdownNode): readonly Content[] =>
  'children' in node ? node.children : [];

function* nodesIn(node: MarkdownNode): Generator<MarkdownNode> {
  yield node;
  for (const child of childrenOf(node)) yield* nodesIn(child);
}

function documentOf(markdown: string): Root | undefined {
  const parsed = parse(markdown);
  return parsed.success ? parsed.ast : undefined;
}

/**
 * `markdown` with its HTML turned into text. The renderer drops HTML with the words inside it, and
 * a capture that reads `<div>Buy milk</div>` has to show what the person wrote.
 */
function withHtmlAsText(markdown: string): string {
  const root = documentOf(markdown);
  if (root === undefined) return markdown;
  let shown = '';
  let from = 0;
  for (const node of nodesIn(root)) {
    const start = node.position?.start.offset;
    const end = node.position?.end.offset;
    if (node.type !== 'html' || start === undefined || end === undefined) continue;
    shown += markdown.slice(from, start) + markdown.slice(start, end).replaceAll('<', '\\<');
    from = end;
  }
  return shown + markdown.slice(from);
}

/**
 * A capture's or a note's Markdown as HTML that is safe to put in a page. Nothing in it can run,
 * HTML in it is shown as the characters typed, and no image is fetched from another site, which
 * would tell that site when a person read their own capture.
 */
export function renderCaptureMarkdown(markdown: string): string {
  return renderMarkdown(withHtmlAsText(markdown), { suppressRemoteImages: true }).html;
}

/** The source from the start of `first` to the end of `last`, as it would read on its own. */
function sourceOf(markdown: string, first: Content | undefined, last = first): string {
  if (first?.position === undefined || last?.position === undefined) return '';
  const source = markdown.slice(first.position.start.offset, last.position.end.offset);
  // Inside a list item, every line after the first is indented to where the item's words start.
  const indent = first.position.start.column - 1;
  return indent === 0 ? source : source.replaceAll(new RegExp(`\\n {1,${indent}}`, 'g'), '\n');
}

/** One list item: its own words together, then each item of a list inside it. */
function itemLinesOf(markdown: string, item: readonly Content[]): string[] {
  const nested = item.findIndex(({ type }) => type === 'list');
  if (nested === -1) return [sourceOf(markdown, item[0], item.at(-1))];
  return [
    ...(nested === 0 ? [] : [sourceOf(markdown, item[0], item[nested - 1])]),
    ...listLinesOf(markdown, item[nested]),
    ...(nested === item.length - 1 ? [] : itemLinesOf(markdown, item.slice(nested + 1))),
  ];
}

const listLinesOf = (markdown: string, list: Content | undefined): string[] =>
  list?.type === 'list'
    ? list.children.flatMap((item) => itemLinesOf(markdown, item.children))
    : [];

/**
 * The captures a text would split into, in order, each exactly as written, or `undefined` when it
 * is one capture or more than one split can save. A line is a paragraph or a list item that isn't
 * empty; a heading, a quote, a table or a code block is a line of its own, so no words are lost.
 */
export function captureLinesOf(markdown: string): string[] | undefined {
  const blocks = documentOf(markdown)?.children ?? [];
  // A link's address or a footnote can stand apart from the line that uses it. Splitting would
  // part them, so that text stays one capture.
  if (blocks.some(({ type }) => type === 'definition' || type === 'footnoteDefinition')) {
    return undefined;
  }
  const lines = blocks
    .flatMap((block) => {
      if (block.type === 'list') return listLinesOf(markdown, block);
      return block.type === 'thematicBreak' ? [] : [sourceOf(markdown, block)];
    })
    .filter((line) => line.trim() !== '');
  return lines.length > 1 && lines.length <= SPLIT_MAXIMUM_CAPTURES ? lines : undefined;
}
