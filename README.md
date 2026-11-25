# ORBIT

**One world. Every business.** — by Codestack Software Solutions

ORBIT is a platform of independent, industry-specific business applications on shared infrastructure. The first application is **ORBIT Travel**. The current increment connects Supabase email authentication, private organisation workspaces, membership-based switching, and the platform security foundation. Travel operations and subscriptions are not implemented yet.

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
3. Apply the migration with `supabase db push` (or `supabase db reset` for a local development database). The migration creates the organisation and platform membership tables, audit log, RLS policies, and the `create_organisation` RPC.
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
