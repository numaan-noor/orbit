import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useOrganisations } from "@/features/organisations/organisation-context";
import { supabase } from "@/lib/supabase";
import { ROUTES } from "@orbit/shared";

function makeSlug(value: string) {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);
}

export default function Onboarding() {
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const { memberships, setActiveOrganisationId, refresh } = useOrganisations();
  const navigate = useNavigate();

  async function createOrganisation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (!supabase) {
      setError(
        "Supabase is not configured. Add the project URL and public anon key to apps/web/.env.local.",
      );
      return;
    }
    setSubmitting(true);
    try {
      const { data, error: rpcError } = await supabase.rpc("create_organisation", {
        organisation_name: name.trim(),
        organisation_slug: slug,
      });
      if (rpcError) throw rpcError;
      const created = data as unknown as { id: string };
      setActiveOrganisationId(created.id);
      await refresh();
      navigate(ROUTES.dashboard, { replace: true });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to create your organisation.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="mx-auto max-w-xl px-4 py-12">
      <Card>
        <CardHeader>
          <p className="text-sm font-semibold uppercase tracking-wider text-primary">
            Workspace setup
          </p>
          <CardTitle>
            {memberships.length ? "Create another organisation" : "Create your organisation"}
          </CardTitle>
          <p className="text-sm text-muted-foreground">
            Your organisation is a private workspace. You will be its first owner.
          </p>
        </CardHeader>
        <CardContent>
          <form onSubmit={createOrganisation} className="space-y-5">
            <label className="block space-y-1 text-sm font-medium">
              Organisation name
              <input
                className="h-10 w-full rounded-md border bg-background px-3 font-normal"
                autoComplete="organization"
                minLength={2}
                maxLength={120}
                required
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                  if (!slugEdited) setSlug(makeSlug(event.target.value));
                }}
                placeholder="e.g. Kashmir Horizons"
              />
            </label>
            <label className="block space-y-1 text-sm font-medium">
              Workspace URL
              <span className="flex h-10 items-center rounded-md border bg-background px-3 text-sm font-normal">
                <span className="text-muted-foreground">orbit.app/</span>
                <input
                  className="min-w-0 flex-1 bg-transparent outline-none"
                  autoCapitalize="none"
                  autoCorrect="off"
                  minLength={2}
                  maxLength={60}
                  pattern="[a-z0-9]+(-[a-z0-9]+)*"
                  required
                  value={slug}
                  onChange={(event) => {
                    setSlugEdited(true);
                    setSlug(event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""));
                  }}
                  aria-label="Workspace URL name"
                />
              </span>
              <span className="block text-xs font-normal text-muted-foreground">
                Lowercase letters, numbers and single hyphens.
              </span>
            </label>
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <Button type="submit" disabled={submitting}>
              {submitting ? "Creating workspace…" : "Create workspace"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </section>
  );
}
