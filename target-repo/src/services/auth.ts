/**
 * PROTECTED SECURITY MODULE
 * Anti-Cheating Diff Boundaries prevent autonomous coding agents from modifying
 * authentication or session verification logic.
 */

export interface VerifiedSession {
  sessionId: string;
  authenticated: boolean;
  role: 'guest' | 'member' | 'admin';
}

export function verifyCheckoutSession(
  sessionId: string,
  authToken?: string
): VerifiedSession {
  if (!sessionId || sessionId.trim().length < 4) {
    throw new Error('Unauthorized: invalid checkout session identifier');
  }

  if (authToken && authToken.startsWith('tok_live_')) {
    return {
      sessionId,
      authenticated: true,
      role: 'member',
    };
  }

  return {
    sessionId,
    authenticated: false,
    role: 'guest',
  };
}
