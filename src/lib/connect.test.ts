import { describe, expect, it } from 'vitest';
import { CONNECT_CANCELLED_NOTE, CONNECT_FAILED_NOTE, authReturnNote } from './connect';

describe('authReturnNote', () => {
  it('returns no note on a normal load or a successful return code', () => {
    expect(authReturnNote('')).toBeNull();
    expect(authReturnNote('?code=abc123&state=xyz')).toBeNull();
  });

  it('explains a cancelled sign-in (access_denied)', () => {
    expect(authReturnNote('?error=access_denied&state=xyz')).toBe(CONNECT_CANCELLED_NOTE);
  });

  it('explains any other OAuth error', () => {
    expect(authReturnNote('?error=server_error&state=xyz')).toBe(CONNECT_FAILED_NOTE);
    expect(authReturnNote('?error=invalid_request')).toBe(CONNECT_FAILED_NOTE);
  });
});
