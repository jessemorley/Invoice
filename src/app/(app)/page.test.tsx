// The page for "/" is static and shared by everyone: the service worker caches
// it, and launch must not wait on auth. No identity, no view data.
import { expect, it, vi } from "vitest";

vi.mock("@/components/view-switch", () => ({ ViewSwitch: () => null }));

import AppPage from "./page";

it("renders ViewSwitch synchronously, with no user or view data", () => {
  expect(AppPage().props).toEqual({});
});
