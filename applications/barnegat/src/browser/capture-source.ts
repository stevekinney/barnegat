// Where a capture made on this page is typed. The page is on a phone when it is narrower than the
// design's phone width and is worked with a finger, so a small window on a desktop doesn't count.
import type { ClientCaptureSource } from '@barnegat/domain';

const PHONE = '(width < 760px) and (pointer: coarse)';

export function captureSourceHere(
  matches: (query: string) => { readonly matches: boolean } = (query) => matchMedia(query),
): ClientCaptureSource {
  return matches(PHONE).matches ? 'phone' : 'typed';
}
