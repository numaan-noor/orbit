import { useEffect, useState, type FormEvent } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useOrganisations } from "@/features/organisations/organisation-context";
import { supabase } from "@/lib/supabase";

function makeSlug(value: string) {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);
}

export default function OrganisationSettings() {
  const { activeOrganisation, memberships, refresh } = useOrganisations();
  const membership = memberships.find(
    ({ organisation_id }) => organisation_id === activeOrganisation?.id,
  );
  const canManage = membership?.role === "owner" || membership?.role === "admin";
  const [name, setName] = useState(activeOrganisation?.name ?? "");
  const [slug, setSlug] = useState(activeOrganisation?.slug ?? "");
  const [slugEdited, setSlugEdited] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    setName(activeOrganisation?.name ?? "");
    setSlug(activeOrganisation?.slug ?? "");
    setSlugEdited(false);
  }, [activeOrganisation]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSuccess(null);
    if (!supabase || !activeOrganisation) {
      setError("Supabase is not configured.");
      return;
    }
    setSubmitting(true);
    try {
      const { error: updateError } = await supabase.rpc("update_organisation_details", {
        target_organisation_id: activeOrganisation.id,
        organisation_name: name.trim(),
        organisation_slug: slug,
      });
      if (updateError) throw updateError;
      await refresh();
      setSuccess("Organisation details updated.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to save organisation details.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto max-w-3xl">
      <p className="mb-2 text-xs font-medium tracking-widest text-violet-700">WORKSPACE SETTINGS</p>
      <h1 className="text-[28px] font-semibold">Organisation</h1>
      <p className="mb-7 mt-2 text-sm text-slate-600">
        Manage your organisation profile and workspace identity.
      </p>
      <Card className="rounded-xl border-[#e6e8ef]">
        <CardHeader className="p-6 pb-3">
          <CardTitle>Organisation profile</CardTitle>
          <p className="text-sm text-slate-500">
            Changes are visible to everyone in this workspace.
          </p>
        </CardHeader>
        <CardContent className="p-6 pt-2">
          <form className="space-y-5" onSubmit={save}>
            <label className="block space-y-2 text-sm font-medium text-slate-700">
              Organisation name
              <input
                className="h-11 w-full rounded-lg border border-[#e1e4ec] bg-white px-3 text-sm outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-100 disabled:bg-slate-50"
                minLength={2}
                maxLength={120}
                required
                disabled={!canManage}
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                  if (!slugEdited) setSlug(makeSlug(event.target.value));
                }}
              />
            </label>
            <label className="block space-y-2 text-sm font-medium text-slate-700">
              Workspace URL
              <span className="flex h-11 items-center rounded-lg border border-[#e1e4ec] bg-white px-3 text-sm">
                <span className="text-slate-400">orbit.app/</span>
                <input
                  className="min-w-0 flex-1 bg-transparent outline-none disabled:text-slate-500"
                  minLength={2}
                  maxLength={60}
                  pattern="[a-z0-9]+(-[a-z0-9]+)*"
                  required
                  disabled={!canManage}
                  value={slug}
                  aria-label="Workspace URL name"
                  onChange={(event) => {
                    setSlugEdited(true);
                    setSlug(event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""));
                  }}
                />
              </span>
              <span className="block text-xs font-normal text-slate-500">
                Lowercase letters, numbers and single hyphens.
              </span>
            </label>
            <div className="rounded-lg bg-slate-50 p-4 text-sm">
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Your access
              </p>
              <p className="mt-1 capitalize font-medium text-slate-800">
                {membership?.role ?? "Member"}
              </p>
            </div>
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            {success && (
              <p role="status" className="text-sm text-emerald-700">
                {success}
              </p>
            )}
            {canManage ? (
              <Button
                type="submit"
                disabled={
                  submitting ||
                  (name === activeOrganisation?.name && slug === activeOrganisation?.slug)
                }
              >
                {submitting ? "Saving…" : "Save changes"}
              </Button>
            ) : (
              <p className="text-sm text-slate-500">
                Ask an organisation administrator to edit these details.
              </p>
            )}
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
