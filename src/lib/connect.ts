/**
 * Small helpers for the Pollinations sign-in flow around <polli-connect>.
 * The widget itself lives in @pollinations/ui; these strings only explain to
 * the player what happened when they come back without finishing sign-in.
 */

export const CONNECT_CANCELLED_NOTE = 'Sign-in was cancelled. Click Pollinations Connect to try again.';
export const CONNECT_RETURNED_NOTE = 'Sign-in was not finished. Click Pollinations Connect to try again.';
export const CONNECT_FAILED_NOTE = 'Sign-in did not complete. Click Pollinations Connect to try again.';
export const CONNECT_NEEDED_NOTE =
  'Connect your Pollinations account first (top right). It pays for the AI jury from your own balance.';

/**
 * Reads the OAuth return query string. The enter.pollinations.ai page sends the
 * player back with `?error=...` when they cancel or when authorization fails.
 * Call this before the widget cleans the URL.
 */
export function authReturnNote(search: string): string | null {
  const params = new URLSearchParams(search);
  const error = params.get('error');
  if (!error) return null;
  if (error === 'access_denied') return CONNECT_CANCELLED_NOTE;
  return CONNECT_FAILED_NOTE;
}
