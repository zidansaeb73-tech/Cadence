import {
  signInWithPopup,
  GoogleAuthProvider,
  onAuthStateChanged,
  type User,
} from 'firebase/auth';
import { auth } from './firebase';

import {
  isStoredTokenExpiringSoon,
  isValidStoredToken,
  readStoredAccessTokenSync,
  readStoredTokenEntrySync,
  TOKEN_STORAGE_KEY,
  writeCachedUserHint,
  type StoredToken,
} from './localAuthCache';

export const SCOPES = [
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/calendar.readonly',
  'https://www.googleapis.com/auth/tasks',
];

const TOKEN_TTL_MS = 58 * 60 * 1000; // Google OAuth access tokens expire after ~60 min
const IDB_NAME = 'cadence-auth-store';
const IDB_STORE = 'tokens';
const IDB_KEY = 'workspace-access-token';

function openTokenDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function loadIdbToken(): Promise<StoredToken | null> {
  const db = await openTokenDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(IDB_KEY);
      req.onsuccess = () => {
        const val = req.result as Partial<StoredToken> | undefined;
        resolve(isValidStoredToken(val ?? null) ? (val as StoredToken) : null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    } finally {
      db.close();
    }
  });
}

async function saveIdbToken(payload: StoredToken): Promise<void> {
  const db = await openTokenDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(payload, IDB_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    } finally {
      db.close();
    }
  });
}

async function clearIdbToken(): Promise<void> {
  const db = await openTokenDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(IDB_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    } finally {
      db.close();
    }
  });
}

function loadStoredToken(): string | null {
  return readStoredAccessTokenSync();
}

function saveStoredToken(token: string, ttlMs = TOKEN_TTL_MS): void {
  const payload: StoredToken = {
    accessToken: token,
    expiresAt: Date.now() + ttlMs,
  };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(TOKEN_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // ignore storage errors
    }
  }
  void saveIdbToken(payload);
}

function clearStoredToken(): void {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(TOKEN_STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
  }
  void clearIdbToken();
}

let isSigningIn = false;
let cachedAccessToken: string | null = loadStoredToken();
let inFlightInteractiveSignIn: Promise<{
  user: User;
  accessToken: string;
} | null> | null = null;

function buildProvider(loginHint?: string | null): GoogleAuthProvider {
  const p = new GoogleAuthProvider();
  for (const scope of SCOPES) {
    p.addScope(scope);
  }
  // Never force `prompt: 'consent'` on reconnects — let Google silently honor prior approval
  if (loginHint) {
    p.setCustomParameters({ login_hint: loginHint });
  }
  return p;
}

export const initAuth = (
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void,
  onFirebaseUser?: (user: User | null) => void
) => {
  return onAuthStateChanged(auth, async (user: User | null) => {
    if (user) {
      writeCachedUserHint({
        uid: user.uid,
        email: user.email,
        emailVerified: user.emailVerified,
        displayName: user.displayName,
      });
    } else {
      writeCachedUserHint(null);
    }
    if (onFirebaseUser) onFirebaseUser(user);
    if (user) {
      let validToken = cachedAccessToken ?? loadStoredToken();
      if (!validToken) {
        const idbToken = await loadIdbToken();
        if (idbToken) {
          validToken = idbToken.accessToken;
          if (typeof window !== 'undefined') {
            try {
              window.localStorage.setItem(TOKEN_STORAGE_KEY, JSON.stringify(idbToken));
            } catch {
              // ignore storage errors
            }
          }
        }
      }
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
  if (inFlightInteractiveSignIn) {
    return inFlightInteractiveSignIn;
  }
  const run = (async () => {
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
      inFlightInteractiveSignIn = null;
    }
  })();
  inFlightInteractiveSignIn = run;
  return run;
};

export const getAccessToken = async (): Promise<string | null> => {
  if (cachedAccessToken) {
    const stillValid = loadStoredToken();
    if (stillValid) return stillValid;
    const idbToken = await loadIdbToken();
    if (idbToken) {
      cachedAccessToken = idbToken.accessToken;
      if (typeof window !== 'undefined') {
        try {
          window.localStorage.setItem(TOKEN_STORAGE_KEY, JSON.stringify(idbToken));
        } catch {
          // ignore storage errors
        }
      }
      return idbToken.accessToken;
    }
    cachedAccessToken = null;
  }
  const idbToken = await loadIdbToken();
  if (idbToken) {
    cachedAccessToken = idbToken.accessToken;
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(TOKEN_STORAGE_KEY, JSON.stringify(idbToken));
      } catch {
        // ignore storage errors
      }
    }
    return idbToken.accessToken;
  }
  return null;
};

export const isAccessTokenExpiringSoon = (): boolean => {
  const entry = readStoredTokenEntrySync();
  return isStoredTokenExpiringSoon(entry);
};

/**
 * Checks in-memory, localStorage, and IndexedDB for a valid (possibly refreshed
 * in another tab) Workspace access token. Never opens a popup window.
 */
export const getOrRecheckAccessToken = async (
  excludeToken?: string | null
): Promise<string | null> => {
  const syncToken = loadStoredToken();
  if (syncToken && syncToken !== excludeToken) {
    cachedAccessToken = syncToken;
    return syncToken;
  }
  const idbToken = await loadIdbToken();
  if (idbToken && idbToken.accessToken !== excludeToken) {
    cachedAccessToken = idbToken.accessToken;
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(TOKEN_STORAGE_KEY, JSON.stringify(idbToken));
      } catch {
        // ignore storage errors
      }
    }
    return idbToken.accessToken;
  }
  return null;
};

/**
 * Returns an existing valid Workspace access token, or—when called from a user
 * action while Firebase is already signed in—reconnects cleanly without consent spam.
 */
export const ensureInteractiveAccessToken = async (
  loginHint?: string | null
): Promise<string | null> => {
  const existing = await getAccessToken();
  if (existing) return existing;
  if (!auth.currentUser) return null;
  const res = await googleSignIn(loginHint ?? auth.currentUser.email);
  return res?.accessToken ?? null;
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
