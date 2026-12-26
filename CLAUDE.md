# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

## Commands

```bash
npm run dev      # start dev server at localhost:3000
npm run build    # production build (runs type-check + Next.js compiler)
npm run lint     # ESLint
npm test         # Vitest (single run); npm run test:watch to watch
```

Vitest covers the pure logic in `src/lib/` (rate and tax calculation, formatting)
and a few component behaviours. There is no end-to-end or browser coverage, so
UI changes still need verifying manually via the dev server.

## Stack

- **Next.js 16** (React 19) — APIs differ significantly from training data. Read `node_modules/next/dist/docs/` before writing code.
- **Supabase** — auth + Postgres database with RLS. Types generated in `src/lib/database.types.ts`.
- **Tailwind CSS v4** — configured in `src/app/globals.css`, not `tailwind.config.js`.
- **shadcn/ui** — components in `src/components/ui/`. Always use the `shadcn` MCP skill before adding a new component.
- **Inngest** — background job queue for invoice email delivery (`src/inngest/`).
- **Resend** — transactional email provider, called from Inngest functions only.
- **@react-pdf/renderer** — PDF generation for invoices, served via `GET /api/invoices/[id]/pdf`.

## Server-side caching

View data is read in the browser: `src/lib/view-loaders.ts` calls the query bodies in `src/lib/reads.ts` with the browser Supabase client (`createBrowserSupabase()` in `src/lib/supabase.ts`). `reads.ts` must stay free of `next/*` imports. Pure view logic (`buildDashboardData`, `buildTaxTotals`, `buildInvoicesView`) lives there too and runs in the device's timezone, so never derive dates with `toISOString()` from a local-midnight `Date`.

Server-side reads (actions, API routes, the PDF renderer) still go through `src/lib/queries.ts`. `/` is a static page with no user or view data — the service worker caches its HTML (see AGENTS.md "Offline app shell").

Queries in `src/lib/queries.ts` use Next.js `"use cache"` + `cacheTag(CACHE_TAGS.xxx)`. Mutations must call `revalidateTag(CACHE_TAGS.xxx)` (server-side) *and* `invalidate(tag)` (client-side) to keep both the Next.js cache and the SPA state in sync.

`CACHE_TAGS` keys map 1:1 to `InvalidationTag` values in `src/lib/invalidate.ts`.

## Auth pattern

Both Supabase clients are anon-key clients carrying the user's JWT, so **both respect RLS** — the `own rows` policies in `supabase/migrations/` key off `auth.uid()` either way. Neither is a service-role client. Pick based on whether `cookies()` is reachable:

**Server actions and API routes** — use the cookie client from `src/lib/supabase-server.ts`, paired with an auth helper from `src/lib/auth.ts`:

```ts
const [supabase, userId] = await Promise.all([createClient(), getAuthUserId()]);
```

**`"use cache"` query functions** (`src/lib/queries.ts`) — cannot call `cookies()`, so they take the JWT and build a token client:

```ts
const supabase = createTokenClient(token);
```

`getAuth()` returns `{ userId, token }` in one call and is the better choice when an action needs both (e.g. to hand the token to a PDF route) — it builds one cookie client instead of the two or three that separate `getAuthUserId()` / `getAuthToken()` calls each construct.

## Background email jobs (Inngest)

Invoice emails are queued via Inngest events (`invoice/email.scheduled`). The Inngest function in `src/inngest/send-invoice-email.ts`:
1. Mints a short-lived user token via admin API
2. Calls `POST /api/invoices/[id]/pdf` internally (requires `INTERNAL_API_SECRET` header)
3. Sends via Resend with the PDF attached
4. Updates `scheduled_emails` row status to `sent`
5. On final failure, reverts invoice status from `issued` → `draft`

The Inngest route is at `src/app/api/inngest/route.ts`.

## Database migrations

Migrations live in `supabase/migrations/`. Run `supabase db push` or apply manually via the Supabase dashboard. Types should be regenerated after schema changes with `supabase gen types typescript`.

## Workflow Orchestration

### 1. Plan Mode Default

- Enter plan mode for ANY non-trivial task (3+ steps or architectural decisions)
- If something goes sideways, STOP and re-plan immediately
- Use plan mode for verification steps, not just building

### 2. Subagent Strategy
- Use subagents liberally to keep main context window clean
- Offload research, exploration, and parallel analysis to subagents
- For complex problems, throw more compute at it via subagents
- One task per subagent for focused execution
- Use **Haiku** (`model: "haiku"`) for research, exploration, and read-only analysis subagents to conserve usage; reserve Sonnet/Opus for subagents that write or architect code

### 3. Self-Improvement Loop
- After ANY correction from the user: update tasks/lessons.md with the pattern
- Review lessons at session start for relevant project

### 4. Verification Before Done
- Never mark a task complete without proving it works
- Ask yourself: "Would a staff engineer approve this?"
- Run build and lint before committing

### 5. Demand Elegance (Balanced)
- For non-trivial changes: pause and ask "is there a more elegant way?"
- Skip this for simple, obvious fixes — don't over-engineer

### 6. Autonomous Bug Fixing
- When given a bug report: just fix it. Don't ask for hand-holding
- Point at logs, errors, failing tests — then resolve them

## Task Management

1. Plan First: Write plan to tasks/todo.md with checkable items
2. Verify Plan: Check in before starting implementation
3. Track Progress: Mark items complete as you go
4. Explain Changes: High-level summary at each step
5. Document Results: Add review section to tasks/todo.md
6. Capture Lessons: Update tasks/lessons.md after corrections

## Core Principles

- Simplicity First: Make every change as simple as possible. Impact minimal code.
- No Laziness: Find root causes. No temporary fixes. Senior developer standards.
- Minimal Impact: Only touch what's necessary. No side effects with new bugs.

## Git Workflow

- **Never work directly on `main`.** For any new feature, bug fix, or non-trivial change, create a branch first:
```bash
  git checkout -b feature/short-description
```
- **Branch naming:** `feature/`, `fix/`, or `chore/` prefix followed by a short kebab-case description.
- **Commit often** with clear messages. Each commit should represent one logical change.
- **Open a PR when the feature is complete and verified** (build + lint passing, manually tested). Do not merge directly.
- For small, isolated fixes (typos, config tweaks) on a project with no active PRs, working on `main` is acceptable — use judgment.
