import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

vi.mock("@/app/(app)/entries/actions", () => ({ revalidateEntries: vi.fn(), loadEarlierEntries: vi.fn() }));
vi.mock("@/components/entry-sheet", () => ({ EntrySheet: () => null }));
vi.mock("@/components/view-header", () => ({ ViewHeader: () => null }));

import { EntriesView } from "./entries-view";

it("shows the grouping tabs while loading, so the list doesn't jump when it arrives", () => {
  render(<EntriesView clients={[]} workflowRates={[]} loading />);
  expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["Week", "Invoice", "All"]);
});
