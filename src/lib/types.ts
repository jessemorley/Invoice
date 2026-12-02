import type { Database } from "./database.types";

export type BillingType = Database["public"]["Enums"]["billing_type"];
export type DayType = Database["public"]["Enums"]["day_type"];
export type ExpenseCategory = Database["public"]["Enums"]["expense_category"];
export type InvoiceStatus = Database["public"]["Enums"]["invoice_status"];

export type ClientRef = {
  id: string;
  name: string;
  color: string;
  billing_type: BillingType;
};

export type InvoiceRef = {
  id: string;
  number: string;
  status: InvoiceStatus;
};

export type Entry = {
  id: string;
  client: ClientRef;
  date: string;
  description: string | null;
  role: string | null;
  workflow_type: string | null;
  batch_lines: { workflow: string; skus: number }[] | null;
  billing_type: BillingType;
  day_type?: DayType | null;
  hours?: number | null;
  label: string | null;
  skus: number | null;
  brand: string | null;
  start_time: string | null;
  finish_time: string | null;
  break_minutes: number | null;
  base_amount: number;
  bonus_amount: number;
  super_amount: number;
  total: number;
  invoice_id?: string | null;
  invoice?: InvoiceRef | null;
  iso_week: string;
};

export type InvoiceEmail = {
  status: "pending" | "sent" | "failed" | "bounced";
  scheduled_for: string;
  sent_at: string | null;
  as_quote?: boolean; // optional: rows saved in IndexedDB before this field existed lack it
};

export type ComposePrefill = {
  to: string[];
  cc?: string[];
  bcc?: string[];
  subject: string;
  body: string;
  scheduledFor: Date | null;
  error?: string | null;
  editingId?: string;
};

export type Invoice = {
  id: string;
  number: string;
  client: ClientRef;
  issued_date: string | null;
  due_date: string | null;
  paid_date: string | null;
  subtotal: number;
  super_amount: number;
  total: number;
  status: InvoiceStatus;
  email: InvoiceEmail | null;
  // Required, not optional — an optional field silently reads as undefined
  // wherever a query forgets to map it, which is how notes went missing here.
  notes: string | null;
  project: string | null;
  // 0 when unknown (paths that don't fetch it) or genuinely entry-less; UI hides the chip either way
  entry_count: number;
};

export type Expense = {
  id: string;
  date: string;
  category: ExpenseCategory;
  description: string;
  amount: number;
  gst_included: boolean;
  notes?: string | null;
  receipt_path?: string | null;
  is_billable: boolean;
  invoice_id?: string | null;
};

export type ClientRole = {
  id: string;
  client_id: string;
  name: string;
  rate: number;
};

export type Client = {
  id: string;
  name: string;
  color: string | null;
  billing_type: BillingType;
  rate_full_day: number | null;
  rate_half_day: number | null;
  rate_hourly: number | null;
  pays_super: boolean;
  super_rate: number;
  show_super_on_invoice: boolean;
  invoice_frequency: "weekly" | "per_job";
  address: string;
  suburb: string;
  email: string;
  abn: string | null;
  contact_name: string | null;
  notes: string | null;
  entry_label: string | null;
  is_active: boolean;
  created_at: string;
  invoice_count: number;
  default_start_time: string | null;
  default_finish_time: string | null;
  roles: ClientRole[];
};

export type WorkflowRate = {
  id: string;
  client_id: string;
  workflow: string;
  is_flat_bonus: boolean;
  kpi: number;
  upper_limit_skus: number;
  incentive_rate_per_sku: number;
  max_bonus: number;
};

export type InvoiceLineItem = {
  id: string;
  invoice_id: string;
  description: string;
  quantity: number | null;
  amount: number;
  sort_order: number;
  details: string | null;
};

export type InvoiceEntry = {
  id: string;
  date: string;
  description: string | null;
  billing_type: BillingType;
  day_type: DayType | null;
  workflow_type: string | null;
  batch_lines: { workflow: string; skus: number }[] | null;
  brand: string | null;
  label: string | null;
  role: string | null;
  skus: number | null;
  hours_worked: number | null;
  start_time: string | null;
  finish_time: string | null;
  break_minutes: number | null;
  base_amount: number;
  bonus_amount: number;
  super_amount: number;
  total_amount: number;
};

export type InvoiceDetail = {
  id: string;
  number: string;
  issued_date: string | null;
  due_date: string | null;
  status: InvoiceStatus;
  subtotal: number;
  super_amount: number;
  total: number;
  notes: string | null;
  project: string | null;
  client: {
    id: string;
    name: string;
    color: string;
    address: string;
    suburb: string;
    email: string;
    abn: string | null;
    contact_name: string | null;
    entry_label: string | null;
    pays_super: boolean;
    super_rate: number;
    show_super_on_invoice: boolean;
    rate_hourly: number | null;
  };
  entries: InvoiceEntry[];
  line_items: InvoiceLineItem[];
};

export type WeeklyEarning = {
  week: string;
  yearMonth: string; // "YYYY-MM" — used as unique bucketing key in monthly chart mode
  current: number;
  prior: number;
};

export type DashboardEmail = {
  id: string;
  invoice_id: string;
  invoice_number: string;
  invoice_status: InvoiceStatus;
  client_name: string | null;
  client_color: string | null;
  to_address: string;
  cc_address: string | null;
  bcc_address: string | null;
  subject: string;
  body_text: string;
  filename: string | null;
  scheduled_for: string;
  sent_at: string | null;
  sent_pdf_path: string | null;
  status: "pending" | "sent" | "failed" | "bounced";
  error: string | null;
};

export type MtdDailyPoint = {
  day: number;
  cumulative: number;
};

export type CalendarDay = {
  date: string; // YYYY-MM-DD
  clients: { name: string; color: string }[];
};

export type DashboardData = {
  mtdEarnings: number;
  mtdPriorMonth: number;
  mtdDailyCumulative: MtdDailyPoint[];
  mtdPriorCumulative: MtdDailyPoint[];
  outstanding: Invoice[];
  weeklyEarnings: WeeklyEarning[];
  monthCalendar: CalendarDay[];
};
