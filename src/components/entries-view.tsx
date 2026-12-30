"use client";

import { useState, useTransition, useRef, useCallback, useEffect, useLayoutEffect } from "react";
import {
  revalidateEntries,
  loadEarlierEntries,
} from "@/app/(app)/entries/actions";
import { invalidate } from "@/lib/invalidate";
import type { Entry, Client, WorkflowRate, InvoiceRef, InvoiceStatus } from "@/lib/types";
import { formatAUD, formatDate, todayInSydney } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { EntrySheet } from "@/components/entry-sheet";
import { ViewHeader } from "@/components/view-header";
import { HeaderUserAvatar } from "@/components/header-user-avatar";
import { LargeTitle, TAB_TRIGGER, useCollapsingTitle } from "@/components/large-title";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Plus, RefreshCw, Search } from "lucide-react";
import { usePullToRefresh } from "@/hooks/use-pull-to-refresh";
import { ClientChip } from "@/components/client-chip";
import { InvoiceStatusBadge, INVOICE_STATUS_COLOR } from "@/components/invoice-status-badge";

type ViewMode = "invoice" | "week" | "none";

const VIEW_MODE_LABELS: Record<ViewMode, string> = {
  week: "Group by week",
  invoice: "Group by invoice",
  none: "No grouping",
};

// Short forms for the mobile tabs — the full labels are too long for a tab row.
const VIEW_MODE_TABS: { value: ViewMode; label: string }[] = [
  { value: "week", label: "Week" },
  { value: "invoice", label: "Invoice" },
  { value: "none", label: "All" },
];


function DateTile({ date }: { date: string }) {
  const d = new Date(date + "T00:00:00");
  // Styled after the entry sheet's DateCardPicker cards, scaled down for the row.
  return (
    <span className="inline-flex w-9 shrink-0 flex-col items-center justify-center self-stretch gap-0.5 rounded-lg bg-muted py-1.5 leading-none dark:bg-black">
      <span className="text-[9px] font-semibold uppercase tracking-wide text-muted-foreground">
        {d.toLocaleDateString("en-AU", { weekday: "short" })}
      </span>
      <span className="text-sm font-semibold tabular-nums">{d.getDate()}</span>
    </span>
  );
}

function EntryInvoiceBadge({ invoice }: { invoice: InvoiceRef | null | undefined }) {
  return (
    <InvoiceStatusBadge
      number={invoice?.number ?? "Draft"}
      status={invoice?.status ?? "draft"}
    />
  );
}

type ClientWeekGroup = {
  key: string;
  clientName: string;
  clientColor: string;
  entries: Entry[];
  subtotal: number;
  invoiced: boolean;
  invoiceNumber?: string;
  invoiceStatus?: string;
};

type WeekGroup = {
  key: string;
  dateRange: string;
  latestDate: string;
  entries: Entry[];
  subtotal: number;
};

function groupByClientWeek(entries: Entry[]): ClientWeekGroup[] {
  const map = new Map<string, Entry[]>();
  for (const entry of entries) {
    const key = `${entry.client.id}-${entry.iso_week}`;
    if (!map.has(key)) map.set(key, []);
    map.get(key)!.push(entry);
  }

  const groups: ClientWeekGroup[] = [];
  for (const [key, groupEntries] of map) {
    const first = groupEntries[0];
    const invoiced = groupEntries.every((e) => !!e.invoice_id);
    groups.push({
      key,
      clientName: first.client.name,
      clientColor: first.client.color,
      entries: groupEntries.sort((a, b) => b.date.localeCompare(a.date)),
      subtotal: groupEntries.reduce(
        (sum, e) => sum + e.base_amount + e.bonus_amount,
        0,
      ),
      invoiced,
      invoiceNumber: invoiced ? first.invoice?.number : undefined,
      invoiceStatus: invoiced ? first.invoice?.status : undefined,
    });
  }

  return groups.sort((a, b) =>
    b.entries[0].date.localeCompare(a.entries[0].date),
  );
}


function financialYearWeekLabel(isoWeek: string): string {
  const [year, week] = isoWeek.split("-W").map(Number);
  const jan4 = new Date(year, 0, 4);
  const monday = new Date(jan4);
  monday.setDate(jan4.getDate() - ((jan4.getDay() || 7) - 1) + (week - 1) * 7);
  const fyStartYear = monday.getMonth() >= 6 ? monday.getFullYear() : monday.getFullYear() - 1;
  const fyJul1 = new Date(fyStartYear, 6, 1);
  const fyWeek1Monday = new Date(fyJul1);
  fyWeek1Monday.setDate(fyJul1.getDate() - ((fyJul1.getDay() + 6) % 7));
  const weekNum = Math.round((monday.getTime() - fyWeek1Monday.getTime()) / (7 * 24 * 60 * 60 * 1000)) + 1;

  // A week can straddle two months, so name both when it does.
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  // en-AU renders September as "Sept"; trim so every month is three letters.
  const month = (d: Date) => d.toLocaleDateString("en-AU", { month: "short" }).slice(0, 3);
  const span = monday.getMonth() === sunday.getMonth()
    ? month(monday)
    : `${month(monday)}–${month(sunday)}`;

  return `Week ${weekNum} · ${span}`;
}

function groupByWeek(entries: Entry[]): WeekGroup[] {
  const map = new Map<string, Entry[]>();
  for (const entry of entries) {
    const key = entry.iso_week;
    if (!map.has(key)) map.set(key, []);
    map.get(key)!.push(entry);
  }

  const groups: WeekGroup[] = [];
  for (const [key, groupEntries] of map) {
    const sorted = groupEntries.sort((a, b) => b.date.localeCompare(a.date));
    groups.push({
      key,
      dateRange: financialYearWeekLabel(key),
      latestDate: sorted[0].date,
      entries: sorted,
      subtotal: groupEntries.reduce(
        (sum, e) => sum + e.base_amount + e.bonus_amount,
        0,
      ),
    });
  }

  return groups.sort((a, b) => b.latestDate.localeCompare(a.latestDate));
}

function SkeletonRow() {
  return (
    <>
      {/* Mobile — 43px is DateTile's height, which drives the real row */}
      <div className="md:hidden flex items-center gap-3 px-3 py-2.5">
        <Skeleton className="w-9 h-[43px] rounded-lg shrink-0" />
        <div className="flex-1 min-w-0 flex flex-col gap-1.5">
          <Skeleton className="my-[3px] h-3 w-24" />
          <Skeleton className="h-4 w-24 rounded-full" />
        </div>
        <Skeleton className="h-3 w-16 shrink-0" />
        <Skeleton className="-ml-1 size-2 rounded-full shrink-0" />
      </div>
      {/* Desktop — the client chip (30px) drives row height to match the real row */}
      <div className="hidden md:flex items-center gap-3 px-4 py-3">
        <Skeleton className="h-3 w-20 shrink-0" />
        <div className="w-52 shrink-0 pl-2">
          <Skeleton className="h-[30px] w-32 rounded-full" />
        </div>
        <Skeleton className="h-3 flex-1" />
        <Skeleton className="h-3 w-20 shrink-0" />
        <Skeleton className="h-5 w-20 rounded-full shrink-0" />
        <Skeleton className="h-3 w-20 shrink-0" />
      </div>
    </>
  );
}

function SkeletonGroupHeader() {
  return (
    <div className="flex items-center gap-3 px-4 py-2.5 min-h-9">
      <Skeleton className="h-3 w-28" />
      <div className="flex-1" />
      <Skeleton className="h-3 w-20" />
    </div>
  );
}

function SkeletonCard({ rows = 3 }: { rows?: number }) {
  return (
    <div className="flex flex-col">
      <SkeletonGroupHeader />
      <div className="rounded-2xl border overflow-hidden bg-card">
          {Array.from({ length: rows }).map((_, i) => (
            <div key={i}>
              {i > 0 && <Separator />}
              <SkeletonRow />
            </div>
          ))}
      </div>
    </div>
  );
}
  
function ContentSkeleton() {
  return (
    <div className="flex flex-col gap-4">
      <SkeletonCard rows={2} />
      <SkeletonCard rows={3} />
      <SkeletonCard rows={1} />
      <SkeletonCard rows={4} />
      <SkeletonCard rows={2} />
    </div>
  );
}

function EntryRow({
  entry,
  showClient = false,
  onEdit,
}: {
  entry: Entry;
  showClient?: boolean;
  onEdit: (entry: Entry) => void;
}) {
  const description = entry.label || entry.description || entry.workflow_type;
  const role =
    entry.role === "Photographer" ? "P" : entry.role === "Operator" ? "O" : entry.role;
  const extras = [entry.brand, role].filter(Boolean).map((x) => `(${x})`);
  const total = entry.base_amount + entry.bonus_amount;
  const isFuture = entry.date > todayInSydney();
  const status = entry.invoice?.status ?? "uninvoiced";

  return (
    <button
      type="button"
      // A real button so iOS applies :active on tap; a div would not flash.
      className="w-full text-left block hover:bg-accent/50 active:bg-accent/60 transition-colors duration-75 cursor-pointer [-webkit-tap-highlight-color:transparent]"
      onClick={() => onEdit(entry)}
    >
      {/* Mobile */}
      <div className={`md:hidden flex items-center gap-3 px-3 py-2.5 ${isFuture ? "opacity-70" : ""}`}>
        <DateTile date={entry.date} />
        <div className="flex-1 min-w-0 flex flex-col gap-1.5">
          <span className="truncate text-sm leading-[18px] text-foreground">
            {description}
            {extras.length > 0 && <span className="text-muted-foreground"> {extras.join(" ")}</span>}
          </span>
          <div className="flex">
            {showClient ? (
              <ClientChip name={entry.client.name} color={entry.client.color} small />
            ) : (
              <span className="text-xs text-muted-foreground tabular-nums">{formatDate(entry.date)}</span>
            )}
          </div>
        </div>
        <span className="shrink-0 text-sm tabular-nums text-foreground">{formatAUD(total)}</span>
        <span
          role="img"
          aria-label={status}
          className="-ml-1 size-2 rounded-full shrink-0"
          style={{ backgroundColor: INVOICE_STATUS_COLOR[status] }}
        />
      </div>

      {/* Desktop */}
      <div className="hidden md:flex items-center gap-3 px-4 py-3">
        <span className="text-xs text-muted-foreground tabular-nums w-20 shrink-0">
          {formatDate(entry.date)}
        </span>
        {showClient && (
          <div className="w-52 shrink-0 pl-2 flex">
            <ClientChip name={entry.client.name} color={entry.client.color} />
          </div>
        )}
        <div className="flex flex-1 min-w-0 items-center gap-2">
          <span className="text-sm text-foreground truncate">
            {description}
          </span>
          {extras.map((extra, i) => (
            <span key={i} className="text-sm text-muted-foreground shrink-0">
              {extra}
            </span>
          ))}
        </div>
        <span className="text-xs text-muted-foreground w-20 shrink-0">
          {entry.billing_type === "day_rate" &&
            (entry.day_type === "full" ? "Full day" : "Half day")}
          {entry.billing_type === "hourly" && entry.hours && `${entry.hours}h`}
        </span>
        <div className="flex items-center gap-3 shrink-0 ml-auto">
          {showClient && (
            <div className="flex w-20 justify-start">
              <EntryInvoiceBadge invoice={entry.invoice} />
            </div>
          )}
          <span className="text-sm tabular-nums text-foreground text-right w-20 shrink-0">
            {formatAUD(total)}
          </span>
        </div>
      </div>
    </button>
  );
}

function ClientWeekGroupHeader({ group }: { group: ClientWeekGroup }) {
  return (
    <div className="flex items-center gap-3 px-4 py-2.5">
      <InvoiceStatusBadge
        number={group.invoiceNumber ?? "Draft"}
        status={(group.invoiceStatus ?? "draft") as InvoiceStatus}
      />
      <div className="flex-1" />
      <span className="text-xs tabular-nums font-medium text-muted-foreground text-right w-20 shrink-0">
        {formatAUD(group.subtotal)}
      </span>
    </div>
  );
}

function WeekGroupHeader({ group }: { group: WeekGroup }) {
  return (
    <div className="flex items-center gap-3 px-4 py-2.5">
      <span className="text-xs font-medium text-muted-foreground">
        {group.dateRange}
      </span>
      <div className="flex-1" />
      <span className="text-xs tabular-nums font-medium text-muted-foreground text-right shrink-0">
        {formatAUD(group.subtotal)}
      </span>
    </div>
  );
}

const PAGE_SIZE = 10;

function LoadEarlierButton({
  onLoad,
  isPending,
}: {
  onLoad: () => void;
  isPending: boolean;
}) {
  if (isPending) {
    return (
      <>
        <SkeletonCard rows={2} />
        <SkeletonCard rows={3} />
      </>
    );
  }
  return (
    <div className="text-center py-2">
      <Button
        variant="ghost"
        size="sm"
        className="text-xs text-muted-foreground"
        onClick={onLoad}
      >
        Load earlier
      </Button>
    </div>
  );
}

function InvoiceView({
  entries,
  displayCount,
  onLoadEarlier,
  isPending,
  onEdit,
}: {
  entries: Entry[];
  displayCount: number;
  onLoadEarlier: () => void;
  isPending: boolean;
  onEdit: (entry: Entry) => void;
}) {
  const groups = groupByClientWeek(entries);
  const visible = groups.slice(0, displayCount);
  const hasMore = displayCount < groups.length;

  return (
    <div className="flex flex-col gap-4">
      {visible.map((group) => (
        <div key={group.key} className="flex flex-col">
          <ClientWeekGroupHeader group={group} />
          <div className="rounded-2xl border overflow-hidden bg-card">
              {group.entries.map((entry, i) => (
                <div key={entry.id}>
                  {i > 0 && <Separator />}
                  <EntryRow entry={entry} showClient onEdit={onEdit} />
                </div>
              ))}
          </div>
        </div>
      ))}
      {hasMore && (
        <LoadEarlierButton onLoad={onLoadEarlier} isPending={isPending} />
      )}
    </div>
  );
}

function WeekView({
  entries,
  displayCount,
  onLoadEarlier,
  isPending,
  onEdit,
}: {
  entries: Entry[];
  displayCount: number;
  onLoadEarlier: () => void;
  isPending: boolean;
  onEdit: (entry: Entry) => void;
}) {
  const groups = groupByWeek(entries);
  const visible = groups.slice(0, displayCount);
  const hasMore = displayCount < groups.length;

  return (
    <div className="flex flex-col gap-4">
      {visible.map((group) => (
        <div key={group.key} className="flex flex-col">
          <WeekGroupHeader group={group} />
          <div className="rounded-2xl border overflow-hidden bg-card">
              {group.entries.map((entry, i) => (
                <div key={entry.id}>
                  {i > 0 && <Separator />}
                  <EntryRow entry={entry} showClient onEdit={onEdit} />
                </div>
              ))}
          </div>
        </div>
      ))}
      {hasMore && (
        <LoadEarlierButton onLoad={onLoadEarlier} isPending={isPending} />
      )}
    </div>
  );
}

function ListView({
  entries,
  displayCount,
  onLoadEarlier,
  isPending,
  onEdit,
}: {
  entries: Entry[];
  displayCount: number;
  onLoadEarlier: () => void;
  isPending: boolean;
  onEdit: (entry: Entry) => void;
}) {
  const sorted = [...entries].sort((a, b) => b.date.localeCompare(a.date));
  const visible = sorted.slice(0, displayCount * 5);
  const hasMore = visible.length < sorted.length;

  if (visible.length === 0) return null;

  return (
    <div>
      <div className="rounded-2xl border overflow-hidden bg-card">
          {visible.map((entry, i) => (
            <div key={entry.id}>
              {i > 0 && <Separator />}
              <EntryRow entry={entry} showClient onEdit={onEdit} />
            </div>
          ))}
      </div>
      {hasMore && (
        <LoadEarlierButton onLoad={onLoadEarlier} isPending={isPending} />
      )}
    </div>
  );
}

const RISE_COUNT = 6; // about a screenful

// Script-driven rather than a CSS animation: views are toggled with display:none,
// which would replay a CSS animation on every tab switch.
function riseCards(list: HTMLElement | null, delay: number) {
  if (!list || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const cards = [...(list.firstElementChild?.children ?? [])].slice(0, RISE_COUNT);
  cards.forEach((card, i) =>
    card.animate(
      [{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }],
      { duration: 220, delay: delay + i * 30, easing: "cubic-bezier(0.22, 1, 0.36, 1)", fill: "backwards" },
    ),
  );
}

// Cards rise in once: as the splash clears, or when they replace the skeleton.
function useCardEntrance(loading: boolean) {
  const listRef = useRef<HTMLDivElement>(null);
  const splashGone = useRef(false);

  useEffect(() => {
    const handler = () => {
      splashGone.current = true;
      riseCards(listRef.current, 100); // in step with the splash background's delay
    };
    window.addEventListener("app:ready", handler, { once: true });
    return () => window.removeEventListener("app:ready", handler);
  }, []);

  useLayoutEffect(() => {
    if (!loading && splashGone.current) riseCards(listRef.current, 0);
  }, [loading]);

  return listRef;
}

export function EntriesView({
  entries: initialEntries,
  clients,
  workflowRates,
  loading = false,
}: {
  entries?: Entry[];
  clients: Client[];
  workflowRates: WorkflowRate[];
  loading?: boolean;
}) {
  const [viewMode, setViewMode] = useState<ViewMode>("week");
  const [searchValue, setSearchValue] = useState("");
  const collapsing = useCollapsingTitle();
  const listRef = useCardEntrance(loading);

  const [sheetOpen, setSheetOpen] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const handlePullRefresh = useCallback(async () => {
    await revalidateEntries();
    invalidate("entries");
  }, []);
  const { pullDistance, state: pullState } = usePullToRefresh({
    ref: scrollRef,
    onRefresh: handlePullRefresh,
    enabled: !loading,
  });
  const [selectedEntry, setSelectedEntry] = useState<Entry | null>(null);
  const [additionalEntries, setAdditionalEntries] = useState<Entry[]>([]);
  const [displayCount, setDisplayCount] = useState(PAGE_SIZE);
  const [isPending, startTransition] = useTransition();

  const entries = [...(initialEntries ?? []), ...additionalEntries];
  const isSearching = searchValue.trim().length > 0;
  const filteredEntries = isSearching
    ? entries.filter((e) => {
        const q = searchValue.toLowerCase();
        return (
          e.description?.toLowerCase().includes(q) ||
          e.client.name.toLowerCase().includes(q) ||
          e.label?.toLowerCase().includes(q)
        );
      })
    : entries;
  const activeViewMode = isSearching ? "none" : viewMode;

  const [prevViewMode, setPrevViewMode] = useState(viewMode);
  if (prevViewMode !== viewMode) {
    setPrevViewMode(viewMode);
    setDisplayCount(PAGE_SIZE);
  }

  const [prevSearchValue, setPrevSearchValue] = useState(searchValue);
  if (prevSearchValue !== searchValue) {
    setPrevSearchValue(searchValue);
    setDisplayCount(PAGE_SIZE);
  }

  function openEdit(entry: Entry) {
    setSelectedEntry(entry);
    setSheetOpen(true);
  }

  const openNew = useCallback(() => {
    setSelectedEntry(null);
    setSheetOpen(true);
  }, []);

  useEffect(() => {
    const handler = (e: Event) => {
      if ((e as CustomEvent<string>).detail === "entries") openNew();
    };
    window.addEventListener("dock:new", handler);
    return () => window.removeEventListener("dock:new", handler);
  }, [openNew]);

  function handleLoadEarlier() {
    const oldest = entries.reduce(
      (min, e) => (e.date < min ? e.date : min),
      entries[0]?.date ?? new Date().toISOString().slice(0, 10),
    );
    startTransition(async () => {
      const earlier = await loadEarlierEntries(oldest);
      const existingIds = new Set(entries.map((e) => e.id));
      setAdditionalEntries((prev) => [
        ...prev,
        ...earlier.filter((e) => !existingIds.has(e.id)),
      ]);
    });
  }

  return (
    <div className="flex flex-col h-full">
      <ViewHeader
        title="Entries"
        searchValue={searchValue}
        onSearchChange={setSearchValue}
        loading={loading}
        {...collapsing.headerProps}
        account={<HeaderUserAvatar />}
        actions={
          <Button size="sm" className="hidden md:flex" onClick={openNew} disabled={loading}>
            <Plus className="size-4" />
            Add entry
          </Button>
        }
      />
      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto pb-28 md:pb-0"
        onScroll={(e) => {
          const el = e.currentTarget;
          if (el.scrollHeight - el.scrollTop - el.clientHeight < 400) {
            setDisplayCount((prev) => prev + PAGE_SIZE);
          }
          collapsing.onScroll(el);
        }}
      >
        {/* Pull-to-refresh indicator — sits at top of scroll content, hidden until pulled */}
        <div
          className="md:hidden flex items-center justify-center overflow-hidden pointer-events-none"
          style={{ height: pullState !== "idle" ? pullDistance : 0 }}
        >
          <RefreshCw
            className={`size-5 text-muted-foreground ${pullState === "refreshing" ? "animate-spin" : ""}`}
            style={{
              transform:
                pullState !== "refreshing"
                  ? `rotate(${(pullDistance / 70) * 180}deg)`
                  : undefined,
            }}
          />
        </div>
        <LargeTitle>Entries</LargeTitle>
        {/* Grouping moves from the header's filter popover to tabs, like invoices.
            Shown while loading too, so the list doesn't jump down when it arrives. */}
        <div className="md:hidden overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <Tabs
            value={viewMode}
            onValueChange={(v) => setViewMode(v as ViewMode)}
            className="w-max gap-0 px-4 pt-3"
          >
            <TabsList className="bg-transparent p-0 gap-2 h-auto">
              {VIEW_MODE_TABS.map((tab) => (
                <TabsTrigger
                  key={tab.value}
                  value={tab.value}
                  disabled={isSearching}
                  className={TAB_TRIGGER}
                >
                  {tab.label}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </div>
        <div className="px-4 md:px-6 pt-3 pb-6 md:py-6 mx-auto w-full max-w-6xl flex flex-col gap-4 flex-1">
          {/* Desktop filter row */}
          <div className="hidden md:flex items-center gap-3">
            <div className="relative flex-1 min-w-48">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
              <Input
                placeholder="Search entries..."
                className="pl-8"
                value={searchValue}
                onChange={(e) => setSearchValue(e.target.value)}
                disabled={loading}
              />
            </div>
            <Select
              value={viewMode}
              onValueChange={(value) => setViewMode(value as ViewMode)}
              disabled={loading || isSearching}
            >
              <SelectTrigger className="w-44">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {VIEW_MODE_TABS.map((tab) => (
                  <SelectItem key={tab.value} value={tab.value}>
                    {VIEW_MODE_LABELS[tab.value]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {loading ? (
            <ContentSkeleton />
          ) : (
            <div ref={listRef}>
              {activeViewMode === "invoice" && (
                <InvoiceView
                  entries={filteredEntries}
                  displayCount={displayCount}
                  onEdit={openEdit}
                  onLoadEarlier={handleLoadEarlier}
                  isPending={isPending}
                />
              )}
              {activeViewMode === "week" && (
                <WeekView
                  entries={filteredEntries}
                  displayCount={displayCount}
                  onEdit={openEdit}
                  onLoadEarlier={handleLoadEarlier}
                  isPending={isPending}
                />
              )}
              {activeViewMode === "none" && (
                <ListView
                  entries={filteredEntries}
                  displayCount={displayCount}
                  onEdit={openEdit}
                  onLoadEarlier={handleLoadEarlier}
                  isPending={isPending}
                />
              )}
            </div>
          )}
        </div>
      </div>

      <EntrySheet
        open={sheetOpen}
        onOpenChangeAction={setSheetOpen}
        entry={selectedEntry}
        clients={clients}
        workflowRates={workflowRates}
      />
    </div>
  );
}
