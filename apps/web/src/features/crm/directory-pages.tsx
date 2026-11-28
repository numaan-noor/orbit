import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BriefcaseBusiness,
  Clock3,
  Download,
  Plus,
  Search,
  Upload,
  UsersRound,
} from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { ModalDialog } from "@/components/ui/dialog";
import { ErrorState, LoadingState } from "@/components/page-state";
import { useAuth } from "@/features/auth/auth-context";
import { useCrmMembershipRole, useCrmPagedDirectory } from "@/features/crm/crm-queries";
import { useOrganisations } from "@/features/organisations/organisation-context";
import { supabase } from "@/lib/supabase";
import {
  CustomFieldsEditor,
  normalizeCustomFieldValues,
  useCrmCustomFields,
  type CustomFieldValues,
} from "@/features/crm/custom-fields";
import { downloadCsv, parseCsv } from "@/features/crm/csv";
import { RecordAttachments } from "@/features/crm/record-attachments";

type Contact = {
  id: string;
  first_name: string;
  last_name: string;
  job_title: string | null;
  department: string | null;
  email: string | null;
  phone: string | null;
  alternate_phone: string | null;
  account_id: string | null;
  crm_accounts: { name: string } | null;
  communication_preference: string;
  opted_out: boolean;
  country: string | null;
  state: string | null;
  city: string | null;
  address: string | null;
  tags: string[];
  notes: string;
  custom_fields: CustomFieldValues;
  created_at: string;
};
type Account = {
  id: string;
  name: string;
  legal_name: string | null;
  industry: string | null;
  website: string | null;
  company_size: string | null;
  annual_revenue: number | null;
  tax_identifier: string | null;
  parent_account_id: string | null;
  account_type: string;
  status: string;
  city: string | null;
  state: string | null;
  country: string | null;
  address: string | null;
  tags: string[];
  notes: string;
  custom_fields: CustomFieldValues;
  created_at: string;
};

type RelatedHistory = {
  contacts: { id: string; name: string; email: string | null }[];
  leads: { id: string; name: string; status: string }[];
  opportunities: { id: string; title: string; amount: number; currency: string }[];
  activities: {
    id: string;
    activity_type: string;
    subject: string;
    body: string;
    starts_at: string | null;
    due_at: string | null;
    created_at: string;
  }[];
};
async function linkedActivities(
  organisationId: string,
  field: "lead_id" | "contact_id" | "opportunity_id",
  recordIds: string[],
) {
  if (!supabase || !recordIds.length) return [] as RelatedHistory["activities"];
  const { data, error } = await supabase
    .from("crm_activities")
    .select("id,activity_type,subject,body,starts_at,due_at,created_at")
    .eq("organisation_id", organisationId)
    .in(field, recordIds)
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) throw error;
  return (data ?? []) as RelatedHistory["activities"];
}

function RelatedCrmHistory({
  organisationId,
  recordType,
  recordId,
}: {
  organisationId: string;
  recordType: "contact" | "account";
  recordId: string;
}) {
  const related = useQuery({
    queryKey: ["crm-record-history", organisationId, recordType, recordId],
    enabled: Boolean(supabase && organisationId && recordId),
    queryFn: async (): Promise<RelatedHistory> => {
      if (!supabase) throw new Error("Supabase is not configured.");
      if (recordType === "contact") {
        const [leads, opportunities, activities] = await Promise.all([
          supabase
            .from("crm_leads")
            .select("id,first_name,last_name,status")
            .eq("organisation_id", organisationId)
            .eq("converted_contact_id", recordId)
            .order("created_at", { ascending: false })
            .limit(20),
          supabase
            .from("crm_opportunities")
            .select("id,title,amount,currency")
            .eq("organisation_id", organisationId)
            .eq("contact_id", recordId)
            .order("created_at", { ascending: false })
            .limit(20),
          supabase
            .from("crm_activities")
            .select("id,activity_type,subject,body,starts_at,due_at,created_at")
            .eq("organisation_id", organisationId)
            .eq("contact_id", recordId)
            .order("created_at", { ascending: false })
            .limit(30),
        ]);
        if (leads.error) throw leads.error;
        if (opportunities.error) throw opportunities.error;
        if (activities.error) throw activities.error;
        const linked = await Promise.all([
          linkedActivities(
            organisationId,
            "lead_id",
            (leads.data ?? []).map((lead) => lead.id),
          ),
          linkedActivities(
            organisationId,
            "opportunity_id",
            (opportunities.data ?? []).map((deal) => deal.id),
          ),
        ]);
        const timeline = [
          ...new Map(
            [...(activities.data ?? []), ...linked.flat()].map((activity) => [
              activity.id,
              activity,
            ]),
          ).values(),
        ]
          .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
          .slice(0, 30);
        return {
          contacts: [],
          leads: (leads.data ?? []).map((lead) => ({
            id: lead.id,
            name: `${lead.first_name} ${lead.last_name}`,
            status: lead.status,
          })),
          opportunities: (opportunities.data ?? []) as RelatedHistory["opportunities"],
          activities: timeline as RelatedHistory["activities"],
        };
      }
      const [contacts, opportunities, activities] = await Promise.all([
        supabase
          .from("crm_contacts")
          .select("id,first_name,last_name,email")
          .eq("organisation_id", organisationId)
          .eq("account_id", recordId)
          .order("last_name")
          .limit(100),
        supabase
          .from("crm_opportunities")
          .select("id,title,amount,currency")
          .eq("organisation_id", organisationId)
          .eq("account_id", recordId)
          .order("created_at", { ascending: false })
          .limit(30),
        supabase
          .from("crm_activities")
          .select("id,activity_type,subject,body,starts_at,due_at,created_at")
          .eq("organisation_id", organisationId)
          .eq("account_id", recordId)
          .order("created_at", { ascending: false })
          .limit(30),
      ]);
      if (contacts.error) throw contacts.error;
      if (opportunities.error) throw opportunities.error;
      if (activities.error) throw activities.error;
      const linked = await Promise.all([
        linkedActivities(
          organisationId,
          "contact_id",
          (contacts.data ?? []).map((contact) => contact.id),
        ),
        linkedActivities(
          organisationId,
          "opportunity_id",
          (opportunities.data ?? []).map((deal) => deal.id),
        ),
      ]);
      const timeline = [
        ...new Map(
          [...(activities.data ?? []), ...linked.flat()].map((activity) => [activity.id, activity]),
        ).values(),
      ]
        .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
        .slice(0, 30);
      return {
        contacts: (contacts.data ?? []).map((contact) => ({
          id: contact.id,
          name: `${contact.first_name} ${contact.last_name}`,
          email: contact.email,
        })),
        leads: [],
        opportunities: (opportunities.data ?? []) as RelatedHistory["opportunities"],
        activities: timeline as RelatedHistory["activities"],
      };
    },
  });
  if (related.isLoading)
    return (
      <section className="mt-5 rounded-xl border border-slate-200 p-4">
        <h3 className="font-semibold">Related records & history</h3>
        <p className="mt-2 text-sm text-slate-500">Loading related CRM records…</p>
      </section>
    );
  if (related.error)
    return (
      <section className="mt-5 rounded-xl border border-rose-200 bg-rose-50 p-4">
        <h3 className="font-semibold">Related records & history</h3>
        <p role="alert" className="mt-2 text-sm text-rose-800">
          Could not load related records: {related.error.message}
        </p>
        <Button
          type="button"
          variant="outline"
          className="mt-3"
          onClick={() => void related.refetch()}
        >
          Retry
        </Button>
      </section>
    );
  const data = related.data;
  if (!data) return null;
  return (
    <section className="mt-5 rounded-xl border border-slate-200 p-4">
      <div className="flex items-center gap-2">
        <Clock3 className="size-4 text-violet-700" />
        <h3 className="font-semibold">Related records & history</h3>
      </div>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <div>
          <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            {recordType === "contact" ? "Converted lead" : "Contacts"}
          </h4>
          {recordType === "contact" ? (
            data.leads.length ? (
              <ul className="mt-2 space-y-2">
                {data.leads.map((lead) => (
                  <li key={lead.id} className="text-sm">
                    <span className="font-medium">{lead.name}</span>
                    <span className="ml-2 text-xs capitalize text-slate-500">{lead.status}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-slate-500">No converted lead linked.</p>
            )
          ) : data.contacts.length ? (
            <ul className="mt-2 space-y-2">
              {data.contacts.map((contact) => (
                <li key={contact.id} className="text-sm">
                  <span className="font-medium">{contact.name}</span>
                  {contact.email && <span className="ml-2 text-slate-500">{contact.email}</span>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-sm text-slate-500">No contacts linked.</p>
          )}
        </div>
        <div>
          <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Opportunities
          </h4>
          {data.opportunities.length ? (
            <ul className="mt-2 space-y-2">
              {data.opportunities.map((deal) => (
                <li key={deal.id} className="flex justify-between gap-3 text-sm">
                  <span className="font-medium">{deal.title}</span>
                  <span className="whitespace-nowrap text-slate-600">
                    {new Intl.NumberFormat("en-IN", {
                      style: "currency",
                      currency: deal.currency,
                      maximumFractionDigits: 0,
                    }).format(Number(deal.amount))}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-sm text-slate-500">No opportunities linked.</p>
          )}
        </div>
      </div>
      <div className="mt-4 border-t border-slate-100 pt-4">
        <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
          Interaction history
        </h4>
        {data.activities.length ? (
          <ol className="mt-2 divide-y divide-slate-100">
            {data.activities.map((activity) => (
              <li key={activity.id} className="py-2">
                <p className="text-sm font-medium">
                  {activity.subject}
                  <span className="ml-2 text-xs font-normal capitalize text-violet-700">
                    {activity.activity_type.replaceAll("_", " ")}
                  </span>
                </p>
                {activity.body && (
                  <p className="mt-1 line-clamp-2 whitespace-pre-wrap text-xs text-slate-500">
                    {activity.body}
                  </p>
                )}
                <time className="mt-1 block text-xs text-slate-400">
                  {new Intl.DateTimeFormat("en-IN", {
                    dateStyle: "medium",
                    timeStyle: "short",
                  }).format(new Date(activity.starts_at ?? activity.due_at ?? activity.created_at))}
                </time>
              </li>
            ))}
          </ol>
        ) : (
          <p className="mt-2 text-sm text-slate-500">No interactions have been recorded.</p>
        )}
      </div>
    </section>
  );
}

type ContactMethod = {
  id: string;
  method_type: "email" | "phone";
  label: string;
  value: string;
  created_at: string;
};
function ContactMethods({
  organisationId,
  contactId,
  canManage,
  createdBy,
}: {
  organisationId: string;
  contactId: string;
  canManage: boolean;
  createdBy: string;
}) {
  const cache = useQueryClient();
  const methods = useQuery({
    queryKey: ["crm-contact-methods", organisationId, contactId],
    enabled: Boolean(supabase && organisationId && contactId),
    queryFn: async () => {
      if (!supabase) throw new Error("Supabase is not configured.");
      const { data, error } = await supabase
        .from("crm_contact_methods")
        .select("id,method_type,label,value,created_at")
        .eq("organisation_id", organisationId)
        .eq("contact_id", contactId)
        .order("created_at");
      if (error) throw error;
      return (data ?? []) as ContactMethod[];
    },
  });
  const [methodType, setMethodType] = useState<ContactMethod["method_type"]>("email");
  const [label, setLabel] = useState("");
  const [value, setValue] = useState("");
  const [errorText, setErrorText] = useState("");
  const [busy, setBusy] = useState(false);
  async function add() {
    if (!supabase || !createdBy) return;
    setBusy(true);
    setErrorText("");
    const { error } = await supabase.from("crm_contact_methods").insert({
      organisation_id: organisationId,
      contact_id: contactId,
      method_type: methodType,
      label: label.trim(),
      value: methodType === "email" ? value.trim().toLowerCase() : value.trim(),
      created_by: createdBy,
    });
    if (error) setErrorText(error.message);
    else {
      setValue("");
      setLabel("");
      await cache.invalidateQueries({
        queryKey: ["crm-contact-methods", organisationId, contactId],
      });
    }
    setBusy(false);
  }
  async function remove(method: ContactMethod) {
    if (!supabase || !window.confirm(`Remove this ${method.method_type}?`)) return;
    setErrorText("");
    const { error } = await supabase
      .from("crm_contact_methods")
      .delete()
      .eq("organisation_id", organisationId)
      .eq("contact_id", contactId)
      .eq("id", method.id);
    if (error) setErrorText(error.message);
    else
      await cache.invalidateQueries({
        queryKey: ["crm-contact-methods", organisationId, contactId],
      });
  }
  return (
    <section className="mt-5 rounded-xl border border-slate-200 p-4">
      <h3 className="font-semibold">Additional contact methods</h3>
      <p className="mt-1 text-xs text-slate-500">
        Primary email and phone remain in the contact profile. Add other addresses and numbers here.
      </p>
      {methods.isLoading ? (
        <p className="mt-3 text-sm text-slate-500">Loading contact methods…</p>
      ) : methods.error ? (
        <p role="alert" className="mt-3 text-sm text-rose-700">
          Could not load contact methods: {methods.error.message}{" "}
          <button type="button" className="ml-2 underline" onClick={() => void methods.refetch()}>
            Retry
          </button>
        </p>
      ) : methods.data?.length ? (
        <ul className="mt-3 divide-y divide-slate-100">
          {methods.data.map((method) => (
            <li key={method.id} className="flex items-center gap-3 py-2 text-sm">
              <span className="w-16 shrink-0 capitalize text-slate-500">
                {method.label || method.method_type}
              </span>
              <span className="min-w-0 flex-1 break-all">{method.value}</span>
              {canManage && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void remove(method)}
                >
                  Remove
                </Button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-sm text-slate-500">No additional contact methods.</p>
      )}
      {canManage && (
        <div className="mt-4 grid gap-2 sm:grid-cols-[130px_1fr_1.5fr_auto]">
          <label className="sr-only" htmlFor={`contact-method-type-${contactId}`}>
            Method type
          </label>
          <select
            id={`contact-method-type-${contactId}`}
            className={inputClass}
            value={methodType}
            onChange={(event) => setMethodType(event.target.value as ContactMethod["method_type"])}
          >
            <option value="email">Email</option>
            <option value="phone">Phone</option>
          </select>
          <label className="sr-only" htmlFor={`contact-method-label-${contactId}`}>
            Label
          </label>
          <input
            id={`contact-method-label-${contactId}`}
            maxLength={40}
            className={inputClass}
            placeholder="Label, e.g. Work"
            value={label}
            onChange={(event) => setLabel(event.target.value)}
          />
          <label className="sr-only" htmlFor={`contact-method-value-${contactId}`}>
            {methodType === "email" ? "Email address" : "Phone number"}
          </label>
          <input
            id={`contact-method-value-${contactId}`}
            required
            type={methodType === "email" ? "email" : "tel"}
            pattern={methodType === "phone" ? "[0-9+() .-]{3,32}" : undefined}
            maxLength={methodType === "phone" ? 32 : 254}
            className={inputClass}
            placeholder={methodType === "email" ? "name@example.com" : "+91 98765 43210"}
            value={value}
            onChange={(event) => setValue(event.target.value)}
          />
          <Button type="button" disabled={busy || !value.trim()} onClick={() => void add()}>
            {busy ? "Adding…" : "Add"}
          </Button>
        </div>
      )}
      {errorText && (
        <p role="alert" className="mt-3 text-sm text-rose-700">
          {errorText}
        </p>
      )}
    </section>
  );
}
type RecordForm = Record<string, string>;
const inputClass =
  "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-100";
const contactFields = [
  "first_name",
  "last_name",
  "job_title",
  "department",
  "email",
  "phone",
  "alternate_phone",
  "account_id",
  "communication_preference",
  "opted_out",
  "country",
  "state",
  "city",
  "address",
  "tags",
  "notes",
];
const accountFields = [
  "name",
  "parent_account_id",
  "legal_name",
  "website",
  "industry",
  "company_size",
  "annual_revenue",
  "tax_identifier",
  "account_type",
  "status",
  "country",
  "state",
  "city",
  "address",
  "tags",
  "notes",
];
const labels: Record<string, string> = {
  first_name: "First name",
  last_name: "Last name",
  job_title: "Job title",
  department: "Department",
  email: "Email",
  phone: "Phone",
  alternate_phone: "Alternate phone",
  account_id: "Company account",
  communication_preference: "Preferred contact",
  opted_out: "Email opt out",
  country: "Country",
  state: "State / province",
  city: "City",
  address: "Address",
  tags: "Tags (comma separated)",
  notes: "Notes",
  name: "Company name",
  parent_account_id: "Parent company",
  legal_name: "Legal name",
  website: "Website",
  industry: "Industry",
  company_size: "Company size",
  annual_revenue: "Annual revenue",
  tax_identifier: "Business ID",
  account_type: "Account type",
  status: "Account status",
};

function Directory({ kind }: { kind: "contacts" | "accounts" }) {
  const isContacts = kind === "contacts";
  const fields = isContacts ? contactFields : accountFields;
  const table = isContacts ? "crm_contacts" : "crm_accounts";
  const { activeOrganisation, memberships } = useOrganisations();
  const { user } = useAuth();
  const crmRole = useCrmMembershipRole(activeOrganisation?.id, user?.id);
  const isOrgAdmin = memberships.some(
    (membership) =>
      membership.organisation_id === activeOrganisation?.id &&
      ["owner", "admin"].includes(membership.role),
  );
  const canCreateContact =
    isOrgAdmin ||
    ["crm_admin", "sales_manager", "sales_representative", "marketing_manager"].includes(
      crmRole.data ?? "",
    );
  const canExportContacts =
    isOrgAdmin ||
    ["crm_admin", "sales_manager", "sales_representative", "marketing_manager"].includes(
      crmRole.data ?? "",
    );
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [searchParams, setSearchParams] = useSearchParams();
  const recordParam = searchParams.get("record");
  const client = useQueryClient();
  const query = useCrmPagedDirectory<Contact | Account>(
    table,
    activeOrganisation?.id,
    search,
    page,
  );
  const accountQuery = useQuery({
    queryKey: ["crm-account-options", activeOrganisation?.id],
    enabled: Boolean(activeOrganisation?.id && supabase),
    queryFn: async () => {
      if (!supabase || !activeOrganisation) throw new Error("Supabase is not configured.");
      const { data, error } = await supabase
        .from("crm_accounts")
        .select("id,name")
        .eq("organisation_id", activeOrganisation.id)
        .order("name")
        .limit(1000);
      if (error) throw error;
      return (data ?? []) as { id: string; name: string }[];
    },
  });
  const customFields = useCrmCustomFields(
    activeOrganisation?.id,
    isContacts ? "contact" : "account",
  );
  const [editing, setEditing] = useState<Contact | Account | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [form, setForm] = useState<RecordForm>({});
  const [customValues, setCustomValues] = useState<CustomFieldValues>({});
  const [errorText, setErrorText] = useState("");
  const [saving, setSaving] = useState(false);
  const [importMessage, setImportMessage] = useState("");
  const rows = useMemo(() => query.data?.rows ?? [], [query.data?.rows]);
  const pageCount = Math.max(1, Math.ceil((query.data?.count ?? 0) / 25));

  function exportContacts() {
    if (!isContacts || !canExportContacts) return;
    const columns = [
      ...contactFields,
      ...(customFields.data ?? [])
        .filter((field) => field.is_active)
        .map((field) => `custom__${field.field_key}`),
    ];
    downloadCsv(
      "orbit-crm-contacts-page.csv",
      columns,
      rows.map((item) => {
        const contact = item as Contact;
        const values: Record<string, unknown> = {
          ...contact,
          tags: contact.tags.join("|"),
          opted_out: contact.opted_out,
        };
        for (const field of customFields.data ?? [])
          values[`custom__${field.field_key}`] = contact.custom_fields?.[field.field_key] ?? "";
        return columns.map((column) => values[column] ?? "");
      }),
    );
  }

  async function importContacts(file?: File) {
    setImportMessage("");
    if (!file || !supabase || !isContacts || !canCreateContact || !activeOrganisation || !user)
      return;
    try {
      if (file.size > 5_000_000) throw new Error("Choose a CSV smaller than 5 MB.");
      const records = parseCsv((await file.text()).replace(/^\uFEFF/, ""));
      if (records.length < 2) throw new Error("The CSV has no contact rows.");
      if (records.length > 501) throw new Error("Import a maximum of 500 contacts per file.");
      const headers = records[0].map((header) => header.trim().toLowerCase());
      if (!headers.includes("first_name") || !headers.includes("last_name"))
        throw new Error("CSV headers must include first_name and last_name.");
      if (new Set(headers).size !== headers.length || headers.some((header) => !header))
        throw new Error("CSV headers must be non-empty and unique.");
      const customByHeader = new Map(
        (customFields.data ?? [])
          .filter((field) => field.is_active)
          .map((field) => [`custom__${field.field_key}`, field]),
      );
      const allowedHeaders = new Set([...contactFields, ...customByHeader.keys()]);
      const unsupported = headers.find((header) => !allowedHeaders.has(header));
      if (unsupported) throw new Error(`Unsupported CSV column: ${unsupported}.`);
      const csvRows = records.slice(1).map((cells, index) => {
        if (cells.length > headers.length)
          throw new Error(`Row ${index + 2} has more values than the header.`);
        return Object.fromEntries(
          headers.map((header, column) => [header, (cells[column] ?? "").trim()]),
        );
      });
      const seenEmails = new Set<string>();
      const normalizedRows = csvRows.map((row, index) => {
        if (!row.first_name || !row.last_name)
          throw new Error(`Row ${index + 2} needs first_name and last_name.`);
        if (row.first_name.length > 100 || row.last_name.length > 100)
          throw new Error(`Names on row ${index + 2} cannot exceed 100 characters.`);
        const email = (row.email ?? "").toLowerCase();
        if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
          throw new Error(`Invalid email on row ${index + 2}.`);
        if (email && seenEmails.has(email)) throw new Error(`Duplicate email in file: ${email}`);
        if (email) seenEmails.add(email);
        for (const field of ["phone", "alternate_phone"])
          if ((row[field] ?? "").length > 32)
            throw new Error(`${field} on row ${index + 2} cannot exceed 32 characters.`);
        const preference = row.communication_preference || "any";
        if (!["any", "email", "phone", "none"].includes(preference))
          throw new Error(`Invalid communication_preference on row ${index + 2}.`);
        const optedOut = (row.opted_out ?? "false").toLowerCase();
        if (!["true", "false", "yes", "no"].includes(optedOut))
          throw new Error(`opted_out on row ${index + 2} must be true or false.`);
        if ((row.notes ?? "").length > 10000)
          throw new Error(`Notes on row ${index + 2} exceed 10,000 characters.`);
        const customValues: CustomFieldValues = {};
        for (const field of customFields.data ?? []) {
          if (!field.is_active) continue;
          const value = row[`custom__${field.field_key}`];
          if ((!value || !value.trim()) && field.is_required)
            throw new Error(`CSV needs custom__${field.field_key} (${field.label}).`);
          if (!value) continue;
          if (field.field_type === "number") {
            const number = Number(value);
            if (!Number.isFinite(number))
              throw new Error(`Invalid ${field.label} on row ${index + 2}.`);
            customValues[field.field_key] = number;
          } else if (field.field_type === "boolean") {
            if (!["true", "false", "yes", "no"].includes(value.toLowerCase()))
              throw new Error(`${field.label} on row ${index + 2} must be true or false.`);
            customValues[field.field_key] = ["true", "yes"].includes(value.toLowerCase());
          } else if (field.field_type === "date") {
            if (
              !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
              Number.isNaN(Date.parse(`${value}T00:00:00Z`))
            )
              throw new Error(`${field.label} on row ${index + 2} must use YYYY-MM-DD.`);
            customValues[field.field_key] = value;
          } else {
            if (field.field_type === "select" && !field.options.includes(value))
              throw new Error(`${field.label} on row ${index + 2} must match a configured option.`);
            customValues[field.field_key] = value;
          }
        }
        return {
          row,
          email,
          customValues,
          preference,
          optedOut: ["true", "yes"].includes(optedOut),
        };
      });
      const existingEmails = normalizedRows.map((item) => item.email).filter(Boolean);
      if (existingEmails.length) {
        const duplicates = new Set<string>();
        for (let offset = 0; offset < existingEmails.length; offset += 100) {
          const { data, error } = await supabase
            .from("crm_contacts")
            .select("email")
            .eq("organisation_id", activeOrganisation.id)
            .in("email", existingEmails.slice(offset, offset + 100));
          if (error) throw error;
          for (const contact of data ?? [])
            if (contact.email) duplicates.add(contact.email.toLowerCase());
        }
        if (duplicates.size)
          throw new Error(`Contact email already exists: ${[...duplicates].join(", ")}`);
      }
      const accountIds = [
        ...new Set(normalizedRows.map(({ row }) => row.account_id).filter(Boolean)),
      ];
      if (
        accountIds.some(
          (id) => !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id),
        )
      )
        throw new Error("account_id values must be valid account UUIDs.");
      if (accountIds.length) {
        const available = new Set<string>();
        for (let offset = 0; offset < accountIds.length; offset += 100) {
          const { data, error } = await supabase
            .from("crm_accounts")
            .select("id")
            .eq("organisation_id", activeOrganisation.id)
            .in("id", accountIds.slice(offset, offset + 100));
          if (error) throw error;
          for (const account of data ?? []) available.add(account.id);
        }
        const missing = accountIds.filter((id) => !available.has(id));
        if (missing.length)
          throw new Error("One or more account_id values are unavailable in this workspace.");
      }
      const payload = normalizedRows.map(({ row, email, customValues, preference, optedOut }) => ({
        organisation_id: activeOrganisation.id,
        created_by: user.id,
        owner_id: user.id,
        first_name: row.first_name,
        last_name: row.last_name,
        job_title: row.job_title || null,
        department: row.department || null,
        email: email || null,
        phone: row.phone || null,
        alternate_phone: row.alternate_phone || null,
        account_id: row.account_id || null,
        communication_preference: preference,
        opted_out: optedOut,
        country: row.country || null,
        state: row.state || null,
        city: row.city || null,
        address: row.address || null,
        tags: row.tags
          ? row.tags
              .split("|")
              .map((tag) => tag.trim())
              .filter(Boolean)
          : [],
        notes: row.notes || "",
        custom_fields: normalizeCustomFieldValues(customFields.data ?? [], customValues),
      }));
      const { error } = await supabase.from("crm_contacts").insert(payload);
      if (error) throw error;
      await client.invalidateQueries({ queryKey: ["crm_contacts", activeOrganisation.id] });
      setImportMessage(`${payload.length} contacts imported successfully.`);
    } catch (cause) {
      setImportMessage(cause instanceof Error ? cause.message : "The CSV could not be imported.");
    }
  }

  function openCreate() {
    setEditing(null);
    setCustomValues({});
    setForm(
      Object.fromEntries(
        fields.map((field) => [
          field,
          field === "communication_preference"
            ? "any"
            : field === "opted_out"
              ? "false"
              : field === "account_type"
                ? "prospect"
                : field === "status"
                  ? "active"
                  : "",
        ]),
      ),
    );
    setErrorText("");
    setDialogOpen(true);
  }
  const openEdit = useCallback(
    (record: Contact | Account) => {
      const source = record as unknown as Record<string, unknown>;
      setEditing(record);
      setCustomValues((source.custom_fields as CustomFieldValues) ?? {});
      setForm(
        Object.fromEntries(
          fields.map((field) => {
            const value = source[field];
            return [
              field,
              field === "tags" && Array.isArray(value)
                ? value.join(", ")
                : field === "opted_out"
                  ? String(Boolean(value))
                  : String(value ?? ""),
            ];
          }),
        ),
      );
      setErrorText("");
      setDialogOpen(true);
    },
    [fields],
  );

  useEffect(() => {
    if (!recordParam || !supabase || !activeOrganisation?.id) return;
    let active = true;
    const match = rows.find((item) => item.id === recordParam);
    const openRecord = (record: Contact | Account) => {
      if (!active) return;
      openEdit(record);
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.delete("record");
          return next;
        },
        { replace: true },
      );
    };
    if (match) {
      openRecord(match);
      return () => {
        active = false;
      };
    }
    void supabase
      .from(table)
      .select(isContacts ? "*,crm_accounts(name)" : "*")
      .eq("organisation_id", activeOrganisation.id)
      .eq("id", recordParam)
      .maybeSingle()
      .then(({ data }) => {
        if (data) openRecord(data as unknown as Contact | Account);
      });
    return () => {
      active = false;
    };
  }, [recordParam, rows, activeOrganisation?.id, table, isContacts, openEdit, setSearchParams]);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !activeOrganisation || !user) {
      setErrorText("Connect ORBIT to Supabase to save records.");
      return;
    }
    setSaving(true);
    setErrorText("");
    const payload: Record<string, unknown> = {
      organisation_id: activeOrganisation.id,
      custom_fields: normalizeCustomFieldValues(
        customFields.data ?? [],
        customValues,
        editing?.custom_fields ?? {},
      ),
    };
    for (const field of fields) {
      const value = form[field]?.trim() ?? "";
      if (field === "tags")
        payload.tags = value
          ? value
              .split(",")
              .map((tag) => tag.trim())
              .filter(Boolean)
          : [];
      else if (field === "opted_out") payload.opted_out = value === "true";
      else if (field === "annual_revenue") payload.annual_revenue = value ? Number(value) : null;
      else payload[field] = value || null;
    }
    if (typeof payload.email === "string") payload.email = payload.email.trim().toLowerCase();
    const result = editing
      ? await supabase
          .from(table)
          .update(payload)
          .eq("id", editing.id)
          .eq("organisation_id", activeOrganisation.id)
      : await supabase.from(table).insert({ ...payload, created_by: user.id, owner_id: user.id });
    if (result.error) setErrorText(result.error.message);
    else {
      setDialogOpen(false);
      await client.invalidateQueries({ queryKey: [table, activeOrganisation.id] });
      if (!isContacts)
        await client.invalidateQueries({
          queryKey: ["crm-account-options", activeOrganisation.id],
        });
      if (isContacts)
        await client.invalidateQueries({ queryKey: ["crm-opportunities", activeOrganisation.id] });
    }
    setSaving(false);
  }
  async function remove(record: Contact | Account) {
    if (
      !supabase ||
      !activeOrganisation ||
      !window.confirm(`Delete this ${isContacts ? "contact" : "account"}?`)
    )
      return;
    const { error } = await supabase
      .from(table)
      .delete()
      .eq("id", record.id)
      .eq("organisation_id", activeOrganisation.id);
    if (error) setErrorText(error.message);
    else {
      await client.invalidateQueries({ queryKey: [table, activeOrganisation.id] });
      if (!isContacts) {
        await client.invalidateQueries({
          queryKey: ["crm-account-options", activeOrganisation.id],
        });
        await client.invalidateQueries({ queryKey: ["crm_contacts", activeOrganisation.id] });
        await client.invalidateQueries({ queryKey: ["crm-opportunities", activeOrganisation.id] });
      }
    }
  }

  if (query.isLoading || customFields.isLoading || crmRole.isLoading || accountQuery.isLoading)
    return <LoadingState label={`Loading CRM ${kind}`} />;
  if (query.error || accountQuery.error)
    return (
      <ErrorState
        title={`${kind} could not be loaded`}
        message={(query.error ?? accountQuery.error)?.message}
        onRetry={() => {
          void query.refetch();
          void accountQuery.refetch();
        }}
      />
    );
  if (isContacts && crmRole.error)
    return (
      <ErrorState
        title="Contact permissions could not be loaded"
        message={crmRole.error.message}
        onRetry={() => void crmRole.refetch()}
      />
    );
  if (customFields.error)
    return (
      <ErrorState
        title="Custom fields could not be loaded"
        message={customFields.error.message}
        onRetry={() => void customFields.refetch()}
      />
    );
  return (
    <div className="mx-auto max-w-7xl">
      <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="mb-2 text-xs font-medium tracking-widest text-violet-700">ORBIT CRM</p>
          <h1 className="text-[28px] font-semibold">{isContacts ? "Contacts" : "Accounts"}</h1>
          <p className="mt-2 text-sm text-slate-600">
            {isContacts
              ? "Manage people, communication details and company relationships."
              : "Manage company profiles and customer relationships."}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <label className="relative">
            <span className="sr-only">Search {kind}</span>
            <Search
              className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400"
              aria-hidden
            />
            <input
              className="h-10 w-64 rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-sm"
              placeholder={`Search ${kind}`}
              value={search}
              onChange={(e) => {
                setPage(0);
                setSearch(e.target.value);
              }}
            />
          </label>
          {isContacts && canCreateContact && (
            <>
              <input
                id="contacts-csv-import"
                className="sr-only"
                type="file"
                accept=".csv,text/csv"
                onChange={(event) => {
                  void importContacts(event.target.files?.[0]);
                  event.target.value = "";
                }}
              />
              <Button
                variant="outline"
                onClick={() => document.getElementById("contacts-csv-import")?.click()}
              >
                <Upload className="size-4" /> Import CSV
              </Button>
            </>
          )}
          {isContacts && canExportContacts && (
            <Button variant="outline" onClick={exportContacts}>
              <Download className="size-4" /> Export list
            </Button>
          )}
          {(!isContacts || canCreateContact) && (
            <Button onClick={openCreate}>
              <Plus className="size-4" /> New {isContacts ? "contact" : "account"}
            </Button>
          )}
        </div>
      </div>
      {errorText && !dialogOpen && (
        <p role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-800">
          {errorText}
        </p>
      )}
      {importMessage && (
        <p
          role="status"
          className={`mb-4 rounded-lg p-3 text-sm ${importMessage.includes("imported successfully") ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-900"}`}
        >
          {importMessage}
        </p>
      )}
      {isContacts && (
        <p className="mb-3 text-xs text-slate-500">
          Import uses contact field names as CSV headers. Custom fields use{" "}
          <code>custom__field_key</code>, tags are separated with <code>|</code>, and{" "}
          <code>account_id</code> must be an account UUID from this workspace. Export includes the
          current page of filtered contacts.
        </p>
      )}
      <section className="overflow-hidden rounded-xl border border-[#e6e8ef] bg-white">
        <div className="border-b border-slate-100 px-5 py-4 text-sm text-slate-500">
          {query.data?.count ?? 0} {kind} · 25 per page
        </div>
        {rows.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[850px] text-left text-sm">
              <thead className="bg-[#fafbfe] text-xs text-slate-500">
                <tr>
                  {(isContacts
                    ? ["Contact", "Account", "Role", "Email", "Phone", "Preference", "Actions"]
                    : [
                        "Account",
                        "Parent company",
                        "Industry",
                        "Type",
                        "Location",
                        "Website",
                        "Status",
                        "Actions",
                      ]
                  ).map((title) => (
                    <th key={title} className="px-5 py-3 font-medium">
                      {title}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) =>
                  isContacts
                    ? (() => {
                        const contact = row as Contact;
                        return (
                          <tr key={contact.id} className="border-t border-slate-100">
                            <td className="px-5 py-4 font-medium">
                              {contact.first_name} {contact.last_name}
                            </td>
                            <td className="px-5 py-4">{contact.crm_accounts?.name ?? "—"}</td>
                            <td className="px-5 py-4">{contact.job_title ?? "—"}</td>
                            <td className="px-5 py-4">{contact.email ?? "—"}</td>
                            <td className="px-5 py-4">{contact.phone ?? "—"}</td>
                            <td className="px-5 py-4">
                              {contact.opted_out ? "Opted out" : contact.communication_preference}
                            </td>
                            <td className="px-5 py-4">
                              <button
                                className="mr-3 text-xs font-medium text-violet-700"
                                onClick={() => openEdit(contact)}
                              >
                                Edit
                              </button>
                              <button
                                className="text-xs text-red-700"
                                onClick={() => void remove(contact)}
                              >
                                Delete
                              </button>
                            </td>
                          </tr>
                        );
                      })()
                    : (() => {
                        const account = row as Account;
                        return (
                          <tr key={account.id} className="border-t border-slate-100">
                            <td className="px-5 py-4 font-medium">{account.name}</td>
                            <td className="px-5 py-4">
                              {accountQuery.data?.find(
                                (candidate) => candidate.id === account.parent_account_id,
                              )?.name ?? "—"}
                            </td>
                            <td className="px-5 py-4">{account.industry ?? "—"}</td>
                            <td className="px-5 py-4 capitalize">{account.account_type}</td>
                            <td className="px-5 py-4">
                              {[account.city, account.state, account.country]
                                .filter(Boolean)
                                .join(", ") || "—"}
                            </td>
                            <td className="px-5 py-4">{account.website ?? "—"}</td>
                            <td className="px-5 py-4 capitalize">{account.status}</td>
                            <td className="px-5 py-4">
                              <button
                                className="mr-3 text-xs font-medium text-violet-700"
                                onClick={() => openEdit(account)}
                              >
                                Edit
                              </button>
                              <button
                                className="text-xs text-red-700"
                                onClick={() => void remove(account)}
                              >
                                Delete
                              </button>
                            </td>
                          </tr>
                        );
                      })(),
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="p-12 text-center">
            <span className="mx-auto mb-3 grid size-12 place-items-center rounded-full bg-violet-50 text-violet-700">
              {isContacts ? (
                <UsersRound className="size-6" aria-hidden />
              ) : (
                <BriefcaseBusiness className="size-6" aria-hidden />
              )}
            </span>
            <p className="font-medium">No {kind} yet</p>
            <p className="mt-1 text-sm text-slate-500">
              Create a record directly or convert a lead to create its contact and account.
            </p>
            <Button className="mt-4" onClick={openCreate}>
              <Plus className="size-4" /> New {isContacts ? "contact" : "account"}
            </Button>
          </div>
        )}
        <div className="flex items-center justify-between border-t border-slate-100 px-5 py-3 text-sm">
          <span className="text-slate-500">
            Page {page + 1} of {pageCount}
          </span>
          <div className="flex gap-2">
            <Button variant="outline" disabled={page === 0} onClick={() => setPage(page - 1)}>
              Previous
            </Button>
            <Button
              variant="outline"
              disabled={page + 1 >= pageCount}
              onClick={() => setPage(page + 1)}
            >
              Next
            </Button>
          </div>
        </div>
      </section>
      <ModalDialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        labelledBy="crm-record-dialog-title"
      >
        <form onSubmit={(event) => void save(event)}>
          <h2 id="crm-record-dialog-title" className="text-xl font-semibold">
            {editing
              ? `Edit ${isContacts ? "contact" : "account"}`
              : `New ${isContacts ? "contact" : "account"}`}
          </h2>
          <p className="mb-5 mt-1 text-sm text-slate-500">Saved in {activeOrganisation?.name}.</p>
          <div className="grid gap-4 sm:grid-cols-2">
            {fields.map((field) => (
              <label
                key={field}
                className={`space-y-1.5 text-sm font-medium ${["notes", "address"].includes(field) ? "sm:col-span-2" : ""}`}
              >
                {labels[field]}
                {field === "account_id" || field === "parent_account_id" ? (
                  <select
                    className={inputClass}
                    value={form[field]}
                    onChange={(event) => setForm({ ...form, [field]: event.target.value })}
                  >
                    <option value="">
                      {field === "account_id" ? "No account" : "No parent company"}
                    </option>
                    {accountQuery.data
                      ?.filter(
                        (account) => !(field === "parent_account_id" && account.id === editing?.id),
                      )
                      .map((account) => (
                        <option key={account.id} value={account.id}>
                          {account.name}
                        </option>
                      ))}
                  </select>
                ) : field === "communication_preference" ? (
                  <select
                    className={inputClass}
                    value={form[field]}
                    onChange={(event) => setForm({ ...form, [field]: event.target.value })}
                  >
                    {["any", "email", "phone", "none"].map((value) => (
                      <option key={value}>{value}</option>
                    ))}
                  </select>
                ) : field === "opted_out" ? (
                  <select
                    className={inputClass}
                    value={form[field]}
                    onChange={(event) => setForm({ ...form, [field]: event.target.value })}
                  >
                    <option value="false">No</option>
                    <option value="true">Yes</option>
                  </select>
                ) : field === "account_type" ? (
                  <select
                    className={inputClass}
                    value={form[field]}
                    onChange={(event) => setForm({ ...form, [field]: event.target.value })}
                  >
                    {["prospect", "customer", "partner", "other"].map((value) => (
                      <option key={value}>{value}</option>
                    ))}
                  </select>
                ) : field === "status" ? (
                  <select
                    className={inputClass}
                    value={form[field]}
                    onChange={(event) => setForm({ ...form, [field]: event.target.value })}
                  >
                    <option value="active">Active</option>
                    <option value="inactive">Inactive</option>
                  </select>
                ) : ["notes", "address"].includes(field) ? (
                  <textarea
                    className="min-h-20 w-full rounded-lg border border-slate-200 p-3 text-sm"
                    maxLength={10000}
                    value={form[field]}
                    onChange={(event) => setForm({ ...form, [field]: event.target.value })}
                  />
                ) : (
                  <input
                    className={inputClass}
                    required={["first_name", "last_name", "name"].includes(field)}
                    type={
                      field === "email" ? "email" : field === "annual_revenue" ? "number" : "text"
                    }
                    min={field === "annual_revenue" ? "0" : undefined}
                    step={field === "annual_revenue" ? "0.01" : undefined}
                    maxLength={field === "annual_revenue" ? undefined : 254}
                    value={form[field]}
                    onChange={(event) => setForm({ ...form, [field]: event.target.value })}
                  />
                )}
              </label>
            ))}
            <CustomFieldsEditor
              fields={customFields.data ?? []}
              values={customValues}
              onChange={setCustomValues}
            />
          </div>
          {editing && activeOrganisation && (
            <RelatedCrmHistory
              organisationId={activeOrganisation.id}
              recordType={isContacts ? "contact" : "account"}
              recordId={editing.id}
            />
          )}
          {editing && activeOrganisation && (
            <RecordAttachments
              organisationId={activeOrganisation.id}
              recordType={isContacts ? "contact" : "account"}
              recordId={editing.id}
            />
          )}
          {editing && isContacts && activeOrganisation && (
            <ContactMethods
              organisationId={activeOrganisation.id}
              contactId={editing.id}
              canManage={canCreateContact}
              createdBy={user?.id ?? ""}
            />
          )}
          {errorText && (
            <p role="alert" className="mt-4 text-sm text-red-700">
              {errorText}
            </p>
          )}
          <div className="mt-6 flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>
              Cancel
            </Button>
            <Button disabled={saving}>{saving ? "Saving…" : "Save record"}</Button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}

export function ContactsPage() {
  return <Directory kind="contacts" />;
}
export function AccountsPage() {
  return <Directory kind="accounts" />;
}
