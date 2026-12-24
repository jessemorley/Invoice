"use client";

import { createContext, useContext, useSyncExternalStore } from "react";
import { readStoredUser, type CurrentUser } from "@/lib/stored-user";

const CurrentUserContext = createContext<CurrentUser | null>(null);

const subscribe = () => () => {};

/** Reads the user on the device, so the page itself is static and the same for everyone. */
export function CurrentUserProvider({ children }: { children: React.ReactNode }) {
  const user = useSyncExternalStore(subscribe, readStoredUser, () => null);
  return <CurrentUserContext.Provider value={user}>{children}</CurrentUserContext.Provider>;
}

/** Null in the prerendered HTML and when signed out, so callers must handle absence. */
export function useCurrentUser(): CurrentUser | null {
  return useContext(CurrentUserContext);
}

export function userInitials(name: string): string {
  return name
    .split(" ")
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}
