# ORBIT

**One world. Every business.** — by Codestack Software Solutions

ORBIT is a platform of independent, industry-specific business applications on shared infrastructure. Its current applications are **ORBIT Travel** and **ORBIT CRM**. The repository includes Supabase email authentication, private organisation workspaces, membership switching, invitations and role management, configurable platform subscription plans and entitlements, application catalogue activation controls, platform and tenant audit trails, tenant-scoped travel enquiries, quotations (with admin-only cost confidentiality), customers, suppliers, bookings with enforced lifecycle transitions and payment ledgers, and CRM leads, contacts, accounts, opportunities, configurable pipelines and custom field definitions, product/service line items, versioned quotations with print-to-PDF, accepted-quote sales orders, activities, a day/week/month CRM calendar, support cases, campaigns, campaign attribution, date-filtered reporting with CSV export, lead and contact CSV import/export, tenant-scoped contact duplicate prevention, in-app assignment and deal-stage notifications, indexed global CRM search, sales teams, team-level access to leads, accounts, contacts and opportunities, rule-based sales territory routing, and database-driven workflow automation with execution history. Record-change rules run from PostgreSQL triggers; overdue-task rules run every 15 minutes through pg_cron. Permissions, entitlements, and tenant isolation are enforced in PostgreSQL. External email delivery and live payment gateway integration require provider configuration.

## Stack

React, TypeScript, Vite, Tailwind CSS v4, shadcn/ui-style components, React Router, TanStack Query, React Hook Form, Zod, Lucide. Backend: Supabase (Postgres, Auth, RLS, Storage, Edge Functions). Tooling: pnpm, ESLint, Prettier, Vitest, Playwright.

## Getting started

Requirements: Node 20+, pnpm 10+.

```bash
pnpm install
cp .env.example apps/web/.env.local   # then fill in values (optional for the shell)
pnpm dev                               # http://localhost:5173
```

| Command                                              | Purpose                                                                        |
| ---------------------------------------------------- | ------------------------------------------------------------------------------ |
| `pnpm dev`                                           | Start the web app                                                              |
| `pnpm build`                                         | Typecheck and build to `apps/web/dist`                                         |
| `pnpm typecheck` / `pnpm lint` / `pnpm format:check` | Static checks                                                                  |
| `pnpm test`                                          | Unit tests (Vitest)                                                            |
| `pnpm test:e2e`                                      | Playwright smoke test (run `pnpm exec playwright install chromium` once first) |

## Environment variables

Set in repo-root `.env.local` or `apps/web/.env.local` (never committed):

| Variable                 | Notes                            |
| ------------------------ | -------------------------------- |
| `VITE_SUPABASE_URL`      | Project URL from Supabase        |
| `VITE_SUPABASE_ANON_KEY` | Public anon/publishable key only |

Without them the app still runs and states that the backend is not configured. **Never** put the service-role key in any `VITE_*` variable or in frontend code.

## Supabase setup (no-Docker hosted workflow)

1. Link your hosted non-production development project with `supabase link --project-ref <project-ref>` (never run test suites or reset commands against shared/development or production data).
2. To verify schema changes and the 290-assertion pgTAP suite (`supabase/tests/organisation_rls.test.sql`) without Docker, provision a separate **disposable hosted Supabase PostgreSQL 17 test project**, link to it, and push the 47 migrations with `supabase db push`. Install pgTAP persistently once in that disposable project with `create extension if not exists pgtap with schema extensions;` (for example, in the Supabase SQL Editor), then run `supabase db query --remote -f supabase/tests/organisation_rls.test.sql`. The test file wraps its assertions in a transaction and rolls test data back.
3. Edge Functions deploy without Docker via `supabase functions deploy --use-api`. Per `supabase/config.jsonc`, `crm-quote-delivery` and `crm-ticket-response` require user JWT verification (`verify_jwt: true`), while `crm-overdue-automations` disables gateway JWT verification (`verify_jwt: false`) and validates callers with `x-cron-secret` against `CRM_AUTOMATION_CRON_SECRET`.
4. Overdue CRM task/reminder automations run every 15 minutes in PostgreSQL via `pg_cron` (`orbit-crm-overdue-automations` -> `private.run_scheduled_overdue_crm_automations()` -> `public.crm_process_all_overdue_automations()`). If calling `crm-overdue-automations` from an external scheduler, configure `CRM_AUTOMATION_CRON_SECRET` via `supabase secrets set`.
5. CRM quotation and ticket email delivery remain disabled (`not_sent`) until `CRM_EMAIL_PROVIDER=resend`, `RESEND_API_KEY`, and `CRM_EMAIL_FROM` are set via `supabase secrets set`.
6. Platform administrators must be provisioned by a trusted database operator in `public.platform_memberships`. Organisation owners cannot grant platform roles.

## Hosting the static frontend (Hostinger)

Upload the contents of `apps/web/dist` to the site root. `public/.htaccess` provides the single-page-app fallback on Apache. The backend is Supabase, not Hostinger.

## Layout

```
apps/web          React app (routes, layouts, features/*, components/ui)
packages/shared   Brand constants and route paths shared across the repo
supabase          config.jsonc, migrations/, functions/, seed.sql
tests/e2e         Playwright tests
```
