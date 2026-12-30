import { act, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

vi.mock("@/app/(app)/entries/actions", () => ({ revalidateEntries: vi.fn(), loadEarlierEntries: vi.fn() }));
vi.mock("@/components/entry-sheet", () => ({ EntrySheet: () => null }));
vi.mock("@/components/view-header", () => ({ ViewHeader: () => null }));

import type { Entry } from "@/lib/types";
import { EntriesView } from "./entries-view";

it("shows the grouping tabs while loading, so the list doesn't jump when it arrives", () => {
  render(<EntriesView clients={[]} workflowRates={[]} loading />);
  expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["Week", "Invoice", "All"]);
});

const entry = {
  id: "e1", date: "2026-01-05", iso_week: "2026-W02", description: "Shoot", client: { id: "c1", name: "Acme" },
} as unknown as Entry;
const view = (loading: boolean) => (
  <EntriesView entries={loading ? undefined : [entry]} clients={[]} workflowRates={[]} loading={loading} />
);
const ready = () => act(() => { window.dispatchEvent(new Event("app:ready")); });

afterEach(() => { Reflect.deleteProperty(Element.prototype, "animate"); });

it("raises the cards once as the splash clears, not on later refreshes", () => {
  const animate = vi.fn();
  Element.prototype.animate = animate;
  const { rerender } = render(view(false));
  expect(animate).not.toHaveBeenCalled();
  ready();
  expect(animate).toHaveBeenCalledTimes(1);
  rerender(view(false));
  expect(animate).toHaveBeenCalledTimes(1);
});

it("raises the cards when they replace the skeleton", () => {
  const animate = vi.fn();
  Element.prototype.animate = animate;
  const { rerender } = render(view(true));
  ready();
  expect(animate).not.toHaveBeenCalled();
  rerender(view(false));
  expect(animate).toHaveBeenCalledTimes(1);
});
