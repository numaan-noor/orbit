# ORBIT

**One world. Every business.** — by Codestack Software Solutions

ORBIT is a platform of independent, industry-specific business applications on shared infrastructure. Its current applications are **ORBIT Travel** and **ORBIT CRM**. The repository includes Supabase email authentication, private organisation workspaces, membership switching, tenant-scoped travel enquiries and quotations, and CRM leads, contacts, accounts, opportunities, configurable pipelines and custom field definitions, product/service line items, versioned quotations with print-to-PDF, accepted-quote sales orders, activities, a day/week/month CRM calendar, support cases, campaigns, campaign attribution, date-filtered reporting with CSV export, lead and contact CSV import/export, tenant-scoped contact duplicate prevention, in-app assignment and deal-stage notifications, indexed global CRM search, sales teams, team-level access to leads, accounts, contacts and opportunities, rule-based sales territory routing, and database-driven workflow automation with execution history. Record-change rules run from PostgreSQL triggers; overdue-task rules can be invoked by a CRM administrator and need a trusted Supabase scheduler for recurring execution. CRM permissions and tenant isolation are enforced in PostgreSQL. Additional CRM modules and subscription billing remain in development.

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

Set in `apps/web/.env.local` (never committed):

| Variable                 | Notes                            |
| ------------------------ | -------------------------------- |
| `VITE_SUPABASE_URL`      | Project URL from Supabase        |
| `VITE_SUPABASE_ANON_KEY` | Public anon/publishable key only |

Without them the app still runs and states that the backend is not configured. **Never** put the service-role key in any `VITE_*` variable or in frontend code.

## Supabase setup (still to do)

1. Create a Supabase project (Free is fine for development) and copy its URL and anon key into `.env.local`.
2. Install the Supabase CLI and Docker, then `supabase start` for a local stack, or `supabase link` for a hosted project.
3. Apply the migrations with `supabase db push` (or `supabase db reset` for a local development database). They create organisation and platform membership tables, application activation, travel and CRM records, audit events, tenant RLS policies, and database RPCs for organisation creation, Travel quotations, CRM quotations and sales orders, lead conversion, CRM dashboards, campaign metrics, transactional sales pricing and automation dispatch. CRM quotation delivery is disabled until an email or document delivery provider is configured.
4. Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` to `apps/web/.env.local`, then run `pnpm dev`. Sign-up and sign-in use Supabase Auth; organisation creation is performed by the authenticated database function.
5. Platform administrators must be provisioned by a trusted database operator in `public.platform_memberships`. Organisation owners cannot grant platform roles.
6. Run the tenant isolation SQL checks with `supabase test db` after starting the local Supabase stack.

## Hosting the static frontend (Hostinger)

Upload the contents of `apps/web/dist` to the site root. `public/.htaccess` provides the single-page-app fallback on Apache. The backend is Supabase, not Hostinger.

## Layout

```
apps/web          React app (routes, layouts, features/*, components/ui)
packages/shared   Brand constants and route paths shared across the repo
supabase          config.jsonc, migrations/, functions/, seed.sql
tests/e2e         Playwright tests
```
