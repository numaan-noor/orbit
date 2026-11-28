import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Braces, Plus, Power } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ErrorState, LoadingState } from "@/components/page-state";
import { useAuth } from "@/features/auth/auth-context";
import { useCrmMembershipRole } from "@/features/crm/crm-queries";
import { useOrganisations } from "@/features/organisations/organisation-context";
import type { CrmCustomField } from "@/features/crm/custom-fields";
import { supabase } from "@/lib/supabase";

type Entity = CrmCustomField["entity_type"];
const entities: Entity[] = ["lead", "contact", "account", "opportunity"];
const initial = {
  entity_type: "lead" as Entity,
  field_key: "",
  label: "",
  field_type: "text" as CrmCustomField["field_type"],
  is_required: false,
  options: "",
};
const input = "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm";

export default function CustomFieldsPage() {
  const { activeOrganisation, memberships } = useOrganisations();
  const { user } = useAuth();
  const orgId = activeOrganisation?.id;
  const role = useCrmMembershipRole(orgId, user?.id);
  const cache = useQueryClient();
  const [form, setForm] = useState(initial);
  const [open, setOpen] = useState(false);
  const [errorText, setErrorText] = useState("");
  const [saving, setSaving] = useState(false);
  const canManage =
    role.data === "crm_admin" ||
    memberships.some(
      (membership) =>
        membership.organisation_id === orgId && ["owner", "admin"].includes(membership.role),
    );
  const fields = useQuery({
    queryKey: ["crm-custom-field-definitions", orgId],
    enabled: Boolean(orgId && supabase),
    queryFn: async () => {
      if (!supabase || !orgId) throw new Error("Supabase is not configured.");
      const { data, error } = await supabase
        .from("crm_custom_field_definitions")
        .select("*")
        .eq("organisation_id", orgId)
        .order("entity_type")
        .order("position")
        .order("created_at");
      if (error) throw error;
      return (data ?? []) as CrmCustomField[];
    },
  });
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !orgId || !user) return;
    const key = form.field_key.trim().toLowerCase();
    if (!/^[a-z][a-z0-9_]{1,39}$/.test(key)) {
      setErrorText(
        "Use a stable key of 2–40 lowercase letters, numbers or underscores, beginning with a letter.",
      );
      return;
    }
    const options =
      form.field_type === "select"
        ? form.options
            .split("\n")
            .map((value) => value.trim())
            .filter(Boolean)
        : [];
    if (
      form.field_type === "select" &&
      (options.length < 1 || options.length > 30 || new Set(options).size !== options.length)
    ) {
      setErrorText("Select fields need 1–30 unique options, one per line.");
      return;
    }
    setSaving(true);
    setErrorText("");
    const position = (fields.data ?? []).filter(
      (field) => field.entity_type === form.entity_type,
    ).length;
    const { error } = await supabase.from("crm_custom_field_definitions").insert({
      organisation_id: orgId,
      entity_type: form.entity_type,
      field_key: key,
      label: form.label.trim(),
      field_type: form.field_type,
      is_required: form.is_required,
      options,
      position,
      created_by: user.id,
    });
    if (error) setErrorText(error.message);
    else {
      setOpen(false);
      setForm(initial);
      await cache.invalidateQueries({ queryKey: ["crm-custom-field-definitions", orgId] });
      await cache.invalidateQueries({ queryKey: ["crm-custom-fields", orgId, form.entity_type] });
    }
    setSaving(false);
  }
  async function toggle(field: CrmCustomField) {
    if (!supabase || !orgId) return;
    const { error } = await supabase
      .from("crm_custom_field_definitions")
      .update({ is_active: !field.is_active })
      .eq("organisation_id", orgId)
      .eq("id", field.id);
    if (error) setErrorText(error.message);
    else
      await Promise.all([
        cache.invalidateQueries({ queryKey: ["crm-custom-field-definitions", orgId] }),
        cache.invalidateQueries({ queryKey: ["crm-custom-fields", orgId, field.entity_type] }),
      ]);
  }
  if (!supabase)
    return (
      <ErrorState
        title="Supabase is not configured"
        message="Configure Supabase to manage CRM custom fields."
      />
    );
  if (fields.isLoading || role.isLoading)
    return <LoadingState label="Loading CRM field settings" />;
  if (fields.error)
    return (
      <ErrorState
        title="Custom field settings could not be loaded"
        message={fields.error.message}
        onRetry={() => void fields.refetch()}
      />
    );
  return (
    <main className="mx-auto max-w-5xl space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[.16em] text-violet-700">
            ORBIT CRM SETTINGS
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight">Custom fields</h1>
          <p className="mt-2 text-sm text-slate-500">
            Add validated organisation-specific fields to leads, contacts, accounts and
            opportunities.
          </p>
        </div>
        {canManage && (
          <Button
            onClick={() => {
              setErrorText("");
              setOpen(true);
            }}
          >
            <Plus className="mr-2 size-4" />
            New field
          </Button>
        )}
      </header>
      {!canManage && (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          Only organisation administrators and CRM administrators can change custom field
          definitions.
        </p>
      )}
      {errorText && !open && (
        <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">
          {errorText}
        </p>
      )}
      {open && (
        <form
          onSubmit={(event) => void create(event)}
          className="grid gap-4 rounded-2xl border border-violet-200 bg-white p-5 sm:grid-cols-2"
        >
          <h2 className="font-semibold sm:col-span-2">Create custom field</h2>
          <label className="grid gap-1 text-sm font-medium">
            Record type
            <select
              required
              className={input}
              value={form.entity_type}
              onChange={(event) => setForm({ ...form, entity_type: event.target.value as Entity })}
            >
              {entities.map((entity) => (
                <option key={entity} value={entity}>
                  {entity[0].toUpperCase() + entity.slice(1)}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-sm font-medium">
            Field key
            <input
              required
              minLength={2}
              maxLength={40}
              pattern="[a-z][a-z0-9_]{1,39}"
              className={input}
              placeholder="lead_region"
              value={form.field_key}
              onChange={(event) =>
                setForm({
                  ...form,
                  field_key: event.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ""),
                })
              }
            />
            <span className="text-xs font-normal text-slate-500">
              Stable key used in stored JSON. It cannot be renamed later.
            </span>
          </label>
          <label className="grid gap-1 text-sm font-medium">
            Label
            <input
              required
              minLength={2}
              maxLength={80}
              className={input}
              value={form.label}
              onChange={(event) => setForm({ ...form, label: event.target.value })}
            />
          </label>
          <label className="grid gap-1 text-sm font-medium">
            Field type
            <select
              className={input}
              value={form.field_type}
              onChange={(event) =>
                setForm({ ...form, field_type: event.target.value as CrmCustomField["field_type"] })
              }
            >
              {["text", "number", "date", "boolean", "select"].map((type) => (
                <option key={type}>{type}</option>
              ))}
            </select>
          </label>
          {form.field_type === "select" && (
            <label className="grid gap-1 text-sm font-medium sm:col-span-2">
              Options
              <textarea
                required
                rows={4}
                className="rounded-lg border border-slate-200 p-3 text-sm"
                placeholder={"Domestic\nInternational"}
                value={form.options}
                onChange={(event) => setForm({ ...form, options: event.target.value })}
              />
              <span className="text-xs font-normal text-slate-500">
                One unique option per line, up to 30.
              </span>
            </label>
          )}
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <input
              type="checkbox"
              checked={form.is_required}
              onChange={(event) => setForm({ ...form, is_required: event.target.checked })}
            />
            Required when saving a record
          </label>
          {errorText && (
            <p role="alert" className="text-sm text-rose-700 sm:col-span-2">
              {errorText}
            </p>
          )}
          <div className="flex justify-end gap-2 sm:col-span-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button disabled={saving}>{saving ? "Creating…" : "Create field"}</Button>
          </div>
        </form>
      )}
      {entities.map((entity) => {
        const entityFields = (fields.data ?? []).filter((field) => field.entity_type === entity);
        return (
          <section
            key={entity}
            className="overflow-hidden rounded-2xl border border-slate-200 bg-white"
          >
            <header className="border-b p-5">
              <h2 className="font-semibold capitalize">{entity} fields</h2>
              <p className="mt-1 text-xs text-slate-500">
                {entityFields.filter((field) => field.is_active).length} active · values are stored
                and validated with each {entity}
              </p>
            </header>
            {entityFields.length ? (
              <div className="divide-y">
                {entityFields.map((field) => (
                  <div key={field.id} className="flex flex-wrap items-center gap-3 p-4">
                    <span className="grid size-9 place-items-center rounded-lg bg-violet-50 text-violet-700">
                      <Braces className="size-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">
                        {field.label}
                        {field.is_required && (
                          <span className="ml-2 text-xs text-rose-600">Required</span>
                        )}
                      </span>
                      <span className="mt-1 block text-xs text-slate-500">
                        {field.field_key} · {field.field_type}
                        {field.field_type === "select"
                          ? ` · ${(field.options as string[]).join(", ")}`
                          : ""}
                      </span>
                    </span>
                    <span
                      className={`rounded-full px-2.5 py-1 text-xs ${field.is_active ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}
                    >
                      {field.is_active ? "Active" : "Inactive"}
                    </span>
                    {canManage && (
                      <Button
                        type="button"
                        variant="outline"
                        aria-label={`${field.is_active ? "Deactivate" : "Activate"} ${field.label}`}
                        onClick={() => void toggle(field)}
                      >
                        <Power className="mr-2 size-4" />
                        {field.is_active ? "Deactivate" : "Activate"}
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <p className="p-6 text-sm text-slate-500">No custom fields for {entity}s yet.</p>
            )}
          </section>
        );
      })}
    </main>
  );
}
