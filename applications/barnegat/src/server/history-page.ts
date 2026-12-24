// What the Capture history page reads, through the operation catalog as every other client does. A
// failure here costs the list, never the page.
import { catalog, type OperationOutput } from '@barnegat/protocol';

import {
  historyListInput,
  readHistoryAddress,
  type HistoryAddress,
} from '../captures/addresses.ts';
import type { ServerOperations } from './operations.ts';

export async function readHistoryPage(
  operations: ServerOperations,
  url: URL,
): Promise<{
  address: HistoryAddress;
  /** The list, unless it couldn't be read. The page reads it itself then. */
  history: OperationOutput<'history.list'> | undefined;
}> {
  const address = readHistoryAddress(url);
  return {
    address,
    history: await operations.callIfPossible(catalog['history.list'], historyListInput(address)),
  };
}
