// Runs the suite beside it again inside workerd, where the Worker draws the same Markdown.
import { runSuiteInWorkerd } from '@lostgradient/workerd-testing';

await runSuiteInWorkerd({
  suite: new URL('./capture-markdown.test.ts', import.meta.url).pathname,
});
