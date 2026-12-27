import {
  signInWithPopup,
  GoogleAuthProvider,
  onAuthStateChanged,
  type User,
} from 'firebase/auth';
import { auth } from './firebase';

export const SCOPES = [
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/calendar.readonly',
  'https://www.googleapis.com/auth/tasks',
];

const TOKEN_STORAGE_KEY = 'cadence-gws-token-v3';
const TOKEN_TTL_MS = 55 * 60 * 1000; // Google OAuth access tokens typically live ~60 min

interface StoredToken {
  accessToken: string;
  expiresAt: number;
}

function loadStoredToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(TOKEN_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredToken>;
    if (
      typeof parsed.accessToken === 'string' &&
      parsed.accessToken.length > 0 &&
      typeof parsed.expiresAt === 'number' &&
      parsed.expiresAt > Date.now()
    ) {
      return parsed.accessToken;
    }
    window.localStorage.removeItem(TOKEN_STORAGE_KEY);
    return null;
  } catch {
    return null;
  }
}

function saveStoredToken(token: string): void {
  if (typeof window === 'undefined') return;
  try {
    const payload: StoredToken = {
      accessToken: token,
      expiresAt: Date.now() + TOKEN_TTL_MS,
    };
    window.localStorage.setItem(TOKEN_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // ignore storage errors
  }
}

function clearStoredToken(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

let isSigningIn = false;
let cachedAccessToken: string | null = loadStoredToken();

function buildProvider(loginHint?: string | null): GoogleAuthProvider {
  const p = new GoogleAuthProvider();
  for (const scope of SCOPES) {
    p.addScope(scope);
  }
  const params: Record<string, string> = { prompt: 'consent' };
  if (loginHint) {
    params.login_hint = loginHint;
  }
  p.setCustomParameters(params);
  return p;
}

export const initAuth = (
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void,
  onFirebaseUser?: (user: User | null) => void
) => {
  return onAuthStateChanged(auth, async (user: User | null) => {
    if (onFirebaseUser) onFirebaseUser(user);
    if (user) {
      const validToken = cachedAccessToken ?? loadStoredToken();
      if (validToken) {
        cachedAccessToken = validToken;
        if (onAuthSuccess) onAuthSuccess(user, validToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        if (onAuthFailure) onAuthFailure();
      }
    } else {
      cachedAccessToken = null;
      clearStoredToken();
      if (onAuthFailure) onAuthFailure();
    }
  });
};

export const googleSignIn = async (
  loginHint?: string | null
): Promise<{
  user: User;
  accessToken: string;
} | null> => {
  try {
    isSigningIn = true;
    const provider = buildProvider(loginHint ?? auth.currentUser?.email);
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Failed to obtain Google Workspace access token.');
    }
    cachedAccessToken = credential.accessToken;
    saveStoredToken(cachedAccessToken);
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
};

export const getAccessToken = async (): Promise<string | null> => {
  if (cachedAccessToken) {
    const stillValid = loadStoredToken();
    if (stillValid) return stillValid;
    cachedAccessToken = null;
  }
  return null;
};

export const clearCachedAccessToken = (): void => {
  cachedAccessToken = null;
  clearStoredToken();
};

export const logout = async (): Promise<void> => {
  await auth.signOut();
  cachedAccessToken = null;
  clearStoredToken();
};
