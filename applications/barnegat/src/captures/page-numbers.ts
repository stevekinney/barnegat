// Which numbered pages a long list links to from the one that is open.
import { PAGE_SIZE } from '@barnegat/protocol';

export interface PageNumbers {
  /** The first page, unless it is open or is the page before. */
  readonly first: number | undefined;
  /** Whether pages are left out between the first and the page before. */
  readonly gap: boolean;
  readonly previous: number | undefined;
  readonly current: number;
  readonly next: number | undefined;
}

/**
 * The numbers beside a page. A list can grow or shrink while it is read, so a page may start partway
 * through what was one page: counting back from here a page at a time always ends at page 1.
 */
export function pageNumbers({
  before,
  hasNext,
}: {
  before: number;
  hasNext: boolean;
}): PageNumbers {
  const current = Math.ceil(before / PAGE_SIZE) + 1;
  return {
    first: current > 2 ? 1 : undefined,
    gap: current > 3,
    previous: current > 1 ? current - 1 : undefined,
    current,
    next: hasNext ? current + 1 : undefined,
  };
}
