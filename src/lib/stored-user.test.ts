// The user is read from the cookie @supabase/ssr writes, without a refresh, so
// launch works with an expired token and Supabase unreachable.
import { createServerClient } from "@supabase/ssr";
import { beforeEach, expect, it, vi } from "vitest";
import { parseStoredUser } from "./stored-user";

const URL_ = "https://proj.supabase.co";
const jwt = `${btoa('{"alg":"HS256"}')}.${btoa('{"sub":"u1","exp":1}')}.sig`;

// Has the real library write the cookies, so a format change fails here.
async function cookiesFor(user: object) {
  const jar = new Map<string, string>();
  const supabase = createServerClient(URL_, "anon", {
    cookies: { getAll: () => [], setAll: (all) => all.forEach((c) => jar.set(c.name, c.value)) },
    global: {
      fetch: async () =>
        Response.json({ access_token: jwt, refresh_token: "r", token_type: "bearer", expires_in: -60, expires_at: 1, user }),
    },
  });
  await supabase.auth.signInWithPassword({ email: "a@b.c", password: "x" });
  await vi.waitFor(() => expect(jar.size).toBeGreaterThan(0));
  return [...jar].map(([k, v]) => `${k}=${v}`);
}

beforeEach(() => vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", URL_));

it("reads the user even when the token has expired", async () => {
  const cookies = await cookiesFor({ id: "u1", email: "jo@b.c", user_metadata: { full_name: "Jo Bø" } });
  expect(parseStoredUser(["other=1", ...cookies].join("; "))).toEqual({ id: "u1", email: "jo@b.c", name: "Jo Bø" });
});

it("reads a session split over several cookies", async () => {
  const cookies = await cookiesFor({ id: "u1", email: "jo@b.c", user_metadata: { pad: "x".repeat(6000) } });
  expect(cookies.length).toBeGreaterThan(1);
  expect(parseStoredUser(cookies.join("; "))).toEqual({ id: "u1", email: "jo@b.c", name: "jo" });
});

it("returns null when signed out or the cookie is unreadable", () => {
  expect(parseStoredUser("")).toBeNull();
  expect(parseStoredUser("sb-proj-auth-token=base64-%%%")).toBeNull();
  expect(parseStoredUser("sb-other-auth-token=base64-e30")).toBeNull();
});
