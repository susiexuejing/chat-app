export type ProductSession = 'checking' | 'signed-in' | 'signed-out' | 'unavailable';
export function readProductSession(
  browser: Pick<Window, 'location' | 'fetch'>,
  signal: AbortSignal,
): Promise<Exclude<ProductSession, 'checking'>>;
