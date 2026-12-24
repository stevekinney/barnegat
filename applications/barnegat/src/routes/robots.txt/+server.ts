import { robots } from '@lostgradient/velveteen/server';

// Nothing is disallowed: a crawler that can't read a page never sees that it says `noindex`.
export const GET = robots();
