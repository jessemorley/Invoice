"use server";

import { todayInSydney } from "@/lib/format";
import { updateTag, refresh } from "next/cache";
import { createClient } from "@/lib/supabase-server";
import { createTokenClient } from "@/lib/supabase";
import { getAuth, getAuthUserId, getAuthUser } from "@/lib/auth";
import { fetchUninvoicedGroups, fetchSuggestedInvoiceEntries, fetchScheduledEmailForInvoice, fetchBusinessDetails, fetchInvoiceDetail, fetchFullClients, fetchWorkflowRates, fetchEntryById, fetchUserPreferences, CACHE_TAGS } from "@/lib/queries";
import { inngest } from "@/lib/inngest";
import type { Invoice, InvoiceStatus } from "@/lib/types";
import { computeDueDate, invoicePdfFilename, lineItemTotal } from "@/lib/utils";
import { mergeBcc } from "@/lib/merge-bcc";

export async function createInvoice(clientId: string): Promise<Invoice> {
  const [supabase, userId] = await Promise.all([createClient(), getAuthUserId()]);

  const { data: seqRaw, error: seqError } = await supabase
    .from("invoice_sequence")
    .select("invoice_prefix")
    .eq("user_id", userId)
    .single();
  if (seqError) throw new Error(`createInvoice: ${seqError.message}`);
  // invoice_sequence is not in generated DB types
  const seq = seqRaw as unknown as { invoice_prefix: string };

  // next_invoice_number_for_user RPC is not in generated DB types
  const { data: numData, error: numError } = await supabase.rpc("next_invoice_number_for_user" as never, { p_user_id: userId } as never);
  if (numError) throw new Error(`createInvoice: ${numError.message}`);
  const invoiceNum = numData as number;

  const { data: inv, error: invError } = await supabase
    .from("invoices")
    .insert({
      user_id: userId,
      invoice_number: `${seq.invoice_prefix}${invoiceNum}`,
      client_id: clientId,
      subtotal: 0,
      super_amount: 0,
      total: 0,
      status: "draft",
    })
    .select("id, invoice_number, status, issued_date, due_date, paid_date, subtotal, super_amount, total, clients(id, name, color, billing_type)")
    .single();
  if (invError) throw new Error(`createInvoice: ${invError.message}`);

  updateTag(CACHE_TAGS.invoices);
  refresh();

  const c = (Array.isArray(inv.clients) ? inv.clients[0] : inv.clients) as {
    id: string; name: string; color: string | null; billing_type: string;
  };
  return {
    id: inv.id,
    number: inv.invoice_number,
    status: inv.status as InvoiceStatus,
    issued_date: inv.issued_date,
    due_date: inv.due_date ?? null,
    paid_date: inv.paid_date,
    subtotal: inv.subtotal,
    super_amount: inv.super_amount,
    total: inv.total,
    client: { id: c.id, name: c.name, color: c.color ?? "#9ca3af", billing_type: c.billing_type as Invoice["client"]["billing_type"] },
    email: null,
    notes: null,
    project: null,
    entry_count: 0,
  };
}

export async function loadInvoiceDetail(invoiceId: string) {
  const { userId, token } = await getAuth();
  return fetchInvoiceDetail(invoiceId, userId, token);
}

export async function revalidateInvoices() {
  updateTag(CACHE_TAGS.invoices);
  updateTag(CACHE_TAGS.entries);
  updateTag(CACHE_TAGS.clients);
  refresh();
}

export type InvoiceFormData = {
  status: InvoiceStatus;
  issued_date: string;
  paid_date: string;
  due_date: string;
  notes: string;
  project?: string;
};

export async function loadUninvoicedGroups() {
  const { userId, token } = await getAuth();
  return fetchUninvoicedGroups(userId, token);
}

export async function loadSuggestedInvoiceEntries(clientId: string, isoWeek: string) {
  const { userId, token } = await getAuth();
  return fetchSuggestedInvoiceEntries(userId, token, clientId, isoWeek);
}

export type GeneratedInvoice = {
  id: string;
  number: string;
  clientId: string;
  subtotal: number;
  super_amount: number;
  total: number;
};

export async function generateInvoices(groupKeys: string[]): Promise<{ created: number; invoices: GeneratedInvoice[] }> {
  const [supabase, { userId, token }] = await Promise.all([createClient(), getAuth()]);
  const groups = await fetchUninvoicedGroups(userId, token);
  const selected = groups.filter((g) => groupKeys.includes(g.key));

  const { data: seqRaw, error: seqError } = await supabase
    .from("invoice_sequence")
    .select("invoice_prefix, due_date_offset")
    .eq("user_id", userId)
    .single();

  if (seqError) throw new Error(`generateInvoices: ${seqError.message}`);
  // invoice_sequence is not in generated DB types
  const seq = seqRaw as unknown as { invoice_prefix: string; due_date_offset: number };

  const { data: allEntries, error: entryError } = await supabase
    .from("entries")
    .select("id, client_id, date, base_amount, bonus_amount, super_amount, total_amount")
    .eq("user_id", userId)
    .is("invoice_id", null);

  if (entryError) throw new Error(`generateInvoices: ${entryError.message}`);

  const { isoWeek } = await import("@/lib/format");

  const createdInvoices: GeneratedInvoice[] = [];
  for (const group of selected) {
    const entries = (allEntries ?? []).filter(
      (e) => e.client_id === group.clientId && isoWeek(e.date) === group.isoWeek
    );
    if (entries.length === 0) continue;

    // next_invoice_number_for_user RPC is not in generated DB types
    const { data: numData, error: numError } = await supabase.rpc("next_invoice_number_for_user" as never, { p_user_id: userId } as never);
    if (numError) throw new Error(`generateInvoices: ${numError.message}`);
    const invoiceNum = numData as number;

    const subtotal = entries.reduce((s, e) => s + (e.base_amount ?? 0) + (e.bonus_amount ?? 0), 0);
    const superAmount = entries.reduce((s, e) => s + (e.super_amount ?? 0), 0);
    const total = entries.reduce((s, e) => s + (e.total_amount ?? 0), 0);

    const { data: inv, error: invError } = await supabase
      .from("invoices")
      .insert({
        user_id: userId,
        invoice_number: `${seq.invoice_prefix}${invoiceNum}`,
        client_id: group.clientId,
        subtotal,
        super_amount: superAmount,
        total,
        status: "draft",
      })
      .select("id")
      .single();

    if (invError) throw new Error(`generateInvoices: ${invError.message}`);

    const { error: linkError } = await supabase
      .from("entries")
      .update({ invoice_id: inv.id })
      .in("id", entries.map((e) => e.id));

    if (linkError) throw new Error(`generateInvoices: ${linkError.message}`);

    createdInvoices.push({
      id: inv.id,
      number: `${seq.invoice_prefix}${invoiceNum}`,
      clientId: group.clientId,
      subtotal,
      super_amount: superAmount,
      total,
    });
  }

  updateTag(CACHE_TAGS.invoices);
  updateTag(CACHE_TAGS.entries);
  refresh();

  return { created: createdInvoices.length, invoices: createdInvoices };
}

export async function deleteInvoice(id: string) {
  const [supabase, userId] = await Promise.all([createClient(), getAuthUserId()]);

  const { error: unlinkError } = await supabase
    .from("entries")
    .update({ invoice_id: null })
    .eq("invoice_id", id)
    .eq("user_id", userId);

  if (unlinkError) throw new Error(`deleteInvoice (unlink): ${unlinkError.message}`);

  const { error } = await supabase
    .from("invoices")
    .delete()
    .eq("id", id)
    .eq("user_id", userId);

  if (error) throw new Error(`deleteInvoice: ${error.message}`);

  updateTag(CACHE_TAGS.invoices);
  updateTag(CACHE_TAGS.entries);
  refresh();
}

export type EmailFormData = {
  to: string;
  cc?: string;
  bcc?: string;
  subject: string;
  body_text: string;
  scheduled_for: string;
  scheduled_date: string; // YYYY-MM-DD in user's local timezone
  as_quote?: boolean; // draft invoices only: sent as a quote, never marks it issued
};

export type RescheduleData = {
  scheduled_for: string; // ISO datetime
  scheduled_date: string; // YYYY-MM-DD in user's local timezone
};

export async function loadEntrySheetData(entryId: string) {
  const { userId, token } = await getAuth();
  const [entry, clients, workflowRates] = await Promise.all([
    fetchEntryById(userId, entryId, token),
    fetchFullClients(userId, token),
    fetchWorkflowRates(token),
  ]);
  return { entry, clients, workflowRates };
}

/** The address bcc_self auto-adds, so compose forms can hide it. Null when off. */
export async function loadSelfBccAddress(): Promise<string | null> {
  const { userId, token } = await getAuth();
  const userPrefs = await fetchUserPreferences(userId, token);
  return userPrefs?.bcc_self ? (await getAuthUser()).email ?? null : null;
}

export async function loadScheduledEmail(invoiceId: string) {
  const { userId, token } = await getAuth();
  const [scheduledEmail, invoiceDetail, businessDetails, userPrefs] = await Promise.all([
    fetchScheduledEmailForInvoice(invoiceId, userId, token),
    fetchInvoiceDetail(invoiceId, userId, token),
    fetchBusinessDetails(userId, token),
    fetchUserPreferences(userId, token),
  ]);
  return {
    scheduledEmail,
    invoiceDetail,
    businessName: businessDetails?.business_name ?? businessDetails?.name ?? "",
    userName: businessDetails?.name ?? "",
    invoiceTemplate: userPrefs?.invoice_email_template ?? null,
    followupTemplate: userPrefs?.followup_email_template ?? null,
    // Lets the compose form hide the auto-added self-BCC from the BCC field.
    selfBccAddress: userPrefs?.bcc_self ? (await getAuthUser()).email ?? null : null,
  };
}

// Shared by every mark_as_issued_on_send path: stamping issued_date must also
// stamp due_date (issued + user's offset), and clearing it must clear both.
async function stampIssuedDate(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  invoiceId: string,
  issuedDate: string | null,
  { draftOnly = true, skipIfSet = false }: { draftOnly?: boolean; skipIfSet?: boolean } = {}
) {
  if (skipIfSet) {
    const { data: inv } = await supabase
      .from("invoices")
      .select("issued_date")
      .eq("id", invoiceId)
      .eq("user_id", userId)
      .single();
    if (inv?.issued_date) return;
  }
  let dueDate: string | null = null;
  if (issuedDate) {
    const { data: seq } = await supabase
      .from("invoice_sequence")
      .select("due_date_offset")
      .eq("user_id", userId)
      .single();
    const offset = (seq as { due_date_offset: number } | null)?.due_date_offset ?? 30;
    dueDate = computeDueDate(issuedDate, offset);
  }
  let query = supabase
    .from("invoices")
    .update({ issued_date: issuedDate, due_date: dueDate })
    .eq("id", invoiceId)
    .eq("user_id", userId);
  if (draftOnly) query = query.eq("status", "draft");
  const { error } = await query;
  if (error) throw new Error(`stampIssuedDate: ${error.message}`);
  updateTag(CACHE_TAGS.invoices);
  updateTag(CACHE_TAGS.entries);
}

export async function scheduleInvoiceEmail(invoiceId: string, data: EmailFormData): Promise<{ id: string }> {
  const [supabase, { userId, token }] = await Promise.all([createClient(), getAuth()]);

  const [invResult, business, userPrefs] = await Promise.all([
    supabase.from("invoices").select("invoice_number, status").eq("id", invoiceId).eq("user_id", userId).single(),
    fetchBusinessDetails(userId, token),
    fetchUserPreferences(userId, token),
  ]);

  if (invResult.error) throw new Error(`scheduleInvoiceEmail (fetch): ${invResult.error.message}`);
  const inv = invResult.data;

  // Only a draft can go out as a quote; once issued it is an invoice.
  const asQuote = !!data.as_quote && inv.status === "draft";
  const filename = invoicePdfFilename(business?.business_name ?? "", inv.invoice_number, asQuote);
  const selfBcc = userPrefs?.bcc_self ? (await getAuthUser()).email ?? null : null;
  const bccAddress = mergeBcc(data.bcc, selfBcc);
  const ccAddress = data.cc?.trim() || null;
  const markIssued = !asQuote && (userPrefs?.mark_as_issued_on_send ?? false);

  const { data: row, error } = await supabase.from("scheduled_emails").insert({
    user_id: userId,
    invoice_id: invoiceId,
    to_address: data.to,
    subject: data.subject,
    body_text: data.body_text,
    scheduled_for: data.scheduled_for,
    filename,
    cc_address: ccAddress,
    bcc_address: bccAddress,
    mark_issued: markIssued,
    as_quote: asQuote,
    status: "pending",
  }).select("id").single();

  if (error) throw new Error(`scheduleInvoiceEmail: ${error.message}`);

  const scheduledTs = new Date(data.scheduled_for).getTime();

  if (markIssued) {
    await stampIssuedDate(supabase, userId, invoiceId, data.scheduled_date);
  }

  await inngest.send({
    name: "invoice/email.scheduled",
    data: {
      scheduled_email_id: row.id,
      user_id: userId,
      invoice_id: invoiceId,
      to_address: data.to,
      cc_address: ccAddress,
      bcc_address: bccAddress,
      subject: data.subject,
      body_text: data.body_text,
      filename,
      mark_issued: markIssued,
      as_quote: asQuote,
      scheduled_for: data.scheduled_for,
    },
    ts: scheduledTs,
  });

  updateTag(CACHE_TAGS.scheduledEmails);
  refresh();
  return { id: row.id };
}

export async function scheduleFreeEmail(data: EmailFormData): Promise<{ id: string }> {
  const [supabase, { userId, token }] = await Promise.all([createClient(), getAuth()]);
  const userPrefs = await fetchUserPreferences(userId, token);
  const selfBcc = userPrefs?.bcc_self ? (await getAuthUser()).email ?? null : null;
  const bccAddress = mergeBcc(data.bcc, selfBcc);
  const ccAddress = data.cc?.trim() || null;

  const { data: row, error } = await supabase.from("scheduled_emails").insert({
    user_id: userId,
    invoice_id: null,
    to_address: data.to,
    subject: data.subject,
    body_text: data.body_text,
    scheduled_for: data.scheduled_for,
    filename: null,
    cc_address: ccAddress,
    bcc_address: bccAddress,
    mark_issued: false,
    status: "pending",
  }).select("id").single();

  if (error) throw new Error(`scheduleFreeEmail: ${error.message}`);

  await inngest.send({
    name: "invoice/email.scheduled",
    data: {
      scheduled_email_id: row.id,
      user_id: userId,
      invoice_id: null,
      to_address: data.to,
      cc_address: ccAddress,
      bcc_address: bccAddress,
      subject: data.subject,
      body_text: data.body_text,
      filename: null,
      mark_issued: false,
      scheduled_for: data.scheduled_for,
    },
    ts: new Date(data.scheduled_for).getTime(),
  });

  updateTag(CACHE_TAGS.scheduledEmails);
  refresh();
  return { id: row.id };
}

export async function cancelScheduledEmail(scheduledEmailId: string): Promise<void> {
  const [supabase, userId] = await Promise.all([createClient(), getAuthUserId()]);
  const { data: row, error } = await supabase
    .from("scheduled_emails")
    .update({ status: "cancelled" })
    .eq("id", scheduledEmailId)
    .eq("user_id", userId)
    .select("invoice_id, mark_issued")
    .single();

  if (error) throw new Error(`cancelScheduledEmail: ${error.message}`);
  if (!row) return;

  if (row.mark_issued && row.invoice_id) {
    await stampIssuedDate(supabase, userId, row.invoice_id, null);
  }

  await inngest.send({
    name: "invoice/email.cancelled",
    data: { scheduled_email_id: scheduledEmailId },
  });

  updateTag(CACHE_TAGS.scheduledEmails);
  refresh();
}

export async function deleteEmails(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const [supabase, userId] = await Promise.all([createClient(), getAuthUserId()]);

  const { data: rows, error } = await supabase
    .from("scheduled_emails")
    .select("id, status, invoice_id, mark_issued, sent_pdf_path")
    .in("id", ids)
    .eq("user_id", userId);
  if (error) throw new Error(`deleteEmails: ${error.message}`);
  if (!rows?.length) return;

  // Pending rows are live Inngest jobs — cancel and un-stamp before deleting.
  for (const row of rows) {
    if (row.status !== "pending") continue;
    if (row.mark_issued && row.invoice_id) {
      await stampIssuedDate(supabase, userId, row.invoice_id, null);
    }
    await inngest.send({
      name: "invoice/email.cancelled",
      data: { scheduled_email_id: row.id },
    });
  }

  // Best-effort: archived PDFs are orphaned once the row is gone.
  const pdfPaths = rows.flatMap((r) => (r.sent_pdf_path ? [r.sent_pdf_path] : []));
  if (pdfPaths.length) {
    const { error: storageError } = await supabase.storage.from("invoices").remove(pdfPaths);
    if (storageError) console.error(`deleteEmails: failed to remove archived PDFs: ${storageError.message}`);
  }

  const { error: delError } = await supabase
    .from("scheduled_emails")
    .delete()
    .in("id", rows.map((r) => r.id))
    .eq("user_id", userId);
  if (delError) throw new Error(`deleteEmails: ${delError.message}`);

  updateTag(CACHE_TAGS.scheduledEmails);
  refresh();
}

export async function updateScheduledEmail(scheduledEmailId: string, data: EmailFormData): Promise<void> {
  const [supabase, { userId, token }] = await Promise.all([createClient(), getAuth()]);

  // The form is seeded with the self-BCC stripped out, so re-merge it here —
  // otherwise editing an email would quietly drop the bcc_self preference.
  const userPrefs = await fetchUserPreferences(userId, token);
  const selfBcc = userPrefs?.bcc_self ? (await getAuthUser()).email ?? null : null;

  const { data: row, error } = await supabase
    .from("scheduled_emails")
    .update({
      to_address: data.to,
      cc_address: data.cc?.trim() || null,
      bcc_address: mergeBcc(data.bcc, selfBcc),
      subject: data.subject,
      body_text: data.body_text,
      scheduled_for: data.scheduled_for,
      status: "pending",
      error: null,
    })
    .eq("id", scheduledEmailId)
    .eq("user_id", userId)
    // Editing a failed/bounced row is a retry: re-arm it to pending and clear
    // the stale error, same as sendScheduledEmailNow. Gating on "pending" alone
    // meant .single() matched zero rows and threw "Cannot coerce the result to
    // a single JSON object" — the only way to retry from compose.
    .in("status", ["pending", "failed", "bounced"])
    .select("user_id, invoice_id, cc_address, bcc_address, filename, mark_issued, as_quote, scheduled_for")
    .single();

  if (error) throw new Error(`updateScheduledEmail: ${error.message}`);

  if (row.mark_issued && row.invoice_id) {
    await stampIssuedDate(supabase, userId, row.invoice_id, data.scheduled_date);
  }

  // Cancel + resend are two separate events. Inngest processes them in order in
  // practice, but there is no hard guarantee — if the worker picks up the new
  // scheduled event before the cancel lands, both could fire. Acceptable at
  // current volume; fix by adding a version column if this ever becomes an issue.
  await inngest.send([
    { name: "invoice/email.cancelled", data: { scheduled_email_id: scheduledEmailId } },
    {
      name: "invoice/email.scheduled",
      data: {
        scheduled_email_id: scheduledEmailId,
        user_id: row.user_id,
        invoice_id: row.invoice_id,
        to_address: data.to,
        cc_address: row.cc_address,
        bcc_address: row.bcc_address,
        subject: data.subject,
        body_text: data.body_text,
        filename: row.filename,
        mark_issued: row.mark_issued,
        as_quote: row.as_quote,
        scheduled_for: data.scheduled_for,
      },
      ts: new Date(data.scheduled_for).getTime(),
    },
  ]);

  updateTag(CACHE_TAGS.scheduledEmails);
  refresh();
}

export async function rescheduleScheduledEmail(scheduledEmailId: string, data: RescheduleData): Promise<void> {
  const { scheduled_for: scheduledFor, scheduled_date: scheduledDate } = data;
  const [supabase, userId] = await Promise.all([createClient(), getAuthUserId()]);

  const { data: row, error } = await supabase
    .from("scheduled_emails")
    .update({ scheduled_for: scheduledFor, status: "pending", error: null })
    .eq("id", scheduledEmailId)
    .eq("user_id", userId)
    // Rescheduling a failed/bounced row re-arms it — the failed-row menu offers
    // Reschedule, so "pending" alone would throw on .single(). See
    // updateScheduledEmail for the same fix.
    .in("status", ["pending", "failed", "bounced"])
    .select("user_id, invoice_id, to_address, cc_address, bcc_address, subject, body_text, filename, mark_issued, as_quote")
    .single();

  if (error) throw new Error(`rescheduleScheduledEmail: ${error.message}`);

  if (row.mark_issued && row.invoice_id) {
    await stampIssuedDate(supabase, userId, row.invoice_id, scheduledDate);
  }

  // Same ordering caveat as updateScheduledEmail — see comment there.
  await inngest.send([
    { name: "invoice/email.cancelled", data: { scheduled_email_id: scheduledEmailId } },
    {
      name: "invoice/email.scheduled",
      data: {
        scheduled_email_id: scheduledEmailId,
        user_id: row.user_id,
        invoice_id: row.invoice_id,
        to_address: row.to_address,
        cc_address: row.cc_address,
        bcc_address: row.bcc_address,
        subject: row.subject,
        body_text: row.body_text,
        filename: row.filename,
        mark_issued: row.mark_issued,
        as_quote: row.as_quote,
        scheduled_for: scheduledFor,
      },
      ts: new Date(scheduledFor).getTime(),
    },
  ]);

  updateTag(CACHE_TAGS.scheduledEmails);
  refresh();
}

export async function sendScheduledEmailNow(scheduledEmailId: string): Promise<void> {
  const [supabase, userId] = await Promise.all([createClient(), getAuthUserId()]);

  // Cancel the originally-scheduled Inngest job and re-enqueue immediately
  await inngest.send([
    {
      name: "invoice/email.cancelled",
      data: { scheduled_email_id: scheduledEmailId },
    },
  ]);

  // Retrying a failed/bounced row re-arms it: status back to pending and the
  // stale error cleared, so the row doesn't keep showing the previous failure
  // while the new attempt is in flight. "sent" and "cancelled" are excluded —
  // neither should be resendable from here.
  const { data: row, error } = await supabase
    .from("scheduled_emails")
    .update({ scheduled_for: new Date().toISOString(), status: "pending", error: null })
    .eq("id", scheduledEmailId)
    .in("status", ["pending", "failed", "bounced"])
    .eq("user_id", userId)
    .select("user_id, invoice_id, to_address, cc_address, bcc_address, subject, body_text, filename, mark_issued, as_quote, scheduled_for")
    .single();

  if (error) throw new Error(`sendScheduledEmailNow: ${error.message}`);

  if (row.mark_issued && row.invoice_id) {
    const issuedDate = new Date().toISOString().split("T")[0];
    await stampIssuedDate(supabase, userId, row.invoice_id, issuedDate, { draftOnly: false });
  }

  await inngest.send({
    name: "invoice/email.scheduled",
    data: {
      scheduled_email_id: scheduledEmailId,
      user_id: row.user_id,
      invoice_id: row.invoice_id,
      to_address: row.to_address,
      cc_address: row.cc_address,
      bcc_address: row.bcc_address,
      subject: row.subject,
      body_text: row.body_text,
      filename: row.filename,
      mark_issued: row.mark_issued,
      as_quote: row.as_quote,
      scheduled_for: row.scheduled_for,
    },
    // ts omitted = send immediately
  });

  updateTag(CACHE_TAGS.scheduledEmails);
  refresh();
}

export async function clearBouncedEmail(scheduledEmailId: string): Promise<void> {
  const [supabase, userId] = await Promise.all([createClient(), getAuthUserId()]);

  // Resend sometimes reports a bounce for mail that was actually delivered.
  // The row already has sent_at and an archived PDF — the bounce only changed
  // status and error, so clearing both is the whole undo.
  const { error } = await supabase
    .from("scheduled_emails")
    // bounce_cleared_at is terminal — the webhook skips cleared rows, so a
    // redelivered bounce for this resend_id can't undo the clear.
    .update({ status: "sent", error: null, bounce_cleared_at: new Date().toISOString() })
    .eq("id", scheduledEmailId)
    .eq("user_id", userId)
    .eq("status", "bounced");

  if (error) throw new Error(`clearBouncedEmail: ${error.message}`);

  updateTag(CACHE_TAGS.scheduledEmails);
  refresh();
}

export async function getSentEmailPdfUrl(scheduledEmailId: string): Promise<string | null> {
  const { userId, token } = await getAuth();
  const supabase = createTokenClient(token);
  const { data, error } = await supabase
    .from("scheduled_emails")
    .select("sent_pdf_path")
    .eq("id", scheduledEmailId)
    .eq("user_id", userId)
    .single();
  if (error || !data?.sent_pdf_path) return null;
  const { data: urlData, error: urlError } = await supabase.storage
    .from("invoices")
    .createSignedUrl(data.sent_pdf_path, 3600);
  if (urlError) return null;
  return urlData.signedUrl;
}

async function recomputeInvoiceTotal(supabase: Awaited<ReturnType<typeof createClient>>, invoiceId: string) {
  const { data: inv } = await supabase
    .from("invoices")
    .select("client_id, clients(pays_super, super_rate)")
    .eq("id", invoiceId)
    .single();

  const { data: entries } = await supabase
    .from("entries")
    .select("base_amount, bonus_amount")
    .eq("invoice_id", invoiceId);

  const { data: lineItems } = await supabase
    .from("invoice_line_items")
    .select("amount, quantity")
    .eq("invoice_id", invoiceId);

  const entriesTotal = (entries ?? []).reduce((s, e) => s + Number(e.base_amount) + Number(e.bonus_amount), 0);
  const lineItemsTotal = (lineItems ?? []).reduce(
    (s, i) => s + lineItemTotal({ quantity: i.quantity == null ? null : Number(i.quantity), amount: Number(i.amount) }),
    0,
  );
  const subtotal = entriesTotal + lineItemsTotal;

  const client = Array.isArray(inv?.clients) ? inv!.clients[0] : inv?.clients;
  const paysSuper: boolean = (client as { pays_super: boolean } | null)?.pays_super ?? false;
  const superRate: number = Number((client as { super_rate: number } | null)?.super_rate ?? 0.12);
  const superAmount = paysSuper ? subtotal * superRate : 0;

  const { error: updateError } = await supabase
    .from("invoices")
    .update({ subtotal, super_amount: superAmount, total: subtotal + superAmount })
    .eq("id", invoiceId);
  if (updateError) throw new Error(`recomputeInvoiceTotal: ${updateError.message}`);
}

export async function createLineItem(invoiceId: string, data: { description: string; quantity: number | null; amount: number; sort_order: number; details: string | null }) {
  const [supabase, userId] = await Promise.all([createClient(), getAuthUserId()]);
  const { error } = await supabase
    .from("invoice_line_items")
    .insert({
      invoice_id: invoiceId,
      user_id: userId,
      description: data.description,
      quantity: data.quantity,
      amount: data.amount,
      sort_order: data.sort_order,
      details: data.details,
    });
  if (error) throw new Error(`createLineItem: ${error.message}`);
  await recomputeInvoiceTotal(supabase, invoiceId);
  updateTag(CACHE_TAGS.invoices);
  refresh();
}

export async function updateLineItem(id: string, data: { description: string; quantity: number | null; amount: number; details: string | null }) {
  const [supabase, userId] = await Promise.all([createClient(), getAuthUserId()]);
  const { data: item, error } = await supabase
    .from("invoice_line_items")
    .update({ description: data.description, quantity: data.quantity, amount: data.amount, details: data.details })
    .eq("id", id)
    .eq("user_id", userId)
    .select("invoice_id")
    .single();
  if (error) throw new Error(`updateLineItem: ${error.message}`);
  await recomputeInvoiceTotal(supabase, item.invoice_id);
  updateTag(CACHE_TAGS.invoices);
  refresh();
}

export async function deleteLineItem(id: string) {
  const [supabase, userId] = await Promise.all([createClient(), getAuthUserId()]);
  const { data: item, error: fetchError } = await supabase
    .from("invoice_line_items")
    .select("invoice_id")
    .eq("id", id)
    .eq("user_id", userId)
    .single();
  if (fetchError) throw new Error(`deleteLineItem: ${fetchError.message}`);
  const { error } = await supabase
    .from("invoice_line_items")
    .delete()
    .eq("id", id)
    .eq("user_id", userId);
  if (error) throw new Error(`deleteLineItem: ${error.message}`);
  await recomputeInvoiceTotal(supabase, item.invoice_id);
  updateTag(CACHE_TAGS.invoices);
  refresh();
}

// Quick status change (table badge dropdown, dashboard row menu). Handles the
// date transitions; anything more deliberate goes through the invoice sheet.
export async function updateInvoiceStatus(id: string, status: InvoiceStatus): Promise<void> {
  const [supabase, userId] = await Promise.all([createClient(), getAuthUserId()]);
  const today = todayInSydney();
  // Stamp issue/due dates only when not already set — don't clobber dates
  // stamped by the email-schedule flow or set manually in the sheet.
  if (status === "issued") {
    await stampIssuedDate(supabase, userId, id, today, { draftOnly: false, skipIfSet: true });
  }
  // Marking paid keeps an existing paid_date (manual or prior stamp) rather
  // than clobbering it with today. Leaving paid must clear it — tax income
  // queries count any invoice with a non-null paid_date, regardless of status.
  let paidDate: string | null = null;
  if (status === "paid") {
    const { data: inv } = await supabase
      .from("invoices")
      .select("paid_date")
      .eq("id", id)
      .eq("user_id", userId)
      .single();
    paidDate = inv?.paid_date ?? today;
  }
  const { error } = await supabase
    .from("invoices")
    .update({ status, paid_date: paidDate })
    .eq("id", id)
    .eq("user_id", userId);
  if (error) throw new Error(`updateInvoiceStatus: ${error.message}`);
  updateTag(CACHE_TAGS.invoices);
  updateTag(CACHE_TAGS.entries);
  refresh();
}

export async function updateInvoiceNumber(id: string, number: string): Promise<void> {
  const trimmed = number.trim();
  if (!trimmed) throw new Error("Invoice number cannot be empty");
  const [supabase, userId] = await Promise.all([createClient(), getAuthUserId()]);
  const { error } = await supabase
    .from("invoices")
    .update({ invoice_number: trimmed })
    .eq("id", id)
    .eq("user_id", userId);
  if (error) throw new Error(error.message);
  updateTag(CACHE_TAGS.invoices);
  updateTag(CACHE_TAGS.entries);
  refresh();
}

export async function updateInvoice(id: string, data: InvoiceFormData) {
  const [supabase, userId] = await Promise.all([createClient(), getAuthUserId()]);

  let dueDate: string | null = null;
  if (data.issued_date) {
    if (data.due_date) {
      dueDate = data.due_date;
    } else {
      const { data: seq } = await supabase
        .from("invoice_sequence")
        .select("due_date_offset")
        .eq("user_id", userId)
        .single();
      const offset = (seq as { due_date_offset: number } | null)?.due_date_offset ?? 30;
      dueDate = computeDueDate(data.issued_date, offset);
    }
  }

  const { error } = await supabase
    .from("invoices")
    .update({
      status: data.status,
      issued_date: data.issued_date || null,
      due_date: dueDate,
      notes: data.notes || null,
      // Tabs on the previous build send no project: leave it untouched rather than throw or clear it
      ...(data.project !== undefined && { project: data.project.trim() || null }),
      paid_date: data.paid_date || null,
    })
    .eq("id", id)
    .eq("user_id", userId);

  if (error) throw new Error(`updateInvoice: ${error.message}`);
  updateTag(CACHE_TAGS.invoices);
  updateTag(CACHE_TAGS.entries);
  refresh();
}
