import { describe, it, expect } from "vitest";
import { isValidElement, type ReactNode } from "react";
import { InvoiceDocument } from "./invoice-document";
import type { InvoiceDetail } from "@/lib/types";
import type { BusinessDetails } from "@/lib/queries";

// Collects the inline text of the element tree without rendering a PDF.
function text(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(text).join("");
  if (isValidElement<{ children?: ReactNode }>(node)) return text(node.props.children);
  return "";
}

const invoice = {
  id: "i1", number: "042", issued_date: "2026-12-01", due_date: "2026-12-31", status: "draft",
  subtotal: 100, super_amount: 0, total: 100, notes: null, project: null,
  client: {
    id: "c1", name: "Client", color: "#000", address: "", suburb: "", email: "c@example.com", abn: null,
    contact_name: null, entry_label: null, pays_super: true, super_rate: 0.12, show_super_on_invoice: false, rate_hourly: null,
  },
  entries: [], line_items: [],
} as InvoiceDetail;

const business = { bsb: "062-000", account_number: "1234", super_usi: "USI99" } as BusinessDetails;

describe("InvoiceDocument", () => {
  it("is an invoice with dates and payment details by default", () => {
    const out = text(InvoiceDocument({ invoice, business }));
    expect(out).toContain("Invoice No");
    expect(out).toContain("Dates");
    expect(out).toContain("Due");
    expect(out).toContain("BSB 062-000");
    expect(out).toContain("USI99");
  });

  it("as a quote, shows Quote and drops dates and payment details", () => {
    const out = text(InvoiceDocument({ invoice, business, quote: true }));
    expect(out).toContain("Quote No");
    expect(out).not.toContain("Invoice");
    expect(out).not.toContain("Dates");
    expect(out).not.toContain("Issued");
    expect(out).not.toContain("Due");
    expect(out).not.toContain("BSB");
    expect(out).not.toContain("USI99");
  });

  it("drops the Dates label on a draft with no dates", () => {
    const draft = { ...invoice, issued_date: null, due_date: null };
    expect(text(InvoiceDocument({ invoice: draft, business }))).not.toContain("Dates");
  });
});
