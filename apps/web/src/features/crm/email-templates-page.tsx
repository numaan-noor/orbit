import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FileText, Plus, Power } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ModalDialog } from "@/components/ui/dialog";
import { ErrorState, LoadingState } from "@/components/page-state";
import { useAuth } from "@/features/auth/auth-context";
import { useCrmMembershipRole } from "@/features/crm/crm-queries";
import {
  renderCrmEmailTemplate,
  unsupportedCrmEmailTemplateVariables,
} from "@/features/crm/email-templates";
import { useOrganisations } from "@/features/organisations/organisation-context";
import { supabase } from "@/lib/supabase";

type EmailTemplate = {
  id: string;
  name: string;
  subject: string;
  body: string;
  is_active: boolean;
  updated_at: string;
};
type Form = { name: string; subject: string; body: string };
const emptyForm: Form = { name: "", subject: "", body: "" };
const field = "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm";
const sample = {
  first_name: "Asha",
  last_name: "Khan",
  email: "asha@example.com",
  company: "Northstar Travel",
  job_title: "Operations Manager",
  account_name: "Northstar Travel",
};

export default function EmailTemplatesPage() {
  const { activeOrganisation, memberships } = useOrganisations();
  const { user } = useAuth();
  const orgId = activeOrganisation?.id;
  const role = useCrmMembershipRole(orgId, user?.id);
  const memberRole = memberships.find((membership) => membership.organisation_id === orgId)?.role;
  const canManage =
    ["owner", "admin"].includes(memberRole ?? "") ||
    ["crm_admin", "sales_manager", "marketing_manager"].includes(role.data ?? "");
  const cache = useQueryClient();
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<Form>(emptyForm);
  const [errorText, setErrorText] = useState("");
  const [saving, setSaving] = useState(false);
  const templates = useQuery({
    queryKey: ["crm-email-templates", orgId],
    enabled: Boolean(orgId && supabase),
    queryFn: async () => {
      if (!supabase || !orgId) throw new Error("Supabase is not configured.");
      const { data, error } = await supabase
        .from("crm_email_templates")
        .select("id,name,subject,body,is_active,updated_at")
        .eq("organisation_id", orgId)
        .order("name");
      if (error) throw error;
      return (data ?? []) as EmailTemplate[];
    },
  });

  function beginCreate() {
    setEditingId(null);
    setForm(emptyForm);
    setErrorText("");
    setOpen(true);
  }
  function beginEdit(template: EmailTemplate) {
    setEditingId(template.id);
    setForm({ name: template.name, subject: template.subject, body: template.body });
    setErrorText("");
    setOpen(true);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !orgId || !user) return;
    const unsupported = unsupportedCrmEmailTemplateVariables(form.subject + "\n" + form.body);
    if (unsupported.length) {
      setErrorText(
        "Unsupported template variable" +
          (unsupported.length > 1 ? "s" : "") +
          ": " +
          unsupported.map((item) => "{{" + item + "}}").join(", "),
      );
      return;
    }
    setSaving(true);
    setErrorText("");
    const values = { name: form.name.trim(), subject: form.subject.trim(), body: form.body.trim() };
    const request = editingId
      ? supabase
          .from("crm_email_templates")
          .update(values)
          .eq("organisation_id", orgId)
          .eq("id", editingId)
      : supabase
          .from("crm_email_templates")
          .insert({ ...values, organisation_id: orgId, created_by: user.id });
    const { error } = await request;
    if (error) setErrorText(error.message);
    else {
      setOpen(false);
      setForm(emptyForm);
      setEditingId(null);
      await cache.invalidateQueries({ queryKey: ["crm-email-templates", orgId] });
    }
    setSaving(false);
  }

  async function toggle(template: EmailTemplate) {
    if (!supabase || !orgId) return;
    const { error } = await supabase
      .from("crm_email_templates")
      .update({ is_active: !template.is_active })
      .eq("organisation_id", orgId)
      .eq("id", template.id);
    if (error) setErrorText(error.message);
    else await cache.invalidateQueries({ queryKey: ["crm-email-templates", orgId] });
  }

  if (templates.isLoading || role.isLoading)
    return <LoadingState label="Loading email templates" />;
  if (templates.error || role.error)
    return (
      <ErrorState
        title="Email templates could not be loaded"
        message={(templates.error ?? role.error)?.message}
        onRetry={() => {
          void templates.refetch();
          void role.refetch();
        }}
      />
    );
  const rows = templates.data ?? [];
  const previewSubject = renderCrmEmailTemplate(form.subject, sample);
  const previewBody = renderCrmEmailTemplate(form.body, sample);

  return (
    <main className="mx-auto max-w-6xl space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[.16em] text-violet-700">
            ORBIT CRM
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight">Email templates</h1>
          <p className="mt-2 text-sm text-slate-500">
            Create reusable, plain text messages for CRM email activity logs.
          </p>
        </div>
        {canManage && (
          <Button onClick={beginCreate}>
            <Plus className="mr-2 size-4" />
            New template
          </Button>
        )}
      </header>
      <div
        role="status"
        className="rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900"
      >
        Templates help prepare and log emails. Saving an email activity records it in CRM; it does
        not send an email. Configure an outbound email provider before enabling delivery.
      </div>
      {errorText && !open && (
        <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">
          {errorText}
        </p>
      )}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <header className="border-b p-5">
          <h2 className="font-semibold">Organisation templates</h2>
          <p className="mt-1 text-sm text-slate-500">
            Supported variables: {"{{first_name}}"}, {"{{last_name}}"}, {"{{email}}"},{" "}
            {"{{company}}"}, {"{{job_title}}"}, {"{{account_name}}"}
          </p>
        </header>
        {rows.length ? (
          <div className="divide-y divide-slate-100">
            {rows.map((template) => (
              <article key={template.id} className="flex flex-wrap items-start gap-4 p-5">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-violet-50 text-violet-700">
                  <FileText className="size-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-semibold">{template.name}</h3>
                    <span
                      className={
                        "rounded-full px-2.5 py-1 text-xs " +
                        (template.is_active
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-slate-100 text-slate-500")
                      }
                    >
                      {template.is_active ? "Active" : "Archived"}
                    </span>
                  </div>
                  <p className="mt-2 text-sm font-medium text-slate-700">
                    {renderCrmEmailTemplate(template.subject, sample)}
                  </p>
                  <p className="mt-1 whitespace-pre-wrap text-sm text-slate-500">
                    {renderCrmEmailTemplate(template.body, sample)}
                  </p>
                </div>
                {canManage && (
                  <div className="flex gap-2">
                    <Button variant="outline" onClick={() => beginEdit(template)}>
                      Edit
                    </Button>
                    <Button variant="outline" onClick={() => void toggle(template)}>
                      <Power className="mr-2 size-4" />
                      {template.is_active ? "Archive" : "Activate"}
                    </Button>
                  </div>
                )}
              </article>
            ))}
          </div>
        ) : (
          <div className="p-12 text-center">
            <FileText className="mx-auto mb-3 size-8 text-violet-700" />
            <h3 className="font-medium">No templates yet</h3>
            <p className="mt-1 text-sm text-slate-500">
              Create one to reuse wording in email activity logs.
            </p>
          </div>
        )}
      </section>
      <ModalDialog
        open={open}
        onClose={() => setOpen(false)}
        labelledBy="template-title"
        className="max-w-4xl"
      >
        <form onSubmit={(event) => void save(event)} className="space-y-4">
          <div>
            <h2 id="template-title" className="text-xl font-semibold">
              {editingId ? "Edit email template" : "Create email template"}
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Text only. Variables are substituted when using a template for an email activity.
            </p>
          </div>
          <label className="block text-sm font-medium">
            Template name
            <input
              required
              minLength={2}
              maxLength={100}
              className={field + " mt-1"}
              value={form.name}
              onChange={(event) => setForm({ ...form, name: event.target.value })}
            />
          </label>
          <label className="block text-sm font-medium">
            Subject
            <input
              required
              maxLength={180}
              className={field + " mt-1"}
              value={form.subject}
              onChange={(event) => setForm({ ...form, subject: event.target.value })}
            />
          </label>
          <label className="block text-sm font-medium">
            Message
            <textarea
              required
              maxLength={20000}
              rows={8}
              className="mt-1 w-full rounded-lg border border-slate-200 p-3 text-sm"
              value={form.body}
              onChange={(event) => setForm({ ...form, body: event.target.value })}
            />
          </label>
          <section className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Preview · Asha Khan
            </h3>
            <p className="mt-3 font-medium">{previewSubject || "Subject preview"}</p>
            <p className="mt-2 whitespace-pre-wrap text-sm text-slate-600">
              {previewBody || "Message preview"}
            </p>
          </section>
          {errorText && (
            <p role="alert" className="text-sm text-rose-700">
              {errorText}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button disabled={saving}>{saving ? "Saving…" : "Save template"}</Button>
          </div>
        </form>
      </ModalDialog>
    </main>
  );
}
