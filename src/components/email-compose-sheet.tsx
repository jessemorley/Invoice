"use client";

import { useState, useTransition, useRef, useCallback } from "react";
import type { InvoiceDetail } from "@/lib/types";
import { toLocalDateStr } from "@/lib/format";
import { scheduleInvoiceEmail, scheduleFreeEmail, cancelScheduledEmail, updateScheduledEmail } from "@/app/(app)/invoices/actions";
import type { EmailFormData } from "@/app/(app)/invoices/actions";
import { invalidate } from "@/lib/invalidate";
import { toast } from "sonner";
import { DEFAULT_INVOICE_TEMPLATE, DEFAULT_QUOTE_TEMPLATE, invoiceTemplateVars, renderEmailTemplate } from "@/lib/email-templates";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import {
  AdaptiveSheet,
  AdaptiveSheetContent,
  AdaptiveSheetTitle,
} from "@/components/ui/adaptive-sheet";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { ButtonGroup, ButtonGroupSeparator } from "@/components/ui/button-group";
import { Clock, X } from "lucide-react";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

function formatPresetTime(d: Date): string {
  return d.toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short" }) +
    ", " +
    d.toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit", hour12: true });
}

function getNextMonday(from: Date): Date {
  const d = new Date(from);
  const day = d.getDay();
  const daysUntilMonday = day === 0 ? 1 : 8 - day;
  d.setDate(d.getDate() + daysUntilMonday);
  d.setHours(8, 0, 0, 0);
  return d;
}

function getPresets(): { label: string; date: Date | null }[] {
  const now = new Date();

  const thisAfternoon = new Date(now);
  thisAfternoon.setHours(17, 0, 0, 0);

  const tomorrowMorning = new Date(now);
  tomorrowMorning.setDate(now.getDate() + 1);
  tomorrowMorning.setHours(8, 0, 0, 0);

  const mondayMorning = getNextMonday(now);

  return [
    { label: "Now", date: null },
    { label: `This afternoon — ${formatPresetTime(thisAfternoon)}`, date: thisAfternoon },
    { label: `Tomorrow morning — ${formatPresetTime(tomorrowMorning)}`, date: tomorrowMorning },
    { label: `Monday morning — ${formatPresetTime(mondayMorning)}`, date: mondayMorning },
  ];
}

function defaultBody(invoice: InvoiceDetail, businessName: string, userName: string, template?: string | null, quote = false): string {
  const tpl = quote ? DEFAULT_QUOTE_TEMPLATE : (template ?? DEFAULT_INVOICE_TEMPLATE);
  return renderEmailTemplate(tpl, invoiceTemplateVars(invoice, businessName, userName));
}

const docLabel = (quote: boolean) => (quote ? "Quote" : "Invoice");

interface EmailChipInputProps {
  chips: string[];
  input: string;
  onChipsChange: (chips: string[]) => void;
  onInputChange: (val: string) => void;
  onConfirmInput: () => void;
}

function EmailChipInput({ chips, input, onChipsChange, onInputChange, onConfirmInput }: EmailChipInputProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  function removeChip(i: number) {
    onChipsChange(chips.filter((_, idx) => idx !== i));
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "," || e.key === "Enter") {
      e.preventDefault();
      onConfirmInput();
    } else if (e.key === "Backspace" && input === "" && chips.length > 0) {
      onChipsChange(chips.slice(0, -1));
    }
  }

  return (
    <div
      className="flex flex-wrap gap-1.5 min-h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm cursor-text focus-within:ring-1 focus-within:ring-ring"
      onClick={() => inputRef.current?.focus()}
    >
      {chips.map((chip, i) => (
        <span
          key={i}
          className={cn(
            "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium",
            isValidEmail(chip)
              ? "bg-secondary text-secondary-foreground"
              : "bg-destructive/10 text-destructive border border-destructive/40"
          )}
        >
          {chip}
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); removeChip(i); }}
            className="opacity-60 hover:opacity-100"
          >
            <X className="size-3" />
          </button>
        </span>
      ))}
      <input
        ref={inputRef}
        type="text"
        value={input}
        onChange={(e) => onInputChange(e.target.value)}
        onKeyDown={handleKeyDown}
        onBlur={onConfirmInput}
        placeholder={chips.length === 0 ? "recipient@example.com" : ""}
        className="flex-1 min-w-32 bg-transparent outline-none placeholder:text-muted-foreground"
      />
    </div>
  );
}

function toastDescription(date: Date | null): string {
  if (!date) return "Sending now";
  const now = new Date();
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  const isToday = date.toDateString() === now.toDateString();
  const isTomorrow = date.toDateString() === tomorrow.toDateString();
  const time = date.toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit", hour12: true }).toLowerCase();
  if (isToday) return `Today at ${time}`;
  if (isTomorrow) return `Tomorrow at ${time}`;
  const dayName = date.toLocaleDateString("en-AU", { weekday: "long" });
  return `${dayName} at ${time}`;
}

interface ComposeContentProps {
  invoice: InvoiceDetail | null;
  businessName: string;
  userName?: string;
  bodyTemplate?: string | null;
  onClose: () => void;
  onSent: () => void;
  initialTo?: string[];
  initialCc?: string[];
  initialBcc?: string[];
  initialSubject?: string;
  initialBody?: string;
  initialScheduledFor?: Date | null;
  editingId?: string;
  errorReason?: string | null;
  onClearBounce?: () => Promise<void>;
  onCancelSend?: () => Promise<void>;
}

function ComposeContent({ invoice, businessName, userName = "", bodyTemplate, onClose, onSent, initialTo, initialCc, initialBcc, initialSubject, initialBody, initialScheduledFor, editingId, errorReason, onClearBounce, onCancelSend }: ComposeContentProps) {
  const [chips, setChips] = useState<string[]>(() =>
    initialTo ?? (invoice?.client.email ? [invoice.client.email] : [])
  );
  const [chipInput, setChipInput] = useState("");
  const [clearingBounce, setClearingBounce] = useState(false);
  const [cancellingSend, setCancellingSend] = useState(false);
  const [ccChips, setCcChips] = useState<string[]>(() => initialCc ?? []);
  const [ccInput, setCcInput] = useState("");
  const [bccChips, setBccChips] = useState<string[]>(() => initialBcc ?? []);
  const [bccInput, setBccInput] = useState("");
  // Revealed by the CC / BCC toggles, or already open when seeded with values.
  const [showCc, setShowCc] = useState(() => (initialCc?.length ?? 0) > 0);
  const [showBcc, setShowBcc] = useState(() => (initialBcc?.length ?? 0) > 0);
  const [subject, setSubject] = useState(initialSubject ?? (invoice ? `Invoice ${invoice.number}` : ""));
  const [body, setBody] = useState(() => initialBody ?? (invoice ? defaultBody(invoice, businessName, userName, bodyTemplate) : ""));
  const [scheduledFor, setScheduledFor] = useState<Date | null>(initialScheduledFor ?? null);
  const [asQuote, setAsQuote] = useState(false);
  // Only a fresh send of a draft can go out as a quote; edits keep the row's own choice.
  const canQuote = !!invoice && !editingId && invoice.status === "draft";

  // Swap subject and message to match, but only where they're still the untouched default.
  function toggleQuote(next: boolean) {
    if (!invoice) return;
    if (subject === `${docLabel(asQuote)} ${invoice.number}`) setSubject(`${docLabel(next)} ${invoice.number}`);
    if (body === defaultBody(invoice, businessName, userName, bodyTemplate, asQuote)) {
      setBody(defaultBody(invoice, businessName, userName, bodyTemplate, next));
    }
    setAsQuote(next);
  }
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const confirmChipInput = useCallback(() => {
    const val = chipInput.trim().replace(/,$/, "").trim();
    if (val) {
      setChips((prev) => [...prev, val]);
      setChipInput("");
    }
  }, [chipInput]);

  const confirmCcInput = useCallback(() => {
    const val = ccInput.trim().replace(/,$/, "").trim();
    if (val) {
      setCcChips((prev) => [...prev, val]);
      setCcInput("");
    }
  }, [ccInput]);

  const confirmBccInput = useCallback(() => {
    const val = bccInput.trim().replace(/,$/, "").trim();
    if (val) {
      setBccChips((prev) => [...prev, val]);
      setBccInput("");
    }
  }, [bccInput]);

  const validChips = chips.filter(isValidEmail);
  const hasValidRecipient = validChips.length > 0 || (chipInput.trim() && isValidEmail(chipInput.trim()));

  // Fold any half-typed value in before filtering, so a send doesn't drop it.
  function collectValid(chipList: string[], pending: string): string[] {
    const all = [...chipList];
    const val = pending.trim().replace(/,$/, "").trim();
    if (val) all.push(val);
    return all.filter(isValidEmail);
  }

  function handleSubmit(overrideDate?: Date | null) {
    const validRecipients = collectValid(chips, chipInput);
    if (validRecipients.length === 0) return;

    const validCc = collectValid(ccChips, ccInput);
    const validBcc = collectValid(bccChips, bccInput);

    const sendAt = overrideDate !== undefined ? overrideDate : scheduledFor;

    setError(null);
    startTransition(async () => {
      try {
        const resolvedSendAt = sendAt ?? new Date();
        const data: EmailFormData = {
          to: validRecipients.join(", "),
          cc: validCc.join(", "),
          bcc: validBcc.join(", "),
          subject,
          body_text: body,
          scheduled_for: resolvedSendAt.toISOString(),
          scheduled_date: toLocalDateStr(resolvedSendAt),
          as_quote: canQuote && asQuote,
        };

        if (editingId) {
          await updateScheduledEmail(editingId, data);
          invalidate("invoices", "emails");
          onSent();
          onClose();
          if (sendAt === null) {
            toast.success("Email queued — sending now");
          } else {
            toast(`Email updated — sending ${toastDescription(sendAt)}`);
          }
          return;
        }

        const result = invoice
          ? await scheduleInvoiceEmail(invoice.id, data)
          : await scheduleFreeEmail(data);
        invalidate("invoices", "emails");
        onSent();
        onClose();
        const undoAction = {
          label: "Undo",
          onClick: async () => {
            if (result?.id) {
              await cancelScheduledEmail(result.id);
              invalidate("invoices", "emails");
            }
          },
        };
        if (sendAt === null) {
          toast.success("Email has been sent", { action: undoAction });
        } else {
          toast(`Email scheduled for ${toastDescription(sendAt)}`, { action: undoAction });
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : "Something went wrong");
      }
    });
  }

  const presets = getPresets();

  return (
    <>
      {/* Header */}
      <div className="px-6 py-5 border-b flex items-center justify-between">
        <h2 className="text-base font-semibold">
          {invoice
            ? (editingId ? `Edit email — Invoice ${invoice.number}` : `Send ${docLabel(asQuote)} ${invoice.number}`)
            : (editingId ? "Edit email" : "New email")}
        </h2>
        <button
          type="button"
          onClick={onClose}
          className="rounded-sm opacity-70 hover:opacity-100 focus:outline-none focus:ring-1 focus:ring-ring"
        >
          <X className="size-4" />
          <span className="sr-only">Close</span>
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto px-6 py-5 flex flex-col gap-5">
        {errorReason && (
          <div className="rounded-md bg-destructive/10 border border-destructive/20 px-3 py-2 flex flex-col items-start gap-2">
            <p className="text-sm text-destructive">{errorReason}</p>
            {onClearBounce && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="self-end"
                disabled={clearingBounce}
                onClick={async () => {
                  setClearingBounce(true);
                  try {
                    await onClearBounce();
                  } finally {
                    setClearingBounce(false);
                  }
                }}
              >
                {clearingBounce ? "Clearing…" : "Mark as delivered"}
              </Button>
            )}
            {onCancelSend && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="self-end text-destructive border-destructive/40 hover:text-destructive"
                disabled={cancellingSend}
                onClick={async () => {
                  setCancellingSend(true);
                  try {
                    await onCancelSend();
                  } finally {
                    setCancellingSend(false);
                  }
                }}
              >
                {cancellingSend ? "Cancelling…" : "Cancel send"}
              </Button>
            )}
          </div>
        )}
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <label className="text-sm font-medium">To</label>
            <div className="flex items-center gap-2 text-sm">
              <button
                type="button"
                onClick={() => setShowCc((v) => !v)}
                className={cn(
                  "font-medium transition-colors hover:text-foreground",
                  showCc ? "text-foreground" : "text-muted-foreground"
                )}
              >
                CC
              </button>
              <button
                type="button"
                onClick={() => setShowBcc((v) => !v)}
                className={cn(
                  "font-medium transition-colors hover:text-foreground",
                  showBcc ? "text-foreground" : "text-muted-foreground"
                )}
              >
                BCC
              </button>
            </div>
          </div>
          <EmailChipInput
            chips={chips}
            input={chipInput}
            onChipsChange={setChips}
            onInputChange={setChipInput}
            onConfirmInput={confirmChipInput}
          />
        </div>

        {showCc && (
          <div className="flex flex-col gap-2">
            <label className="text-sm font-medium">CC</label>
            <EmailChipInput
              chips={ccChips}
              input={ccInput}
              onChipsChange={setCcChips}
              onInputChange={setCcInput}
              onConfirmInput={confirmCcInput}
            />
          </div>
        )}

        {showBcc && (
          <div className="flex flex-col gap-2">
            <label className="text-sm font-medium">BCC</label>
            <EmailChipInput
              chips={bccChips}
              input={bccInput}
              onChipsChange={setBccChips}
              onInputChange={setBccInput}
              onConfirmInput={confirmBccInput}
            />
          </div>
        )}

        {canQuote && (
          <div className="flex items-center justify-between gap-4">
            <div className="flex flex-col gap-0.5">
              <label htmlFor="send_as_quote" className="text-sm font-medium">Send as quote</label>
              <p className="text-sm text-muted-foreground">Stays a draft. No dates or bank details on the PDF.</p>
            </div>
            <Switch id="send_as_quote" checked={asQuote} disabled={isPending} onCheckedChange={toggleQuote} />
          </div>
        )}

        <div className="flex flex-col gap-2">
          <label className="text-sm font-medium">Subject</label>
          <Input className="text-sm" value={subject} onChange={(e) => setSubject(e.target.value)} />
        </div>

        <div className="flex flex-col gap-2 flex-1">
          <label className="text-sm font-medium">Message</label>
          <Textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            className="flex-1 resize-none min-h-40 text-sm"
          />
        </div>

        {error && <p className="text-sm text-destructive">{error}</p>}
      </div>

      {/* Footer */}
      <div className="px-6 py-4 border-t flex flex-col gap-2">
        <div className="flex gap-2">
          <Button size="lg" variant="outline" className="flex-1" onClick={onClose} disabled={isPending}>
            Cancel
          </Button>
          <ButtonGroup className="flex-1">
            <Popover open={popoverOpen} onOpenChange={setPopoverOpen}>
              <PopoverTrigger asChild>
                <Button
                  size="icon-lg"
                  className={cn(scheduledFor && "text-primary-foreground/60")}
                  disabled={isPending || !hasValidRecipient}
                >
                  <Clock className="size-4" />
                </Button>
              </PopoverTrigger>
              <PopoverContent align="start" side="top" className="w-auto p-1">
                <div className="flex flex-col">
                  {presets.map((preset) => (
                    <button
                      key={preset.label}
                      className={cn(
                        "text-left text-sm px-3 py-2 rounded-sm hover:bg-accent transition-colors",
                        scheduledFor?.getTime() === preset.date?.getTime() && "bg-accent"
                      )}
                      onClick={() => {
                        setScheduledFor(preset.date);
                        setPopoverOpen(false);
                        handleSubmit(preset.date);
                      }}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </PopoverContent>
            </Popover>
            <ButtonGroupSeparator />
            <Button
              size="lg"
              className="flex-1"
              onClick={() => handleSubmit()}
              disabled={isPending || !hasValidRecipient}
            >
              {isPending && <Spinner />}
              {isPending
                ? (editingId ? "Saving…" : scheduledFor ? "Scheduling…" : "Sending…")
                : (editingId ? "Save" : scheduledFor ? "Schedule" : "Send")}
            </Button>
          </ButtonGroup>
        </div>
      </div>
    </>
  );
}

interface EmailComposeSheetProps {
  open: boolean;
  onOpenChangeAction: (open: boolean) => void;
  invoice: InvoiceDetail | null;
  businessName: string;
  userName?: string;
  bodyTemplate?: string | null;
  onSent: () => void;
  initialTo?: string[];
  initialCc?: string[];
  initialBcc?: string[];
  initialSubject?: string;
  initialBody?: string;
  initialScheduledFor?: Date | null;
  editingId?: string;
  /** Bounce/failure reason shown as a destructive banner above the form. */
  errorReason?: string | null;
  /** Supplied only for bounced rows — clears a false bounce back to "sent". */
  onClearBounce?: () => Promise<void>;
  /** Supplied for failed/bounced rows — cancels the send without leaving the sheet. */
  onCancelSend?: () => Promise<void>;
  /** Render even without an invoice — free-form compose with no PDF attachment. */
  freeform?: boolean;
}

export function EmailComposeSheet({ open, onOpenChangeAction, invoice, businessName, userName, bodyTemplate, onSent, initialTo, initialCc, initialBcc, initialSubject, initialBody, initialScheduledFor, editingId, errorReason, onClearBounce, onCancelSend, freeform }: EmailComposeSheetProps) {
  // Mount only while usable: invoice flows clear `invoice` on close, freeform
  // relies on `open` — either way ComposeContent remounts with fresh state.
  if (!invoice && !(freeform && open)) return null;

  return (
    <AdaptiveSheet open={open} onOpenChange={onOpenChangeAction}>
      <AdaptiveSheetContent side="right" className="w-full md:max-w-md flex flex-col gap-0 p-0">
        <AdaptiveSheetTitle className="sr-only">
          {invoice
            ? (editingId ? `Edit email — Invoice ${invoice.number}` : `Send Invoice ${invoice.number}`)
            : (editingId ? "Edit email" : "New email")}
        </AdaptiveSheetTitle>
        <ComposeContent
          invoice={invoice}
          businessName={businessName}
          userName={userName}
          bodyTemplate={bodyTemplate}
          onClose={() => onOpenChangeAction(false)}
          onSent={onSent}
          initialTo={initialTo}
          initialCc={initialCc}
          initialBcc={initialBcc}
          initialSubject={initialSubject}
          initialBody={initialBody}
          initialScheduledFor={initialScheduledFor}
          editingId={editingId}
          errorReason={errorReason}
          onClearBounce={onClearBounce}
          onCancelSend={onCancelSend}
        />
      </AdaptiveSheetContent>
    </AdaptiveSheet>
  );
}
