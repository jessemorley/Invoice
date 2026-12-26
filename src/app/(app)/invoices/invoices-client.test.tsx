import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

vi.mock("./actions", () => ({}));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => true }));
vi.mock("@/components/view-header", () => ({ ViewHeader: () => null }));
vi.mock("@/components/invoice-sheet", () => ({ InvoiceSheet: () => null }));
vi.mock("@/components/entry-sheet", () => ({ EntrySheet: () => null }));

import { InvoicesClient } from "./invoices-client";

it("shows the tabs and status chips while loading, so the list doesn't jump when it arrives", () => {
  render(<InvoicesClient loading />);
  expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["Invoices", "Suggested"]);
  expect(screen.getAllByRole("button", { pressed: false }).length).toBeGreaterThan(0);
});
