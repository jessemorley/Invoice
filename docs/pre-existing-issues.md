# Pre-existing issues

Running log of lint/type/build warnings that exist on `main` but are unrelated to whatever change is in flight. Recorded so they're not silently re-encountered and so we know what's safe to ignore vs. fix.

When you hit one of these during a task, do **not** fix it inline — that bloats the diff and muddies review. Either:

1. Add it here (with date + context) if it's new, or
2. Leave it alone if it's already listed, or
3. Open a dedicated branch/PR if you actually want to address it.

## Open

### type error: `expect` not found — src/components/invoice-document.test.tsx:49

- First noted: 2026-12-15
- Rule: `tsc` TS2304
- Symptom: `Cannot find name 'expect'` under `npx tsc --noEmit` (likely a missing `import { expect } from "vitest"`). `npm run build` excludes test files, so it does not fail.
- Fix: not attempted. Seen on `main` at 1662aee during the Own Brand mobile label change.

### type error: `cc_address` optional vs nullable — src/components/sent-email-sheet.test.tsx:16

- First noted: 2026-08-12
- Rule: `tsc` TS2322
- Symptom: test fixture builds `cc_address` as `string | null | undefined`, but `DashboardEmail` declares `string | null`. Surfaces under `npx tsc --noEmit`; `npm run build` does not fail because test files are excluded from the build's type-check.
- Fix: not attempted. Confirmed present on `main` (unrelated to the FY expense filters / WFH deduction work). Re-confirmed 2026-09-05 on `main` at 937c592, still reproducing unchanged. Either widen `DashboardEmail.cc_address` to optional or make the fixture supply an explicit `null`.

### slow mutations on mobile (~2s to save an entry) — server actions call `refresh()`

- First noted: 2026-10-20 (Jesse, on iPhone, during feature/offline-first-launch phase 1 testing)
- Symptom: saving an entry takes about 2s on mobile, both on prod and on the preview. On desktop it is nearly instant.
- Likely cause (not measured): each save does two round trips over the phone network. First the server action (insert, `updateTag`, then `refresh()`, which re-renders `/` server-side inside the action response: a `getAuthUser()` call to Supabase auth plus the entries SSR preload). Then `invalidate()` re-reads the data from the browser. There are 41 `refresh()` calls across `src/app`. Since phase 1, views read in the browser, so `refresh()` only re-renders server data the mounted page ignores.
- Fix: not attempted. Next step: time the action and the re-read separately on a device before changing anything. Candidates are dropping `refresh()` where only view data changed, and optimistic updates.

### blank gap in the bottom safe area on a fresh home-screen install

- First noted: 2026-10-21 (Jesse, on iPhone, during feature/offline-first-launch testing)
- Symptom: a blank strip in the bottom safe area (home-indicator area). It appears on prod and on the previews when the web app is newly added to the home screen. Jesse's existing prod home-screen app displays correctly.
- Notes: the offline-first branches don't touch layout or CSS. iOS snapshots some web-app settings (manifest, viewport and status-bar metas) when the app is added, so the existing install may still be using older settings that a new install doesn't get.
- Fix: not attempted. Jesse chose to leave it for now.

## Resolved

### tab definitions duplicated between the mobile dock and the desktop sidebar

- First noted: 2026-10-22 (review of PR #111, fix/dock-menu-secondary-only)
- Symptom: views are listed twice. `PRIMARY_TABS` + `SECONDARY_TABS` in `src/components/floating-dock.tsx` cover mobile, and `navItems` in `src/components/app-nav.tsx` covers desktop. Each file has its own view/label/icon entries, and the icons already differ (Entries is `FileClock` on the dock and `FileText` in the sidebar). The two dock arrays also repeat the same inline type annotation.
- Risk: AGENTS.md says to add a new view to both files. If one is missed, the two navs drift apart. Since #111 the dock menu lists only `SECONDARY_TABS`, so a view missing from both dock arrays has no way in on mobile. The dock menu test asserts the exact menu list, which catches items removed from `SECONDARY_TABS` but not a new view that was never added.
- Resolved: 2026-10-22 (fix/dock-menu-secondary-only)
- Fix: one `VIEWS` list (view, label, icon, `primary`) in `src/components/active-view-context.tsx`, and `ViewId` is now derived from it. A view can't exist without a nav entry, so there is nothing to keep in sync. The dock splits it by `primary` and the sidebar maps all of it. Entries uses `FileClock` in both. `floating-dock.test.tsx` now mocks only `useActiveView` and keeps the real `VIEWS`.

### blank gap in the bottom safe area on a fresh home-screen install

- First noted: 2026-10-21 (Jesse, on iPhone, during feature/offline-first-launch testing)
- Resolved: 2026-10-22 (fix/ios-standalone-viewport-gap)
- Cause: an iOS 26 standalone bug with `statusBarStyle: "black-translucent"` + `viewport-fit=cover`. The web view is drawn from the top of the screen but sized as if the status bar took space, so it ends 62pt short (measured in Web Inspector: `screen.height` 874, `innerHeight` 812, `safe-area-inset-top` 62px). The dock is fixed to that short viewport, so it sat too high as well. Older installs were saved with `"default"` (black-translucent arrived in #102 on 2026-09-05) and never hit it.
- Ruled out: a fixed element positioned inside the strip never paints (the web view itself is short, so no CSS/JS can fill it); rewriting the viewport meta doesn't make iOS re-measure; adding the legacy `apple-mobile-web-app-capable` tag made no difference. Landscape shows no gap, since it has no top inset.
- Fix: `statusBarStyle: "default"` in `src/app/layout.tsx`. Verified on a fresh install. iOS snapshots this at install time, so affected installs need deleting and re-adding. Revisit black-translucent if WebKit fixes the sizing.

### four user-identified defects: bounce clearing, suggested-invoice bonus, outstanding super, FY chart labels

- First noted: 2026-09-05 (user-identified)
- Resolved: 2026-09-05 (fix/user-identified-issues)
- Symptoms and fixes:
  1. **No way to clear a false bounce.** Resend sometimes reports a bounce for mail that was delivered. A bounced row keeps its `sent_at` but its status pins it to the Scheduled section (`fetchAllEmails` groups `pending|failed|bounced` as scheduled) with no way back. Added `clearBouncedEmail()` in `src/app/(app)/invoices/actions.ts` — flips `status` back to `sent` and nulls `error`, guarded by `.eq("status", "bounced")`. Surfaced as a "Mark as delivered" button inside the existing destructive banner in the compose sheet, shown only for bounced rows (`onClearBounce` is undefined for `failed`).
  2. **Suggested invoice line omitted bonus.** `suggested-invoice-sheet.tsx:112` rendered `entry.base_amount` while the sheet's own total (line 71) summed `base_amount + bonus_amount`, so lines never added up to the total on any entry with a bonus. Now renders `base_amount + bonus_amount`, matching `invoice-sheet.tsx:574`.
  3. **Dashboard outstanding included super.** The outstanding list rendered `invoice.total`, which is `subtotal + super_amount`. Super is a liability owed to a fund, not receivable income. Now renders `invoice.subtotal`, matching the invoices list, which already rendered `subtotal` everywhere. Note `include_super_in_totals` is a real, live column on `business_details` (confirmed against the linked project with `supabase gen types typescript --linked`) that no code reads and no UI exposes. It is absent from `supabase/migrations/` only because `business_details` predates that directory — absence there is **not** evidence a column is missing. A settings toggle for it was built and then deliberately reverted: ex-super is the wanted behaviour unconditionally, so the flag stays unused rather than becoming a setting nobody needs.
  4. **Earnings chart mislabelled as financial years.** The series are the trailing 52 complete ISO weeks vs the same weeks shifted back exactly 52 weeks (`queries.ts:730-755`) — never financial years. The labels were derived as `fyLabel(fyStartYear(lastMonth))`, which on 2026-09-05 read "FY27". Relabelled — first "This period" / "Year prior", then "This year" / "Last year" at the user's request — and the legend now reads from `chartConfig` instead of duplicating the strings, so legend and tooltip can't drift apart again. The final labels are still looser than the data: `current` is the trailing 26 or 52 weeks and `prior` is those same weeks shifted back 52, so at the 6-month setting "This year" covers half a year and neither series is bounded by a year. Accepted deliberately — it reads better than "This period" and the comparison genuinely is year-on-year — but worth knowing before chasing a discrepancy.
- Follow-up hardening (same branch): clearing a false bounce returns the row to `sent`, which is exactly what the Resend webhook matches on (`.eq("status", "sent")`) — so a redelivered or retried bounce for the same `resend_id` would have silently re-bounced the row the user just cleared. Added `bounce_cleared_at timestamptz` (migration `20260905000000`, applied) as a terminal marker: `clearBouncedEmail` stamps it, and the webhook now also matches `.is("bounce_cleared_at", null)`, so a re-bounce of a cleared row falls through to the existing 404 instead of reverting the clear. `database.types.ts` was hand-edited to match; a regen confirms the only other diffs are CLI-version cosmetics.
- Follow-up UI work (same branch, after runtime review):
  - The clear-bounce button sat beside the banner text, squeezing Resend's (verbose) bounce message into a narrow column on mobile. Banner is now `flex-col` with the button right-aligned beneath the message.
  - Added a year-on-year trend row to both earnings tooltips (area and bar) — e.g. "Up 61%" — gated on the `prior` series so it renders once beneath the last row. Both values come off the same payload, so no extra data plumbing; renders nothing when there's no prior-year baseline to divide by. The "year on year" suffix was dropped after review: the rows above already name both years, and it made the trend the widest line in the tooltip.
- Not addressed: the bounce text itself is Resend's verbatim (`event.data.bounce.message` → `scheduled_emails.error` → banner), and is often a long paragraph. Resend also sends `bounce.type` and `bounce.subType` (the short SES-style classification, e.g. Transient/General) which we discard. Truncating the prose or persisting the classification instead would both be improvements; the user chose to leave it.
- Verified: `npm run build`, `npm run lint`, `npx vitest run` (9 files / 82 tests) all pass. Runtime verification left to the user.


### cookie-based `createClient()` inside server actions — not a defect, doc was wrong

- First noted: 2026-08-12
- Resolved: 2026-08-12 (invalid — CLAUDE.md amended instead)
- Rule: CLAUDE.md auth pattern ("Never use the cookie-based `createClient()` inside server actions")
- Symptom: `src/app/(app)/tax/actions.ts` used `createClient()` rather than `getAuth()` + `createTokenClient(token)`.
- Finding: the sweep showed all 8 server action files use the cookie client — ~45 call sites across clients, entries, expenses, invoices, settings, tax. `createTokenClient` appears **only** in `src/lib/queries.ts`. Both clients are anon-key clients carrying the user's JWT, so both respect the `auth.uid()` RLS policies; neither is service-role. `getAuth()` is itself built on `createClient()` (`src/lib/auth.ts:5`), so the documented pattern does not avoid the cookie client — it just extracts the token from one. The rule described a pattern that never applied to actions or routes, and converting ~45 sites would have been a no-op diff.
- Fix: rewrote the CLAUDE.md "Auth pattern" section to state the real rule (cookie client in actions/routes, token client in `"use cache"` functions, because `cookies()` is unavailable there). No source files changed.
- Follow-up (not done): `src/app/(app)/invoices/actions.ts:107,304,370,484` call `createClient()` + `getAuthUserId()` + `getAuthToken()`, constructing three cookie clients per request where one `getAuth()` would do. Minor redundancy, separate change.

### test suite broken: matchMedia missing, stale dock expectations, tax-estimate collecting 0 tests (14 tests / 3 files)

- First noted: 2026-07-19 (during feature/emails-view and feature/emails-mobile-view)
- Resolved: 2026-08-07 (fix/vitest-suite)
- Symptom: `npm test` failed 3 files / 14 tests total on clean `main` (10 failed tests + 1 file collecting 0 tests): `sent-email-sheet.test.tsx` (6/6, `window.matchMedia is not a function` from `src/hooks/use-mobile.ts`), `floating-dock.test.tsx` (4/15, stale expectations from a pre-redesign dock layout), and `tax-estimate.test.ts` (bare top-level `approx()` calls with no `describe`/`it`, so vitest collected nothing).
- Fix:
  1. Added a `window.matchMedia` stub to `src/test/setup.ts` — fixed `sent-email-sheet.test.tsx` and unmasked the real state of `floating-dock.test.tsx`.
  2. Confirmed the 4 `floating-dock` failures were genuinely stale (not just masked): "Plus disabled when view is clients" (Plus is now enabled for clients via `DOCK_NEW_VIEWS`) and three overflow-menu tests asserting on a "Dashboard" button in the popover (Dashboard is now a primary tab, not a secondary/menu item). Updated the assertions to match current behavior — clients-view Plus is now asserted enabled, and the menu tests use "Clients" (a real secondary item) instead of "Dashboard".
  3. Wrapped `tax-estimate.test.ts` in `describe`/`it` with `expect` so the tax bracket/Medicare/HECS assertions actually execute.
- Verified: `npx vitest run` → 6 files / 50 tests passing. `npm run lint` and `npm run build` clean.

### lint warning: unused `Label` import — src/components/client-sheet.tsx:29

- First noted: 2026-06-10
- Resolved: 2026-06-11 (#74)
- Rule: `@typescript-eslint/no-unused-vars`
- Symptom: `Label` was imported but not referenced anywhere in the file.
- Fix: removed the dead import.

### lint: `setState` synchronously inside effect — src/components/client-sheet.tsx:834

- First noted: 2026-06-10
- Resolved: 2026-06-11 (#69)
- Rule: `react-hooks/set-state-in-effect`
- Symptom: `setRates(null)` called synchronously in the early-return branch of a `useEffect` guarded by `!open`.
- Fix: moved the reset into the sheet's `onOpenChange` close handler; the effect now only fetches when open.

### lint: `setState` synchronously inside effect — src/components/workflow-rates-section.tsx:122

- First noted: 2026-06-10
- Resolved: 2026-06-11 (#69)
- Rule: `react-hooks/set-state-in-effect`
- Symptom: `setForm(rateToForm(savedData))` called synchronously inside an effect that syncs form state from a saved record after a save roundtrip.
- Fix: replaced the effect with the adjust-state-during-render pattern (track previous `savedData` in state, sync `form` during render when it changes).

### lint: `setState` synchronously inside effect — src/components/floating-dock.tsx:41

- First noted: 2026-05-25
- Resolved: 2026-06-11 (stale — no longer reproduces)
- Rule: `react-hooks/set-state-in-effect`
- Symptom: `setPillVisible(false)` called inside an effect body.
- Fix: none needed. The setState now runs inside a `requestAnimationFrame` callback (asynchronous), which the rule does not flag. Verified absent from `npm run lint` output on 2026-06-11.

### lint warning: unused `sendPushToUser` export — src/app/(app)/settings/actions.ts:7

- First noted: 2026-06-10
- Resolved: 2026-06-11 (stale — no longer reproduces)
- Rule: `@typescript-eslint/no-unused-vars`
- Symptom: `sendPushToUser` was exported from settings actions but not imported anywhere.
- Fix: none needed. The function now lives in `src/lib/push.ts` and is imported by the Inngest functions (`send-invoice-email.ts`, `weekly-invoice-reminder.ts`).

### lint warning: unused `scheduled_for` in Inngest send handler — src/inngest/send-invoice-email.ts

- First noted: 2026-05-25
- Resolved: 2026-05-25
- Rule: `@typescript-eslint/no-unused-vars`
- Symptom: `scheduled_for` was destructured from the event payload but never used inside the function body.
- Fix: removed the unused destructure entry. The schedule time is consumed at enqueue time via Inngest's `ts:` field, so the handler never needed it.
