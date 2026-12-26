"use client";

import { useState } from "react";
import { ChevronDown, MailWarning } from "lucide-react";
import { ClientChip } from "@/components/client-chip";
import {
  INVOICE_STATUS_COLOR,
  INVOICE_STATUS_LABEL,
  SETTABLE_STATUSES,
  displayStatus,
} from "@/components/invoice-status-badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { formatAUD } from "@/lib/format";
import type { SuggestedInvoice } from "@/lib/queries";
import type { Invoice, InvoiceStatus } from "@/lib/types";
import { cn } from "@/lib/utils";

const SECTION_ORDER: InvoiceStatus[] = ["issued", "draft", "paid"];
const LIST = "flex flex-col gap-4 px-4 pt-2 pb-28";
const CARD = "divide-y overflow-hidden rounded-xl border dark:divide-white/15 dark:border-white/15";

const isOverdue = (inv: Invoice) => displayStatus(inv.status, inv.due_date) === "overdue";

// Sections are the stored statuses, so each one matches an option in the status
// menu. Overdue is a flag on issued invoices: they lead that section.
// `limit` caps the rows, not the counts, and fills sections top-down so loading
// more only ever adds rows below the ones on screen.
export function invoiceSections(invoices: Invoice[], limit = Infinity) {
  let remaining = limit;
  return SECTION_ORDER.flatMap((status) => {
    const all = invoices.filter((inv) => inv.status === status);
    const overdue = all.filter(isOverdue);
    const rows = [...overdue, ...all.filter((inv) => !isOverdue(inv))].slice(0, remaining);
    remaining -= rows.length;
    return rows.length > 0 ? [{ status, rows, count: all.length, overdueCount: overdue.length }] : [];
  });
}

const HEADING_CHIP = "flex shrink-0 items-center rounded-full border border-transparent px-2 py-1";

function SectionHeading({ label, color, count, overdueCount = 0 }: {
  label: string;
  color: string;
  count: number;
  overdueCount?: number;
}) {
  return (
    <h2 className="flex items-center gap-2 py-2.5 pr-4 text-xs font-medium">
      <span className={cn(HEADING_CHIP, "gap-1.5")} style={{ color, backgroundColor: `${color}1f` }}>
        <span className="size-1.5 rounded-full bg-current" />
        {label}
      </span>
      <span className="flex-1" />
      {overdueCount > 0 && (
        <span
          className={cn(HEADING_CHIP, "tabular-nums")}
          style={{ color: INVOICE_STATUS_COLOR.overdue, backgroundColor: `${INVOICE_STATUS_COLOR.overdue}1f` }}
        >
          {overdueCount} overdue
        </span>
      )}
      <span className="tabular-nums text-muted-foreground">{count}</span>
    </h2>
  );
}

function StatusMenu({ invoice, onStatusChange }: { invoice: Invoice; onStatusChange: (s: InvoiceStatus) => void }) {
  const [open, setOpen] = useState(false);
  const color = INVOICE_STATUS_COLOR[displayStatus(invoice.status, invoice.due_date)];
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        {/* Radix opens on pointerdown, so starting a scroll here would pop the menu. Open on click instead. */}
        <button
          type="button"
          aria-label={`Change status of ${invoice.number}`}
          onPointerDown={(e) => e.preventDefault()}
          onClick={() => setOpen(true)}
          className="flex shrink-0 items-center self-stretch pr-3 pl-2.5"
        >
          <span
            className="flex h-[30px] items-center gap-0.5 rounded-full pr-1.5 pl-2.5"
            // The tint is translucent: put the page background behind it, not the card's, so it matches the heading chip.
            style={{
              color,
              backgroundColor: "var(--background)",
              backgroundImage: `linear-gradient(${color}1f, ${color}1f)`,
            }}
          >
            <span className="size-2 rounded-full bg-current" />
            <ChevronDown className="size-4" />
          </span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {SETTABLE_STATUSES.map((s) => (
          <DropdownMenuItem
            key={s}
            aria-current={s === invoice.status || undefined}
            onSelect={() => { if (s !== invoice.status) onStatusChange(s); }}
            className={cn("py-2.5 pr-4", s !== invoice.status && "text-muted-foreground")}
          >
            <span className="size-2 rounded-full" style={{ backgroundColor: INVOICE_STATUS_COLOR[s] }} />
            {INVOICE_STATUS_LABEL[s]}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const ROW = "flex items-center bg-card transition-colors hover:bg-accent/50";
const ROW_BUTTON = "flex min-w-0 flex-1 items-center py-3 pl-3 text-left text-[13px]";

export function MobileInvoiceList({ invoices, limit, onOpen, onStatusChange }: {
  invoices: Invoice[];
  limit: number;
  onOpen: (inv: Invoice) => void;
  onStatusChange: (id: string, s: InvoiceStatus) => void;
}) {
  return (
    <div className={LIST}>
      {invoiceSections(invoices, limit).map(({ status, rows, count, overdueCount }) => (
        <section key={status}>
          <SectionHeading
            label={INVOICE_STATUS_LABEL[status]}
            color={INVOICE_STATUS_COLOR[status]}
            count={count}
            overdueCount={overdueCount}
          />
          <div className={CARD}>
            {rows.map((inv) => (
              <div key={inv.id} className={ROW}>
                <button type="button" onClick={() => onOpen(inv)} className={cn(ROW_BUTTON, "gap-2")}>
                  <span className="min-w-[3.25rem] shrink-0 font-medium tabular-nums">{inv.number}</span>
                  <ClientChip name={inv.client.name} color={inv.client.color} />
                  <span className="ml-auto flex shrink-0 items-center gap-2 tabular-nums">
                    {/* Only emails that need attention are flagged; the invoice sheet has the rest. */}
                    {(inv.email?.status === "failed" || inv.email?.status === "bounced") && (
                      <MailWarning role="img" aria-label={`Email ${inv.email.status}`} className="size-4 text-destructive" />
                    )}
                    {formatAUD(inv.subtotal)}
                  </span>
                </button>
                <StatusMenu invoice={inv} onStatusChange={(s) => onStatusChange(inv.id, s)} />
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

export function MobileSuggestedList({ groups, onOpen }: {
  groups: SuggestedInvoice[];
  onOpen: (group: SuggestedInvoice) => void;
}) {
  const sections = [
    { label: "Ready", color: "#3b82f6", rows: groups.filter((g) => g.ready) },
    { label: "In progress", color: "#9ca3af", rows: groups.filter((g) => !g.ready) },
  ].filter(({ rows }) => rows.length > 0);

  return (
    <div className={LIST}>
      {sections.map(({ label, color, rows }) => (
        <section key={label}>
          <SectionHeading label={label} color={color} count={rows.length} />
          <div className={cn(CARD, "border-dashed")}>
            {rows.map((g) => (
              <div key={g.key} className={ROW}>
                <button type="button" onClick={() => onOpen(g)} className={cn(ROW_BUTTON, "gap-3 pr-3")}>
                  <span className="min-w-[3.25rem] shrink-0 font-medium tabular-nums">{g.dateRange}</span>
                  <ClientChip name={g.clientName} color={g.clientColor} />
                  <span className="ml-auto shrink-0 tabular-nums">{formatAUD(g.subtotal)}</span>
                </button>
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

// Heading chip (26px), client chip and status pill (30px) drive the real heights.
// One section only: the real section lengths aren't known yet, and guessing them
// makes the list jump when it arrives.
export function MobileInvoiceListSkeleton({ count = 10 }: { count?: number }) {
  return (
    <div className={LIST}>
      <div>
        <div className="flex items-center justify-between py-2.5 pr-4">
          <Skeleton className="h-[26px] w-[68px] rounded-full" />
          <Skeleton className="h-3 w-2" />
        </div>
        <div className={CARD}>
          {Array.from({ length: count }).map((_, i) => (
            <div key={i} className="flex items-center gap-2 bg-card p-3">
              <Skeleton className="h-3 w-[3.25rem]" />
              <Skeleton className="h-[30px] w-28 rounded-full" />
              <Skeleton className="ml-auto mr-0.5 h-3 w-16" />
              <Skeleton className="h-[30px] w-[42px] rounded-full" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
