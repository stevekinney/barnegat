// Waits for something a component draws later than the rest of itself, such as an editor's surface.
import type { Attachment } from 'svelte/attachments';

/** Calls `use` once, with the first element matching `selector` that appears inside. */
export function whenShown(
  selector: string,
  use: (element: HTMLElement) => void,
): Attachment<HTMLElement> {
  return (root) => {
    const watcher = new MutationObserver(look);
    function look(): void {
      const found = root.querySelector<HTMLElement>(selector);
      if (found === null) return;
      watcher.disconnect();
      use(found);
    }
    watcher.observe(root, { childList: true, subtree: true, attributes: true });
    look();
    return () => watcher.disconnect();
  };
}
