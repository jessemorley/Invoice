"use client";

import { useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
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
import type { Invoice, InvoiceStatus } from "@/lib/types";
import { cn } from "@/lib/utils";

// The status pill and its menu, on both layouts. The mobile row has no space for
// the label. `className` pads the button, to widen the tap area around the pill.
export function InvoiceStatusMenu({ invoice, onStatusChange, showLabel = false, className }: {
  invoice: Invoice;
  onStatusChange: (s: InvoiceStatus) => void;
  showLabel?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const status = displayStatus(invoice.status, invoice.due_date);
  const color = INVOICE_STATUS_COLOR[status];
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        {/* Radix opens on pointerdown, so starting a scroll here would pop the menu. Toggle on click instead.
            The open menu turns off pointer events on the page; the button keeps its own, so a second tap closes it.
            Clicks stop here: the desktop row opens the invoice. */}
        <button
          ref={triggerRef}
          type="button"
          style={{ pointerEvents: open ? "auto" : undefined }}
          aria-label={`Change status of ${invoice.number}${showLabel ? `, ${INVOICE_STATUS_LABEL[status]}` : ""}`}
          onPointerDown={(e) => e.preventDefault()}
          onClick={(e) => { e.stopPropagation(); setOpen((o) => !o); }}
          className={cn("flex shrink-0 cursor-pointer items-center", className)}
        >
          <span
            className={cn("flex h-[30px] items-center rounded-full pr-1.5 pl-2.5", showLabel ? "gap-1.5" : "gap-0.5")}
            // The tint is translucent: put the page background behind it, not the card's, so it matches the heading chip.
            style={{
              color,
              backgroundColor: "var(--background)",
              backgroundImage: `linear-gradient(${color}1f, ${color}1f)`,
            }}
          >
            <span className="size-2 rounded-full bg-current" />
            {showLabel && <span className="text-[13px] font-medium">{INVOICE_STATUS_LABEL[status]}</span>}
            <ChevronDown className="size-4" />
          </span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        onClick={(e) => e.stopPropagation()}
        // Leave taps on the button to its onClick: closing here too would make that click reopen the menu.
        onPointerDownOutside={(e) => { if (triggerRef.current?.contains(e.target as Node)) e.preventDefault(); }}
      >
        {SETTABLE_STATUSES.map((s) => (
          <DropdownMenuItem
            key={s}
            aria-current={s === invoice.status || undefined}
            onSelect={() => { if (s !== invoice.status) onStatusChange(s); }}
            className={cn("py-2.5 pr-4 md:py-1.5", s !== invoice.status && "text-muted-foreground")}
          >
            <span className="size-2 rounded-full" style={{ backgroundColor: INVOICE_STATUS_COLOR[s] }} />
            {INVOICE_STATUS_LABEL[s]}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
