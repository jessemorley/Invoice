import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

const { updateInvoiceStatus, loadScheduledEmail } = vi.hoisted(() => ({
  updateInvoiceStatus: vi.fn(),
  loadScheduledEmail: vi.fn(() => new Promise(() => {})),
}));
vi.mock("./actions", () => ({ updateInvoiceStatus, loadScheduledEmail }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => true }));
vi.mock("@/components/view-header", () => ({ ViewHeader: () => null }));
vi.mock("@/components/invoice-sheet", () => ({ InvoiceSheet: () => null }));
vi.mock("@/components/entry-sheet", () => ({ EntrySheet: () => null }));

import type { Invoice, InvoiceStatus } from "@/lib/types";
import { InvoicesClient } from "./invoices-client";
import { invoiceSections } from "./mobile-invoice-list";

function invoice(number: string, status: InvoiceStatus, due_date: string | null = null): Invoice {
  return {
    id: number, number, status, due_date,
    client: { id: "c", name: "Acme", color: "#5aa2e0", billing_type: "day_rate" },
    issued_date: null, paid_date: null, subtotal: 100, super_amount: 0, total: 100,
    email: null, notes: null, project: null, entry_count: 0,
  };
}

const INVOICES = [
  invoice("P1", "paid", "2000-01-01"),
  invoice("I1", "issued", "2999-01-01"),
  invoice("D1", "draft"),
  invoice("O1", "issued", "2000-01-01"),
];

const rows = () =>
  // jsdom has no CSS, so the desktop table is in the tree too; its labels end ", <status>".
  screen.queryAllByRole("button", { name: /^Change status of \w+$/ }).map((b) => b.getAttribute("aria-label")!.split(" ").pop());
const filter = (name: string) => screen.getByRole("button", { name, pressed: false });

beforeEach(() => vi.clearAllMocks());

it("shows the tabs and status chips while loading, so the list doesn't jump when it arrives", () => {
  render(<InvoicesClient loading />);
  expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["Invoices", "Suggested"]);
  expect(screen.getAllByRole("button", { pressed: false }).length).toBeGreaterThan(0);
});

it("groups by stored status with overdue invoices first in Issued", () => {
  expect(invoiceSections(INVOICES).map((s) => [s.status, s.rows.map((r) => r.number), s.count, s.overdueCount])).toEqual([
    ["issued", ["O1", "I1"], 2, 1],
    ["draft", ["D1"], 1, 0],
    ["paid", ["P1"], 1, 0],
  ]);
});

it("limits rows from the top down but counts every invoice", () => {
  expect(invoiceSections(INVOICES, 1).map((s) => [s.status, s.rows.length, s.count])).toEqual([["issued", 1, 2]]);
  expect(invoiceSections(INVOICES, 3).map((s) => s.status)).toEqual(["issued", "draft"]);
});

it("includes overdue invoices under the Issued filter, and only them under Overdue", async () => {
  const user = userEvent.setup();
  render(<InvoicesClient invoices={INVOICES} />);
  await user.click(filter("Issued"));
  expect(rows()).toEqual(["O1", "I1"]);
  await user.click(screen.getByRole("button", { name: "Issued", pressed: true }));
  await user.click(filter("Overdue"));
  expect(rows()).toEqual(["O1"]);
});

it("changes the status from the row menu", async () => {
  const user = userEvent.setup();
  render(<InvoicesClient invoices={INVOICES} />);
  await user.click(screen.getByRole("button", { name: "Change status of O1" }));
  expect(screen.getByRole("menuitem", { name: "Issued" }).getAttribute("aria-current")).toBe("true");
  await user.click(screen.getByRole("menuitem", { name: "Paid" }));
  expect(updateInvoiceStatus).toHaveBeenCalledExactlyOnceWith("O1", "paid");
});

it("closes the row menu when its button is tapped again", async () => {
  const user = userEvent.setup();
  render(<InvoicesClient invoices={INVOICES} />);
  const button = screen.getByRole("button", { name: "Change status of O1" });
  await user.click(button);
  expect(screen.queryByRole("menu")).not.toBeNull();
  await user.click(button);
  expect(screen.queryByRole("menu")).toBeNull();
  await user.click(button);
  expect(screen.queryByRole("menu")).not.toBeNull();
});

it("changes the status from the desktop table without opening the invoice", async () => {
  const user = userEvent.setup();
  render(<InvoicesClient invoices={INVOICES} />);
  await user.click(screen.getByRole("button", { name: "Change status of O1, Overdue" }));
  await user.click(screen.getByRole("menuitem", { name: "Paid" }));
  expect(updateInvoiceStatus).toHaveBeenCalledExactlyOnceWith("O1", "paid");
  expect(loadScheduledEmail).not.toHaveBeenCalled();
});
