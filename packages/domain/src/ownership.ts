/**
 * The ownership check: a person reaches their own records and nobody else's.
 *
 * Records live in one object per person, so a record has no owner column to compare. What can be
 * compared is the person a request was verified as against the person an object belongs to. A
 * mismatch is reported as "not found", never as "forbidden": saying a record exists but is someone
 * else's would confirm the id.
 *
 * @module ownership
 */

export type OwnershipResult = 'owned' | 'not-found';

/**
 * Whether the verified `callerPersonId` owns what `ownerPersonId` owns. An empty id on either side
 * owns nothing, so a missing session can never match an unclaimed object.
 */
export function checkOwnership(ownerPersonId: string, callerPersonId: string): OwnershipResult {
  if (ownerPersonId.length === 0 || callerPersonId.length === 0) return 'not-found';
  return ownerPersonId === callerPersonId ? 'owned' : 'not-found';
}
