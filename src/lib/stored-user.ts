// The signed-in user, read from the session cookie @supabase/ssr keeps in the
// browser. Synchronous and network-free on purpose: getSession() refreshes an
// expired token first and retries for up to ~30s, which must not hold up
// launch. Only for display and for keying the device cache; it proves nothing.
// RLS guards the data, and the loaders find out if the session is gone.
import { parseCookieHeader, stringFromBase64URL } from "@supabase/ssr";

export type CurrentUser = { id: string; name: string; email: string };

const BASE64_PREFIX = "base64-";

// supabase-js's default storage key
const storageKey = () =>
  `sb-${new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).hostname.split(".")[0]}-auth-token`;

export function parseStoredUser(cookieHeader: string): CurrentUser | null {
  try {
    const cookies = new Map(parseCookieHeader(cookieHeader).map((c) => [c.name, c.value]));
    const key = storageKey();
    let raw = cookies.get(key) ?? "";
    // Long sessions are split over "<key>.0", "<key>.1", …
    if (!raw) for (let i = 0; cookies.get(`${key}.${i}`); i++) raw += cookies.get(`${key}.${i}`);
    if (!raw) return null;
    const json = raw.startsWith(BASE64_PREFIX) ? stringFromBase64URL(raw.slice(BASE64_PREFIX.length)) : raw;
    const user = JSON.parse(json).user;
    if (!user?.id) return null;
    const email: string = user.email ?? "";
    return { id: user.id, email, name: user.user_metadata?.full_name ?? email.split("@")[0] };
  } catch {
    return null;
  }
}

// Same object until the cookie changes, as useSyncExternalStore requires.
let last: { cookie: string; user: CurrentUser | null } | undefined;

export function readStoredUser(): CurrentUser | null {
  const cookie = document.cookie;
  if (last?.cookie !== cookie) last = { cookie, user: parseStoredUser(cookie) };
  return last.user;
}
