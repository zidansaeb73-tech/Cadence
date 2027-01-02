export const TOKEN_STORAGE_KEY = 'cadence-gws-token-v3';
export const USER_HINT_STORAGE_KEY = 'cadence-user-hint-v1';

export interface StoredToken {
  accessToken: string;
  expiresAt: number;
}

export interface CachedUserHint {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  displayName: string | null;
}

export function isValidStoredToken(
  parsed: Partial<StoredToken> | null
): parsed is StoredToken {
  return Boolean(
    parsed &&
      typeof parsed.accessToken === 'string' &&
      parsed.accessToken.length > 0 &&
      typeof parsed.expiresAt === 'number' &&
      parsed.expiresAt > Date.now()
  );
}

export function readStoredTokenEntrySync(): StoredToken | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(TOKEN_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredToken>;
    if (isValidStoredToken(parsed)) {
      return parsed;
    }
    window.localStorage.removeItem(TOKEN_STORAGE_KEY);
    return null;
  } catch {
    return null;
  }
}

export function readStoredAccessTokenSync(): string | null {
  return readStoredTokenEntrySync()?.accessToken ?? null;
}

export function isStoredTokenExpiringSoon(
  parsed: Partial<StoredToken> | null,
  bufferMs = 8 * 60 * 1000,
  now = Date.now()
): boolean {
  if (!parsed || typeof parsed.accessToken !== 'string' || typeof parsed.expiresAt !== 'number') {
    return true;
  }
  return parsed.expiresAt - now <= bufferMs;
}

export function readCachedUserHint(): CachedUserHint | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(USER_HINT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedUserHint>;
    if (typeof parsed?.uid === 'string' && parsed.uid.length > 0) {
      return {
        uid: parsed.uid,
        email: typeof parsed.email === 'string' ? parsed.email : null,
        emailVerified: Boolean(parsed.emailVerified),
        displayName: typeof parsed.displayName === 'string' ? parsed.displayName : null,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function writeCachedUserHint(hint: CachedUserHint | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (!hint) {
      window.localStorage.removeItem(USER_HINT_STORAGE_KEY);
    } else {
      window.localStorage.setItem(USER_HINT_STORAGE_KEY, JSON.stringify(hint));
    }
  } catch {
    // ignore storage errors
  }
}
