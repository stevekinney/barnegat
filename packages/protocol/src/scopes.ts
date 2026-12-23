/**
 * What a caller may be allowed to do. A connected client is granted scopes one at a time; the
 * person's own signed-in session holds all of them.
 *
 * @module scopes
 */

/** The scopes a connected client can be granted. */
export const CLIENT_SCOPES = [
  'lists:read',
  'lists:closed',
  'inbox:capture',
  'lists:organize',
  'research:start',
] as const;

export type ClientScope = (typeof CLIENT_SCOPES)[number];

/**
 * Held only by the person's own signed-in session. An operation that asks for it is not offered to
 * connected clients, whatever else they were granted.
 */
export const SESSION_SCOPE = 'account:session';

/** Every scope the catalog knows: unknown scope names on a credential are dropped. */
export const SCOPES = [...CLIENT_SCOPES, SESSION_SCOPE] as const;

export type Scope = (typeof SCOPES)[number];

export function isScope(value: string): value is Scope {
  return (SCOPES as readonly string[]).includes(value);
}

/** Who may call an operation. */
export type Permission =
  { readonly kind: 'scope'; readonly scope: ClientScope } | { readonly kind: 'session' };

/** The one scope a caller needs for `permission`. */
export function requiredScope(permission: Permission): Scope {
  return permission.kind === 'scope' ? permission.scope : SESSION_SCOPE;
}
