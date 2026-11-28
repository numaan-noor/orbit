import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, PackageCheck, ShoppingBag } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ErrorState, LoadingState } from "@/components/page-state";
import { useAuth } from "@/features/auth/auth-context";
import { useCrmMembershipRole, useCrmOrganisationPreferences } from "@/features/crm/crm-queries";
import { useOrganisations } from "@/features/organisations/organisation-context";
import { supabase } from "@/lib/supabase";

type Quote = {
  id: string;
  quote_number: number;
  title: string;
  currency: string;
  total_amount: number;
  created_by: string;
  status: string;
  crm_accounts: { name: string } | null;
};
type Order = {
  id: string;
  order_number: number;
  quote_id: string;
  status: string;
  currency: string;
  total_amount: number;
  expected_delivery_date: string | null;
  created_at: string;
  crm_quotes: { title: string; quote_number: number; crm_accounts: { name: string } | null };
};
type Line = {
  id: string;
  name: string;
  sku: string | null;
  description: string;
  quantity: number;
  unit_price: number;
  line_total: number;
};
const formattedNumber = (prefix: string, number: number, padding: number) =>
  `${prefix}${String(number).padStart(padding, "0")}`;

export default function SalesOrdersPage() {
  const { activeOrganisation, memberships } = useOrganisations();
  const { user } = useAuth();
  const orgId = activeOrganisation?.id;
  const cache = useQueryClient();
  const role = useCrmMembershipRole(orgId, user?.id);
  const preferences = useCrmOrganisationPreferences(orgId);
  const quotePrefix = preferences.data?.quote_number_prefix ?? "CRM-Q-";
  const orderPrefix = preferences.data?.order_number_prefix ?? "CRM-SO-";
  const numberPadding = preferences.data?.number_padding ?? 6;
  const quoteNumber = (number: number) => formattedNumber(quotePrefix, number, numberPadding);
  const orderNumber = (number: number) => formattedNumber(orderPrefix, number, numberPadding);
  const [selectedId, setSelectedId] = useState("");
  const [expectedDate, setExpectedDate] = useState("");
  const [busyQuoteId, setBusyQuoteId] = useState("");
  const [message, setMessage] = useState("");
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const canCreate =
    ["crm_admin", "sales_manager", "sales_representative"].includes(role.data ?? "") ||
    memberships.some(
      (member) => member.organisation_id === orgId && ["owner", "admin"].includes(member.role),
    );
  const orders = useQuery({
    queryKey: ["crm-sales-orders", orgId],
    enabled: Boolean(orgId && supabase),
    queryFn: async () => {
      if (!supabase || !orgId) throw new Error("Supabase is not configured.");
      const { data, error } = await supabase
        .from("crm_sales_orders")
        .select("*,crm_quotes(title,quote_number,crm_accounts(name))")
        .eq("organisation_id", orgId)
        .order("created_at", { ascending: false })
        .limit(200);
      if (error) throw error;
      return (data ?? []) as unknown as Order[];
    },
  });
  const acceptedQuotes = useQuery({
    queryKey: ["crm-accepted-quotes", orgId, orders.data?.length],
    enabled: Boolean(orgId && supabase),
    queryFn: async () => {
      if (!supabase || !orgId) throw new Error("Supabase is not configured.");
      const { data, error } = await supabase
        .from("crm_quotes")
        .select("id,quote_number,title,currency,total_amount,created_by,status,crm_accounts(name)")
        .eq("organisation_id", orgId)
        .eq("status", "accepted")
        .order("created_at", { ascending: false })
        .limit(200);
      if (error) throw error;
      const ordered = new Set((orders.data ?? []).map((order) => order.quote_id));
      return (data ?? []).filter((quote) => !ordered.has(quote.id)) as unknown as Quote[];
    },
  });
  const selected = orders.data?.find((order) => order.id === selectedId);
  const lines = useQuery({
    queryKey: ["crm-order-lines", orgId, selectedId],
    enabled: Boolean(orgId && selectedId && supabase),
    queryFn: async () => {
      if (!supabase || !orgId || !selectedId) return [];
      const { data, error } = await supabase
        .from("crm_sales_order_line_items")
        .select("id,name,sku,description,quantity,unit_price,line_total")
        .eq("organisation_id", orgId)
        .eq("order_id", selectedId)
        .order("created_at");
      if (error) throw error;
      return (data ?? []) as Line[];
    },
  });
  async function convert(quote: Quote) {
    if (!supabase || !orgId) return;
    setBusyQuoteId(quote.id);
    setMessage("");
    const { error } = await supabase.rpc("crm_convert_accepted_quote_to_order", {
      target_organisation_id: orgId,
      target_quote_id: quote.id,
      target_expected_delivery_date: expectedDate || null,
    });
    if (error) setMessage(error.message);
    else {
      setMessage(`${quoteNumber(quote.quote_number)} converted to a sales order.`);
      await Promise.all([
        cache.invalidateQueries({ queryKey: ["crm-sales-orders", orgId] }),
        cache.invalidateQueries({ queryKey: ["crm-accepted-quotes", orgId] }),
      ]);
    }
    setBusyQuoteId("");
  }
  async function changeStatus(nextStatus: string) {
    if (!supabase || !orgId || !selected) return;
    setUpdatingStatus(true);
    setMessage("");
    const { error } = await supabase.rpc("crm_update_sales_order_status", {
      target_organisation_id: orgId,
      target_order_id: selected.id,
      next_status: nextStatus,
    });
    if (error) setMessage(error.message);
    else {
      await cache.invalidateQueries({ queryKey: ["crm-sales-orders", orgId] });
      setMessage("Sales order status updated.");
    }
    setUpdatingStatus(false);
  }
  const money = (amount: number, currency: string) =>
    new Intl.NumberFormat("en-IN", { style: "currency", currency }).format(Number(amount));
  if (!supabase)
    return (
      <ErrorState
        title="Supabase is not configured"
        message="Configure the public Supabase URL and anon key to access sales orders."
      />
    );
  if (orders.isLoading) return <LoadingState label="Loading sales orders" />;
  if (orders.isError)
    return <ErrorState title="Could not load sales orders" message={orders.error.message} />;
  if (selected)
    return (
      <section className="space-y-6">
        <Button variant="outline" onClick={() => setSelectedId("")}>
          <ArrowLeft className="mr-2 size-4" /> All sales orders
        </Button>
        <header className="rounded-2xl border border-slate-200 bg-white p-6">
          <div className="flex items-center gap-3">
            <PackageCheck className="size-6 text-violet-600" />
            <div>
              <p className="text-sm text-slate-500">Sales order</p>
              <h1 className="text-2xl font-semibold">
                {orderNumber(selected.order_number)} · {selected.crm_quotes.title}
              </h1>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-3 text-sm text-slate-500">
            <span>{selected.crm_quotes.crm_accounts?.name ?? "No account"}</span>
            <span>·</span>
            <span>Expected delivery {selected.expected_delivery_date ?? "Not set"}</span>
            <label className="ml-auto flex items-center gap-2 font-medium text-slate-700">
              Status
              <select
                aria-label="Sales order status"
                disabled={updatingStatus || ["fulfilled", "cancelled"].includes(selected.status)}
                value={selected.status}
                onChange={(event) => void changeStatus(event.target.value)}
                className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-sm"
              >
                <option value="confirmed">Confirmed</option>
                <option value="processing">Processing</option>
                {selected.status === "processing" && (
                  <>
                    <option value="fulfilled">Fulfilled</option>
                    <option value="cancelled">Cancelled</option>
                  </>
                )}
              </select>
            </label>
          </div>
        </header>
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-slate-500">
              <tr>
                <th className="p-4">Product or service</th>
                <th className="p-4">SKU</th>
                <th className="p-4 text-right">Quantity</th>
                <th className="p-4 text-right">Unit price</th>
                <th className="p-4 text-right">Line total</th>
              </tr>
            </thead>
            <tbody>
              {(lines.data ?? []).map((line) => (
                <tr key={line.id} className="border-t">
                  <td className="p-4 font-medium">
                    {line.name}
                    <p className="text-xs text-slate-500">{line.description}</p>
                  </td>
                  <td className="p-4">{line.sku ?? "—"}</td>
                  <td className="p-4 text-right">{line.quantity}</td>
                  <td className="p-4 text-right">{money(line.unit_price, selected.currency)}</td>
                  <td className="p-4 text-right">{money(line.line_total, selected.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="border-t p-4 text-right text-lg font-semibold">
            Total {money(selected.total_amount, selected.currency)}
          </div>
        </div>
      </section>
    );
  return (
    <section className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-violet-700">ORBIT CRM</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight text-slate-900">
            Sales orders
          </h1>
          <p className="mt-2 text-sm text-slate-500">
            Convert accepted proposals into fulfilment orders. Orders are separate from invoices and
            payments.
          </p>
        </div>
        <span className="rounded-lg bg-slate-100 px-3 py-2 text-sm text-slate-600">
          {orders.data?.length ?? 0} orders
        </span>
      </header>
      {message && (
        <p role="status" className="rounded-lg bg-violet-50 p-3 text-sm text-violet-900">
          {message}
        </p>
      )}
      <div className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="mb-4 flex items-center gap-2">
          <ShoppingBag className="size-5 text-violet-600" />
          <h2 className="font-semibold">Accepted quotations ready to order</h2>
        </div>
        <label className="mb-4 flex max-w-xs flex-col gap-1 text-xs font-medium text-slate-600">
          Expected delivery date
          <input
            type="date"
            value={expectedDate}
            onChange={(event) => setExpectedDate(event.target.value)}
            className="h-10 rounded-lg border border-slate-200 px-3 text-sm"
          />
        </label>
        {acceptedQuotes.isLoading ? (
          <LoadingState label="Loading accepted quotations" />
        ) : acceptedQuotes.data?.length ? (
          <div className="divide-y">
            {acceptedQuotes.data.map((quote) => (
              <div
                key={quote.id}
                className="flex flex-wrap items-center justify-between gap-3 py-4"
              >
                <div>
                  <p className="font-medium">
                    {quoteNumber(quote.quote_number)} · {quote.title}
                  </p>
                  <p className="text-sm text-slate-500">
                    {quote.crm_accounts?.name ?? "No account"} ·{" "}
                    {money(quote.total_amount, quote.currency)}
                  </p>
                </div>
                {canCreate && (
                  <Button disabled={Boolean(busyQuoteId)} onClick={() => void convert(quote)}>
                    {busyQuoteId === quote.id ? "Creating order…" : "Create sales order"}
                  </Button>
                )}
              </div>
            ))}
          </div>
        ) : (
          <p className="rounded-lg bg-slate-50 p-4 text-sm text-slate-500">
            No accepted quotations are waiting to become orders.
          </p>
        )}
      </div>
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="border-b p-5">
          <h2 className="font-semibold">Order history</h2>
          <p className="mt-1 text-sm text-slate-500">Persisted orders for this organisation</p>
        </div>
        {orders.data?.length ? (
          <div className="divide-y">
            {orders.data.map((order) => (
              <button
                key={order.id}
                onClick={() => setSelectedId(order.id)}
                className="flex w-full items-center justify-between gap-4 p-5 text-left hover:bg-slate-50"
              >
                <span>
                  <span className="block font-medium">
                    {orderNumber(order.order_number)} · {order.crm_quotes.title}
                  </span>
                  <span className="mt-1 block text-sm text-slate-500">
                    {quoteNumber(order.crm_quotes.quote_number)} ·{" "}
                    {order.crm_quotes.crm_accounts?.name ?? "No account"} · {order.status}
                  </span>
                </span>
                <span className="font-semibold">{money(order.total_amount, order.currency)}</span>
              </button>
            ))}
          </div>
        ) : (
          <p className="p-8 text-center text-sm text-slate-500">
            Sales orders created from accepted CRM quotations will appear here.
          </p>
        )}
      </div>
    </section>
  );
}
