export type ProductSession = { status: 'checking' } | ProductSessionResult;
export type ProductSessionResult =
  | { status: 'signed-out' | 'unavailable' }
  | { status: 'signed-in'; displayName: string | null };
export function readProductSession(
  browser: Pick<Window, 'location' | 'fetch'>,
  signal: AbortSignal,
): Promise<ProductSessionResult>;
export function signOutProductSession(
  browser: Pick<Window, 'location' | 'fetch'>,
  signal: AbortSignal,
): Promise<boolean>;
