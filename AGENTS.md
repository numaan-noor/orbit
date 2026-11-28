# Guidance for coding agents (Codex)

## Current state

The foundation includes Supabase email sign-up/sign-in, protected app and onboarding routes, organisation creation through a database RPC, membership-based workspace switching, separate platform memberships, audit events, and tenant RLS. ORBIT Travel supports tenant-scoped enquiries and quotation drafts. ORBIT CRM includes leads, contacts, accounts, opportunities, configurable pipelines and validated tenant-level custom fields, product/service catalogue, deal line items, versioned CRM quotations with print-to-PDF and accepted-quote sales orders, activities and a day/week/month calendar, support cases, campaign attribution and metrics, date-filtered reports with CSV export, lead and contact CSV import/export, database-enforced contact duplicate prevention, in-app assignment and deal-stage notifications, indexed role-scoped global search, CRM role assignment, tenant-owned teams, rule-based sales territories, team-scoped lead, account, contact and opportunity access and reporting, and a tenant-scoped workflow rule engine with run history and error capture. Record-change automations run from PostgreSQL triggers; overdue-task rules require a trusted scheduler to call `crm_process_overdue_automations` on a recurring schedule. Sending CRM quotations is unavailable until an outbound delivery provider is configured. `supabase/tests/organisation_rls.test.sql` checks isolation across two organisations for platform, Travel, and CRM records. Run these SQL checks against a local Supabase database before deploying migrations. Platform memberships must be provisioned by a trusted database operator.

Account records support tenant-safe parent-company relationships; `crm_accounts.parent_account_id` is protected by a same-organisation foreign key and a cycle-checking trigger.

## Rules

- Tenant isolation is enforced in the database (RLS) and server code, never only in the UI. Every tenant-owned table needs an organisation ownership column, RLS enabled, and explicit cross-tenant tests.
- Never trust a client-supplied organisation ID without server-side authorisation. Never use user-editable metadata as the source of privileged roles.
- Keep platform administrators and business administrators in separate security domains. Application membership is separate from platform membership.
- Service-role key: server and Edge Functions only, never `VITE_*`, never in the frontend.
- Schema changes only via `supabase/migrations/`. Do not write placeholder RLS policies that are permissive.
- Do not hardcode plan names, prices or entitlements; they are configuration data.
- No microservices, Redis or paid infrastructure without documented need and explicit approval. Do not change the approved stack.
- Do not fake auth or pretend Supabase is connected. `src/lib/supabase.ts` returns `null` when unconfigured.

## Conventions

- Features live in `apps/web/src/features/<app>/`; shared UI in `components/ui`.
- Routes are lazy-loaded and registered in `src/app/router.tsx`; shared paths live in `packages/shared`.
- UI primitives follow shadcn conventions (`components.json` is present). The shadcn CLI could not be run when this was scaffolded, so only `button` and `card` exist, hand-written. Add more with `pnpm dlx shadcn@latest add <component>` from `apps/web`.
- Supabase CLI generated `config.jsonc` (not `config.toml`). Its `api.auto_expose_new_tables` option is left at the default; consider setting it to `false` so new tables need explicit GRANTs.
- Before finishing a change run: `pnpm typecheck && pnpm lint && pnpm test && pnpm build`.
