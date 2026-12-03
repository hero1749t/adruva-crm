const PROFILE_CACHE_KEY = "adruva_crm_profile_cache_v1";
const ROLES_CACHE_KEY = "adruva_crm_custom_roles_v1";

type UserScopedCache<T> = {
  userId: string;
  value: T;
};

function readScopedCache<T>(key: string, userId?: string | null): T | undefined {
  if (!userId || typeof window === "undefined") return undefined;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as UserScopedCache<T>;
    if (parsed?.userId !== userId) return undefined;
    return parsed.value;
  } catch {
    return undefined;
  }
}

function writeScopedCache<T>(key: string, userId: string, value: T): void {
  if (typeof window === "undefined") return;
  try {
    const payload: UserScopedCache<T> = { userId, value };
    window.localStorage.setItem(key, JSON.stringify(payload));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function readCachedProfile<T extends { status?: string }>(userId?: string | null): T | undefined {
  const cached = readScopedCache<T>(PROFILE_CACHE_KEY, userId);
  if (!cached || cached.status === "inactive") return undefined;
  return cached;
}

export function writeCachedProfile<T>(userId: string, profile: T): void {
  writeScopedCache(PROFILE_CACHE_KEY, userId, profile);
}

export function readCachedCustomRoles<T>(userId?: string | null): T[] | undefined {
  const cached = readScopedCache<T[]>(ROLES_CACHE_KEY, userId);
  return Array.isArray(cached) && cached.length > 0 ? cached : undefined;
}

export function writeCachedCustomRoles<T>(userId: string, roles: T[]): void {
  writeScopedCache(ROLES_CACHE_KEY, userId, roles);
}

export function clearAuthCaches(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(PROFILE_CACHE_KEY);
    window.localStorage.removeItem(ROLES_CACHE_KEY);
  } catch {
    // Ignore storage errors
  }
}
