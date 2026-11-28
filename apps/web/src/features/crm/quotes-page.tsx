import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, FileText, Plus, Printer, Search, Send } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { ModalDialog } from "@/components/ui/dialog";
import { ErrorState, LoadingState } from "@/components/page-state";
import { useAuth } from "@/features/auth/auth-context";
import {
  useCrmMembershipRole,
  useCrmOpportunities,
  useCrmOrganisationPreferences,
  useCrmTable,
} from "@/features/crm/crm-queries";
import { useOrganisations } from "@/features/organisations/organisation-context";
import { supabase } from "@/lib/supabase";

type Quote = {
  id: string;
  quote_number: number;
  version: number;
  title: string;
  status: string;
  currency: string;
  valid_until: string | null;
  subtotal: number;
  discount_amount: number;
  tax_amount: number;
  total_amount: number;
  terms: string;
  notes: string;
  account_id: string | null;
  contact_id: string | null;
  opportunity_id: string | null;
  created_at: string;
  crm_accounts: { name: string } | null;
  crm_contacts: {
    first_name: string;
    last_name: string;
    email: string | null;
    opted_out: boolean;
    communication_preference: string;
  } | null;
};
type QuoteLine = {
  id: string;
  product_id: string | null;
  sku: string | null;
  name: string;
  description: string;
  quantity: number;
  unit_price: number;
  discount_percent: number;
  tax_rate: number;
  line_total: number;
};
type QuoteVersion = {
  id: number;
  version: number;
  snapshot: Record<string, unknown>;
  created_at: string;
};
type QuoteDelivery = {
  id: string;
  status: "queued" | "sent" | "failed" | "not_sent" | "unknown";
  recipient_email: string;
  provider_name: string | null;
  delivery_error: string | null;
  created_at: string;
};
type Account = { id: string; name: string };
type Contact = {
  id: string;
  first_name: string;
  last_name: string;
  email: string | null;
  account_id: string | null;
};
type Product = {
  id: string;
  name: string;
  sku: string | null;
  description: string;
  unit_price: number;
  currency: string;
  tax_rate: number;
  discount_eligible: boolean;
};
type LineDraft = {
  product_id: string;
  name: string;
  sku: string;
  description: string;
  quantity: string;
  unit_price: string;
  discount_percent: string;
  tax_rate: string;
};
type QuoteForm = {
  title: string;
  account_id: string;
  contact_id: string;
  opportunity_id: string;
  currency: string;
  valid_until: string;
  terms: string;
  notes: string;
};
const emptyLine = (): LineDraft => ({
  product_id: "",
  name: "",
  sku: "",
  description: "",
  quantity: "1",
  unit_price: "0",
  discount_percent: "0",
  tax_rate: "0",
});
const emptyForm: QuoteForm = {
  title: "",
  account_id: "",
  contact_id: "",
  opportunity_id: "",
  currency: "INR",
  valid_until: "",
  terms: "",
  notes: "",
};
const input = "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm";
const quoteNo = (value: number, prefix = "CRM-Q-", padding = 6) =>
  `${prefix}${String(value).padStart(padding, "0")}`;
const label = (value: string) =>
  value.replaceAll("_", " ").replace(/\b\w/g, (char) => char.toUpperCase());
const statuses = ["draft", "sent", "accepted", "rejected", "expired"];

export function QuoteInternalNotes({ notes }: { notes: string }) {
  if (!notes) return null;
  return (
    <section className="mt-6 print-hide" aria-label="Internal quote notes">
      <h3 className="font-semibold">Internal notes</h3>
      <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-600">{notes}</p>
    </section>
  );
}

export default function QuotesPage() {
  const { activeOrganisation, memberships } = useOrganisations();
  const { user } = useAuth();
  const orgId = activeOrganisation?.id;
  const cache = useQueryClient();
  const role = useCrmMembershipRole(orgId, user?.id);
  const preferences = useCrmOrganisationPreferences(orgId);
  const accounts = useCrmTable<Account>("crm_accounts", orgId);
  const contacts = useCrmTable<Contact>("crm_contacts", orgId);
  const opportunities = useCrmOpportunities(orgId);
  const products = useQuery({
    queryKey: ["crm-quote-products", orgId],
    enabled: Boolean(orgId && supabase),
    queryFn: async () => {
      if (!supabase || !orgId) throw new Error("Supabase is not configured.");
      const { data, error } = await supabase
        .from("crm_products")
        .select("id,name,sku,description,unit_price,currency,tax_rate,discount_eligible")
        .eq("organisation_id", orgId)
        .eq("status", "active")
        .order("name")
        .limit(500);
      if (error) throw error;
      return (data ?? []) as Product[];
    },
  });
  const quotes = useQuery({
    queryKey: ["crm-quotes", orgId],
    enabled: Boolean(orgId && supabase),
    queryFn: async () => {
      if (!supabase || !orgId) throw new Error("Supabase is not configured.");
      const { data, error } = await supabase
        .from("crm_quotes")
        .select(
          "*,crm_accounts(name),crm_contacts(first_name,last_name,email,opted_out,communication_preference)",
        )
        .eq("organisation_id", orgId)
        .order("created_at", { ascending: false })
        .limit(500);
      if (error) throw error;
      return (data ?? []) as unknown as Quote[];
    },
  });
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [selectedId, setSelectedId] = useState("");
  const [searchParams, setSearchParams] = useSearchParams();
  const recordParam = searchParams.get("record");
  useEffect(() => {
    if (!recordParam) return;
    setSelectedId(recordParam);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete("record");
        return next;
      },
      { replace: true },
    );
  }, [recordParam, setSearchParams]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [form, setForm] = useState<QuoteForm>(emptyForm);
  const [lines, setLines] = useState<LineDraft[]>([emptyLine()]);
  const [errorText, setErrorText] = useState("");
  const [saving, setSaving] = useState(false);
  const [sending, setSending] = useState(false);
  const [deliveryMessage, setDeliveryMessage] = useState("");
  const canManage =
    role.data === "crm_admin" ||
    role.data === "sales_manager" ||
    role.data === "sales_representative" ||
    memberships.some(
      (member) => member.organisation_id === orgId && ["owner", "admin"].includes(member.role),
    );
  const selected = quotes.data?.find((quote) => quote.id === selectedId);
  const quoteLines = useQuery({
    queryKey: ["crm-quote-lines", orgId, selectedId],
    enabled: Boolean(orgId && selectedId && supabase),
    queryFn: async () => {
      if (!supabase || !orgId || !selectedId) return [];
      const { data, error } = await supabase
        .from("crm_quote_line_items")
        .select("*")
        .eq("organisation_id", orgId)
        .eq("quote_id", selectedId)
        .order("created_at");
      if (error) throw error;
      return (data ?? []) as QuoteLine[];
    },
  });
  const versions = useQuery({
    queryKey: ["crm-quote-versions", orgId, selectedId],
    enabled: Boolean(orgId && selectedId && supabase),
    queryFn: async () => {
      if (!supabase || !orgId || !selectedId) return [];
      const { data, error } = await supabase
        .from("crm_quote_versions")
        .select("id,version,snapshot,created_at")
        .eq("organisation_id", orgId)
        .eq("quote_id", selectedId)
        .order("version", { ascending: false });
      if (error) throw error;
      return (data ?? []) as QuoteVersion[];
    },
  });
  const deliveries = useQuery({
    queryKey: ["crm-quote-deliveries", orgId, selectedId],
    enabled: Boolean(orgId && selectedId && supabase),
    queryFn: async () => {
      if (!supabase || !orgId || !selectedId) return [];
      const { data, error } = await supabase
        .from("crm_quote_deliveries")
        .select("id,status,recipient_email,provider_name,delivery_error,created_at")
        .eq("organisation_id", orgId)
        .eq("quote_id", selectedId)
        .order("created_at", { ascending: false })
        .limit(10);
      if (error) throw error;
      return (data ?? []) as QuoteDelivery[];
    },
  });
  const latestDelivery = deliveries.data?.[0];
  const deliveryNeedsReview =
    latestDelivery?.status === "queued" || latestDelivery?.status === "unknown";
  const filtered = useMemo(
    () =>
      (quotes.data ?? []).filter(
        (quote) =>
          (statusFilter === "all" || quote.status === statusFilter) &&
          `${quoteNo(quote.quote_number, preferences.data?.quote_number_prefix, preferences.data?.number_padding)} ${quote.title} ${quote.crm_accounts?.name ?? ""} ${quote.crm_contacts ? `${quote.crm_contacts.first_name} ${quote.crm_contacts.last_name}` : ""}`
            .toLowerCase()
            .includes(search.trim().toLowerCase()),
      ),
    [quotes.data, search, statusFilter, preferences.data],
  );
  const subtotal = lines.reduce(
    (sum, line) => sum + Number(line.quantity || 0) * Number(line.unit_price || 0),
    0,
  );
  const discount = lines.reduce(
    (sum, line) =>
      sum +
      (Number(line.quantity || 0) *
        Number(line.unit_price || 0) *
        Number(line.discount_percent || 0)) /
        100,
    0,
  );
  const taxes = lines.reduce(
    (sum, line) =>
      sum +
      (Number(line.quantity || 0) *
        Number(line.unit_price || 0) *
        (1 - Number(line.discount_percent || 0) / 100) *
        Number(line.tax_rate || 0)) /
        100,
    0,
  );
  const total = lines.reduce(
    (sum, line) =>
      sum +
      Number(line.quantity || 0) *
        Number(line.unit_price || 0) *
        (1 - Number(line.discount_percent || 0) / 100) *
        (1 + Number(line.tax_rate || 0) / 100),
    0,
  );
  const money = (amount: number, currency: string) =>
    new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency,
      maximumFractionDigits: 2,
    }).format(Number(amount));
  function beginCreate() {
    setSelectedId("");
    setEditingId(null);
    setForm({ ...emptyForm, currency: preferences.data?.default_currency ?? "INR" });
    setLines([emptyLine()]);
    setErrorText("");
    setEditorOpen(true);
  }
  async function beginEdit(quote: Quote) {
    setSelectedId("");
    setEditingId(quote.id);
    setErrorText("");
    const { data, error } = await supabase!
      .from("crm_quote_line_items")
      .select("*")
      .eq("organisation_id", orgId!)
      .eq("quote_id", quote.id)
      .order("created_at");
    if (error) {
      setErrorText(error.message);
      return;
    }
    setForm({
      title: quote.title,
      account_id: quote.account_id ?? "",
      contact_id: quote.contact_id ?? "",
      opportunity_id: quote.opportunity_id ?? "",
      currency: quote.currency,
      valid_until: quote.valid_until ?? "",
      terms: quote.terms,
      notes: quote.notes,
    });
    setLines(
      (data ?? []).map((line) => ({
        product_id: line.product_id ?? "",
        name: line.name,
        sku: line.sku ?? "",
        description: line.description,
        quantity: String(line.quantity),
        unit_price: String(line.unit_price),
        discount_percent: String(line.discount_percent),
        tax_rate: String(line.tax_rate),
      })),
    );
    setEditorOpen(true);
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !orgId) return;
    if (
      !lines.length ||
      lines.some(
        (line) =>
          (!line.product_id && line.name.trim().length < 2) ||
          Number(line.quantity) <= 0 ||
          Number(line.unit_price) < 0,
      )
    ) {
      setErrorText(
        "Add at least one valid item. Each custom item needs a name, quantity, and price.",
      );
      return;
    }
    setSaving(true);
    setErrorText("");
    const { data, error } = await supabase.rpc("save_crm_quote", {
      target_organisation_id: orgId,
      target_quote_id: editingId,
      target_title: form.title.trim(),
      target_account_id: form.account_id || null,
      target_contact_id: form.contact_id || null,
      target_opportunity_id: form.opportunity_id || null,
      target_currency: form.currency.toUpperCase(),
      target_valid_until: form.valid_until || null,
      target_terms: form.terms.trim(),
      target_notes: form.notes.trim(),
      line_items: lines.map((line) => ({
        product_id: line.product_id || null,
        name: line.name.trim(),
        sku: line.sku.trim() || null,
        description: line.description.trim(),
        quantity: Number(line.quantity),
        unit_price: Number(line.unit_price),
        discount_percent: Number(line.discount_percent || 0),
        tax_rate: Number(line.tax_rate || 0),
      })),
    });
    if (error) setErrorText(error.message);
    else {
      setEditorOpen(false);
      setSelectedId(data as string);
      await Promise.all([
        cache.invalidateQueries({ queryKey: ["crm-quotes", orgId] }),
        cache.invalidateQueries({ queryKey: ["crm-quote-lines", orgId] }),
        cache.invalidateQueries({ queryKey: ["crm-quote-versions", orgId] }),
      ]);
    }
    setSaving(false);
  }
  async function changeStatus(quote: Quote, status: "accepted" | "rejected" | "expired") {
    if (!supabase || !orgId) return;
    setErrorText("");
    const { error } = await supabase.rpc("crm_update_quote_status", {
      target_organisation_id: orgId,
      target_quote_id: quote.id,
      next_status: status,
    });
    if (error) setErrorText(error.message);
    else await cache.invalidateQueries({ queryKey: ["crm-quotes", orgId] });
  }
  async function sendQuotation(quote: Quote) {
    if (!supabase || !orgId || !user || !quote.crm_contacts?.email) return;
    setSending(true);
    setDeliveryMessage("");
    try {
      const { data, error } = await supabase.functions.invoke("crm-quote-delivery", {
        body: { organisationId: orgId, quoteId: quote.id, idempotencyKey: crypto.randomUUID() },
      });
      if (error) {
        setDeliveryMessage(`Delivery status could not be confirmed: ${error.message}`);
      } else if (data?.status === "sent") {
        setDeliveryMessage(
          `Quotation email accepted by the provider for ${quote.crm_contacts.email}.`,
        );
      } else if (data?.status === "not_sent") {
        setDeliveryMessage(
          data.error ?? "Email was not sent. Configure the outbound email provider.",
        );
      } else if (data?.status === "failed") {
        setDeliveryMessage(data.error ?? "The email provider rejected this quotation.");
      } else {
        setDeliveryMessage(
          data?.error ?? "The provider did not confirm delivery. Check its logs before retrying.",
        );
      }
      await Promise.all([
        cache.invalidateQueries({ queryKey: ["crm-quote-deliveries", orgId, quote.id] }),
        cache.invalidateQueries({ queryKey: ["crm-quotes", orgId] }),
      ]);
    } catch (cause) {
      setDeliveryMessage(
        cause instanceof Error ? cause.message : "Quotation delivery could not be completed.",
      );
    } finally {
      setSending(false);
    }
  }
  if (
    quotes.isLoading ||
    role.isLoading ||
    accounts.isLoading ||
    contacts.isLoading ||
    opportunities.isLoading
  )
    return <LoadingState label="Loading CRM quotations" />;
  const loadError =
    quotes.error ??
    role.error ??
    accounts.error ??
    contacts.error ??
    opportunities.error ??
    deliveries.error;
  if (loadError)
    return (
      <ErrorState
        title="CRM quotations could not be loaded"
        message={loadError.message}
        onRetry={() => {
          void quotes.refetch();
          void role.refetch();
          void accounts.refetch();
          void contacts.refetch();
          void opportunities.refetch();
        }}
      />
    );
  if (selected)
    return (
      <div className="mx-auto max-w-5xl">
        <div className="print-hide mb-5 flex flex-wrap items-center justify-between gap-3">
          <button
            className="inline-flex min-h-10 items-center gap-2 text-sm text-slate-600"
            onClick={() => setSelectedId("")}
          >
            <ArrowLeft className="size-4" />
            All CRM quotes
          </button>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => window.print()}>
              <Printer className="size-4" />
              Print / save PDF
            </Button>
            {canManage && ["draft", "sent"].includes(selected.status) && (
              <Button
                variant="outline"
                disabled={
                  sending ||
                  deliveryNeedsReview ||
                  !selected.crm_contacts?.email ||
                  selected.crm_contacts.opted_out ||
                  ["none", "phone"].includes(selected.crm_contacts.communication_preference)
                }
                title={
                  selected.crm_contacts?.opted_out
                    ? "This contact has opted out of email."
                    : undefined
                }
                onClick={() => void sendQuotation(selected)}
              >
                <Send className="size-4" />
                {sending
                  ? "Sending…"
                  : latestDelivery?.status === "sent"
                    ? "Resend email"
                    : "Email quotation"}
              </Button>
            )}
            {canManage && selected.status === "draft" && (
              <Button variant="outline" onClick={() => void beginEdit(selected)}>
                Edit draft
              </Button>
            )}
            {canManage && ["draft", "sent"].includes(selected.status) && (
              <>
                <Button variant="outline" onClick={() => void changeStatus(selected, "rejected")}>
                  Mark rejected
                </Button>
                <Button onClick={() => void changeStatus(selected, "accepted")}>
                  Mark accepted
                </Button>
              </>
            )}
          </div>
        </div>
        {errorText && (
          <p role="alert" className="print-hide mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-800">
            {errorText}
          </p>
        )}
        {deliveryMessage && (
          <p
            role="status"
            className="print-hide mb-4 rounded-lg bg-violet-50 p-3 text-sm text-violet-900"
          >
            {deliveryMessage}
          </p>
        )}
        <p className="print-hide mb-4 text-xs text-slate-500">
          Email sends a quotation summary. Use Print / save PDF when a printable document is needed.
        </p>
        {deliveryNeedsReview && (
          <p
            role="status"
            className="print-hide mb-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900"
          >
            The last email attempt has an unconfirmed status. Check the provider logs before trying
            again.
          </p>
        )}
        {deliveries.data?.length ? (
          <section
            className="print-hide mb-5 rounded-xl border border-slate-200 bg-white p-4"
            aria-label="Quotation email history"
          >
            <h3 className="text-sm font-semibold">Email history</h3>
            <ul className="mt-2 space-y-2 text-sm text-slate-600">
              {deliveries.data.slice(0, 3).map((delivery) => (
                <li key={delivery.id} className="flex flex-wrap justify-between gap-2">
                  <span>
                    {label(delivery.status)} to {delivery.recipient_email}
                  </span>
                  <span>{new Date(delivery.created_at).toLocaleString("en-IN")}</span>
                  {delivery.delivery_error && (
                    <span className="w-full text-xs text-amber-800">{delivery.delivery_error}</span>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {deliveries.isLoading && (
          <p className="print-hide mb-4 text-sm text-slate-500">Loading email history…</p>
        )}
        <article className="print-document rounded-xl border border-slate-200 bg-white p-6 sm:p-12">
          <header className="flex flex-wrap justify-between gap-4 border-b border-slate-200 pb-7">
            <div>
              <p className="text-xl font-semibold tracking-[.15em]">ORBIT</p>
              <h2 className="mt-4 text-lg font-semibold">{activeOrganisation?.name}</h2>
              <p className="mt-1 text-sm text-slate-500">Customer relationship quotation</p>
            </div>
            <div className="text-right text-sm">
              <p className="font-semibold">
                {quoteNo(
                  selected.quote_number,
                  preferences.data?.quote_number_prefix,
                  preferences.data?.number_padding,
                )}
              </p>
              <p className="mt-1">
                Version {selected.version} · {label(selected.status)}
              </p>
              <p className="mt-1">
                Created {new Date(selected.created_at).toLocaleDateString("en-IN")}
              </p>
              {selected.valid_until && <p className="mt-1">Valid until {selected.valid_until}</p>}
            </div>
          </header>
          <h1 className="mt-8 text-2xl font-semibold">{selected.title}</h1>
          <div className="mt-3 grid gap-2 text-sm text-slate-600 sm:grid-cols-2">
            <p>
              <span className="font-medium text-slate-800">Account:</span>{" "}
              {selected.crm_accounts?.name ?? "—"}
            </p>
            <p>
              <span className="font-medium text-slate-800">Contact:</span>{" "}
              {selected.crm_contacts
                ? `${selected.crm_contacts.first_name} ${selected.crm_contacts.last_name}${selected.crm_contacts.email ? ` · ${selected.crm_contacts.email}` : ""}`
                : "—"}
            </p>
          </div>
          {quoteLines.isLoading ? (
            <p className="py-10 text-center text-sm text-slate-500">Loading line items…</p>
          ) : quoteLines.error ? (
            <p role="alert" className="py-4 text-sm text-red-700">
              Could not load quote lines: {quoteLines.error.message}
            </p>
          ) : (
            <>
              <div className="mt-8 overflow-x-auto">
                <table className="w-full min-w-[600px] text-left text-sm">
                  <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                    <tr>
                      {["Item", "Qty", "Unit price", "Discount", "Tax", "Total"].map((h) => (
                        <th key={h} className="px-2 py-3">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {quoteLines.data?.map((line) => (
                      <tr key={line.id}>
                        <td className="px-2 py-3">
                          <p className="font-medium">{line.name}</p>
                          {line.description && (
                            <p className="mt-1 text-xs text-slate-500">{line.description}</p>
                          )}
                        </td>
                        <td className="px-2 py-3">{line.quantity}</td>
                        <td className="px-2 py-3">{money(line.unit_price, selected.currency)}</td>
                        <td className="px-2 py-3">{Number(line.discount_percent)}%</td>
                        <td className="px-2 py-3">{Number(line.tax_rate)}%</td>
                        <td className="px-2 py-3 font-medium">
                          {money(line.line_total, selected.currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="ml-auto mt-5 max-w-sm space-y-2 text-sm">
                <div className="flex justify-between">
                  <span>Subtotal</span>
                  <span>{money(selected.subtotal, selected.currency)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Discount</span>
                  <span>−{money(selected.discount_amount, selected.currency)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Tax</span>
                  <span>{money(selected.tax_amount, selected.currency)}</span>
                </div>
                <div className="flex justify-between border-t border-slate-200 pt-3 text-base font-semibold">
                  <span>Total</span>
                  <span>{money(selected.total_amount, selected.currency)}</span>
                </div>
              </div>
            </>
          )}
          {selected.terms && (
            <section className="mt-8">
              <h3 className="font-semibold">Terms and conditions</h3>
              <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-600">
                {selected.terms}
              </p>
            </section>
          )}
          <QuoteInternalNotes notes={selected.notes} />
          <p className="mt-8 border-t border-slate-200 pt-4 text-xs text-slate-500">
            This quotation is a proposal and is not an invoice. Payment and fulfilment terms are
            governed by the agreement between the parties.
          </p>
        </article>
        <section className="print-hide mt-5 rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="font-semibold">Version history</h2>
          <p className="mt-1 text-sm text-slate-500">
            Saved quote versions are immutable snapshots.
          </p>
          {versions.isLoading ? (
            <p className="mt-3 text-sm text-slate-500">Loading versions…</p>
          ) : versions.error ? (
            <p role="alert" className="mt-3 text-sm text-red-700">
              Could not load versions: {versions.error.message}
            </p>
          ) : (
            <ol className="mt-3 divide-y divide-slate-100">
              {versions.data?.map((version) => (
                <li key={version.id} className="flex justify-between gap-3 py-3 text-sm">
                  <span>Version {version.version}</span>
                  <time className="text-slate-500">
                    {new Date(version.created_at).toLocaleString("en-IN")}
                  </time>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    );
  if (quotes.isLoading || role.isLoading) return <LoadingState label="Loading CRM quotations" />;
  const list = filtered;
  const createdThisMonth =
    quotes.data?.filter(
      (quote) =>
        new Date(quote.created_at).getMonth() === new Date().getMonth() &&
        new Date(quote.created_at).getFullYear() === new Date().getFullYear(),
    ) ?? [];
  const draftCount = quotes.data?.filter((quote) => quote.status === "draft").length ?? 0;
  const acceptedTotal =
    quotes.data
      ?.filter((quote) => quote.status === "accepted")
      .reduce(
        (sum, quote) => sum + (quote.currency === "INR" ? Number(quote.total_amount) : 0),
        0,
      ) ?? 0;
  return (
    <div className="mx-auto max-w-7xl">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="mb-2 text-xs font-medium tracking-widest text-violet-700">ORBIT CRM</p>
          <h1 className="text-[28px] font-semibold">Quotes & proposals</h1>
          <p className="mt-2 text-sm text-slate-600">
            Build versioned offers from your product catalogue and sales opportunities.
          </p>
        </div>
        {canManage && (
          <Button onClick={beginCreate}>
            <Plus className="size-4" />
            New quote
          </Button>
        )}
      </header>
      {errorText && (
        <p role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-800">
          {errorText}
        </p>
      )}
      <div className="mb-5 grid gap-4 sm:grid-cols-3">
        {[
          { title: "Drafts", value: String(draftCount) },
          { title: "Created this month", value: String(createdThisMonth.length) },
          { title: "Accepted value (INR)", value: money(acceptedTotal, "INR") },
        ].map((metric) => (
          <article className="rounded-xl border border-slate-200 bg-white p-5" key={metric.title}>
            <p className="text-sm text-slate-500">{metric.title}</p>
            <p className="mt-2 truncate text-2xl font-semibold">{metric.value}</p>
          </article>
        ))}
      </div>
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-5">
          <div>
            <h2 className="font-semibold">All CRM quotations</h2>
            <p className="mt-1 text-sm text-slate-500">
              {list.length} records · status changes are recorded in the quote audit log.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <label className="relative">
              <span className="sr-only">Search quotes</span>
              <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
              <input
                className={`${input} pl-9 sm:w-60`}
                placeholder="Search quotes"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
            <label>
              <span className="sr-only">Filter by quote status</span>
              <select
                className={input}
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="all">All statuses</option>
                {statuses.map((status) => (
                  <option key={status} value={status}>
                    {label(status)}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
        {list.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[850px] text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  {["Quote", "Customer", "Version", "Total", "Status", "Created"].map((heading) => (
                    <th key={heading} className="px-4 py-3 font-medium">
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {list.map((quote) => (
                  <tr
                    key={quote.id}
                    className="cursor-pointer hover:bg-violet-50"
                    onClick={() => setSelectedId(quote.id)}
                  >
                    <td className="px-4 py-4">
                      <p className="font-medium text-violet-800">
                        {quoteNo(
                          quote.quote_number,
                          preferences.data?.quote_number_prefix,
                          preferences.data?.number_padding,
                        )}
                      </p>
                      <p className="mt-1 text-xs text-slate-500">{quote.title}</p>
                    </td>
                    <td className="px-4 py-4">
                      {quote.crm_accounts?.name ??
                        (quote.crm_contacts
                          ? `${quote.crm_contacts.first_name} ${quote.crm_contacts.last_name}`
                          : "—")}
                    </td>
                    <td className="px-4 py-4">v{quote.version}</td>
                    <td className="px-4 py-4 font-medium">
                      {money(quote.total_amount, quote.currency)}
                    </td>
                    <td className="px-4 py-4">
                      <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs">
                        {label(quote.status)}
                      </span>
                    </td>
                    <td className="px-4 py-4 text-slate-500">
                      {new Date(quote.created_at).toLocaleDateString("en-IN")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="p-12 text-center">
            <FileText className="mx-auto mb-3 size-8 text-violet-700" />
            <p className="font-medium">No quotations found</p>
            <p className="mt-1 text-sm text-slate-500">
              {canManage
                ? "Create a draft quotation and print or save it as a PDF."
                : "You do not have access to CRM quotations."}
            </p>
            {canManage && !quotes.data?.length && (
              <Button className="mt-4" onClick={beginCreate}>
                <Plus className="size-4" />
                Create first quote
              </Button>
            )}
          </div>
        )}
      </section>
      <ModalDialog
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        labelledBy="crm-quote-editor-title"
        className="max-w-4xl"
      >
        <form onSubmit={(e) => void save(e)} className="space-y-4">
          <div className="flex justify-between gap-3">
            <div>
              <h2 id="crm-quote-editor-title" className="text-xl font-semibold">
                {editingId ? "Edit draft quotation" : "Create draft quotation"}
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                Saved quotes create immutable versions. Email summaries are available when the
                Resend provider is configured and the contact allows email.
              </p>
            </div>
            <Button type="button" variant="outline" onClick={() => setEditorOpen(false)}>
              Close
            </Button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm font-medium sm:col-span-2">
              Quote title
              <input
                required
                minLength={2}
                maxLength={180}
                className={`${input} mt-1`}
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
              />
            </label>
            <label className="text-sm font-medium">
              Account
              <select
                className={`${input} mt-1`}
                value={form.account_id}
                onChange={(e) =>
                  setForm({
                    ...form,
                    account_id: e.target.value,
                    contact_id:
                      contacts.data?.find((c) => c.id === form.contact_id)?.account_id ===
                      e.target.value
                        ? form.contact_id
                        : "",
                  })
                }
              >
                <option value="">No account</option>
                {accounts.data?.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm font-medium">
              Contact
              <select
                className={`${input} mt-1`}
                value={form.contact_id}
                onChange={(e) => {
                  const contact = contacts.data?.find((c) => c.id === e.target.value);
                  setForm({
                    ...form,
                    contact_id: e.target.value,
                    account_id: contact?.account_id ?? form.account_id,
                  });
                }}
              >
                <option value="">No contact</option>
                {contacts.data?.map((contact) => (
                  <option key={contact.id} value={contact.id}>
                    {contact.first_name} {contact.last_name}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm font-medium">
              Opportunity
              <select
                className={`${input} mt-1`}
                value={form.opportunity_id}
                onChange={(e) => {
                  const deal = opportunities.data?.find((item) => item.id === e.target.value);
                  setForm({
                    ...form,
                    opportunity_id: e.target.value,
                    account_id: deal?.account_id ?? form.account_id,
                    contact_id: deal?.contact_id ?? form.contact_id,
                    currency: deal?.currency ?? form.currency,
                  });
                }}
              >
                <option value="">No opportunity</option>
                {opportunities.data?.map((deal) => (
                  <option key={deal.id} value={deal.id}>
                    {deal.title}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm font-medium">
              Currency
              <select
                required
                className={`${input} mt-1`}
                value={form.currency}
                onChange={(e) => setForm({ ...form, currency: e.target.value })}
              >
                {[...new Set([form.currency, ...(preferences.data?.currencies ?? ["INR"])])].map(
                  (currency) => (
                    <option key={currency} value={currency}>
                      {currency}
                    </option>
                  ),
                )}
              </select>
            </label>
            <label className="text-sm font-medium">
              Valid until
              <input
                type="date"
                className={`${input} mt-1`}
                value={form.valid_until}
                onChange={(e) => setForm({ ...form, valid_until: e.target.value })}
              />
            </label>
          </div>
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold">Quote items</h3>
              <Button
                type="button"
                variant="outline"
                onClick={() => setLines((prev) => [...prev, emptyLine()])}
              >
                <Plus className="size-4" />
                Add custom item
              </Button>
            </div>
            {lines.map((line, index) => {
              const product = products.data?.find((item) => item.id === line.product_id);
              return (
                <div
                  key={`${line.product_id}-${index}`}
                  className="grid gap-2 rounded-lg border border-slate-200 p-3 sm:grid-cols-[minmax(150px,1fr)_72px_100px_86px_86px_auto]"
                >
                  <label className="text-xs font-medium text-slate-600">
                    Catalogue item
                    <select
                      className={`${input} mt-1`}
                      value={line.product_id}
                      onChange={(e) => {
                        const item = products.data?.find((p) => p.id === e.target.value);
                        setLines((prev) =>
                          prev.map((row, i) =>
                            i === index
                              ? {
                                  ...row,
                                  product_id: e.target.value,
                                  name: item?.name ?? row.name,
                                  sku: item?.sku ?? "",
                                  description: item?.description ?? row.description,
                                  unit_price: String(item?.unit_price ?? 0),
                                  tax_rate: String(item?.tax_rate ?? 0),
                                  discount_percent: "0",
                                }
                              : row,
                          ),
                        );
                      }}
                    >
                      <option value="">Custom line item</option>
                      {products.data
                        ?.filter((item) => item.currency === form.currency.toUpperCase())
                        .map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.name}
                          </option>
                        ))}
                    </select>
                    <input
                      className={`${input} mt-1`}
                      required
                      minLength={2}
                      maxLength={180}
                      placeholder="Item name"
                      value={line.name}
                      disabled={Boolean(line.product_id)}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((row, i) =>
                            i === index ? { ...row, name: e.target.value } : row,
                          ),
                        )
                      }
                    />
                  </label>
                  <label className="text-xs font-medium text-slate-600">
                    Qty
                    <input
                      required
                      type="number"
                      min="0.001"
                      step="0.001"
                      className={`${input} mt-1`}
                      value={line.quantity}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((row, i) =>
                            i === index ? { ...row, quantity: e.target.value } : row,
                          ),
                        )
                      }
                    />
                  </label>
                  <label className="text-xs font-medium text-slate-600">
                    Unit price
                    <input
                      required
                      type="number"
                      min="0"
                      step="0.01"
                      className={`${input} mt-1`}
                      value={line.unit_price}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((row, i) =>
                            i === index ? { ...row, unit_price: e.target.value } : row,
                          ),
                        )
                      }
                    />
                  </label>
                  <label className="text-xs font-medium text-slate-600">
                    Discount %
                    <input
                      required
                      type="number"
                      min="0"
                      max="100"
                      step="0.01"
                      disabled={product?.discount_eligible === false}
                      className={`${input} mt-1`}
                      value={line.discount_percent}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((row, i) =>
                            i === index ? { ...row, discount_percent: e.target.value } : row,
                          ),
                        )
                      }
                    />
                  </label>
                  <label className="text-xs font-medium text-slate-600">
                    Tax %
                    <input
                      required
                      type="number"
                      min="0"
                      max="100"
                      step="0.01"
                      className={`${input} mt-1`}
                      value={line.tax_rate}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((row, i) =>
                            i === index ? { ...row, tax_rate: e.target.value } : row,
                          ),
                        )
                      }
                    />
                  </label>
                  <Button
                    type="button"
                    variant="outline"
                    aria-label="Remove quote line"
                    disabled={lines.length === 1}
                    onClick={() => setLines((prev) => prev.filter((_, i) => i !== index))}
                  >
                    Remove
                  </Button>
                </div>
              );
            })}
          </div>
          <div className="ml-auto max-w-sm space-y-1 text-right text-sm">
            <p>Subtotal {money(subtotal, form.currency)}</p>
            <p>Discount −{money(discount, form.currency)}</p>
            <p>Tax {money(taxes, form.currency)}</p>
            <p className="border-t border-slate-200 pt-2 text-base font-semibold">
              Total {money(total, form.currency)}
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm font-medium">
              Terms and conditions
              <textarea
                maxLength={10000}
                className="mt-1 min-h-20 w-full rounded-lg border border-slate-200 p-3 text-sm"
                value={form.terms}
                onChange={(e) => setForm({ ...form, terms: e.target.value })}
              />
            </label>
            <label className="text-sm font-medium">
              Internal notes
              <textarea
                maxLength={10000}
                className="mt-1 min-h-20 w-full rounded-lg border border-slate-200 p-3 text-sm"
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
              />
            </label>
          </div>
          {errorText && (
            <p role="alert" className="text-sm text-red-700">
              {errorText}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setEditorOpen(false)}>
              Cancel
            </Button>
            <Button disabled={saving || Boolean(products.error)}>
              {saving ? "Saving version…" : "Save draft"}
            </Button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
