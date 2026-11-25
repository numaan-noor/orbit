# Guidance for coding agents (Codex)

## Current state

The Phase 1 foundation now includes Supabase email sign-up/sign-in, protected app and onboarding routes, organisation creation through a database RPC, membership-based workspace switching, separate platform memberships, audit events, and tenant RLS. `supabase/tests/organisation_rls.test.sql` checks visibility across two organisations. No subscriptions or Travel operations are implemented yet. Platform memberships must be provisioned by a trusted database operator.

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
