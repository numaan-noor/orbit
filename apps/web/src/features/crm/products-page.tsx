import { useMemo, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Boxes, Plus, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ModalDialog } from "@/components/ui/dialog";
import { ErrorState, LoadingState } from "@/components/page-state";
import { useAuth } from "@/features/auth/auth-context";
import { useCrmMembershipRole } from "@/features/crm/crm-queries";
import { useOrganisations } from "@/features/organisations/organisation-context";
import { supabase } from "@/lib/supabase";

type Product = {
  id: string;
  name: string;
  sku: string | null;
  description: string;
  category: string;
  product_type: "product" | "service";
  unit_price: number;
  currency: string;
  tax_rate: number;
  discount_eligible: boolean;
  status: "active" | "inactive";
};
type ProductForm = Omit<Product, "id" | "unit_price" | "tax_rate" | "sku"> & {
  unit_price: string;
  tax_rate: string;
  sku: string;
};
const blank: ProductForm = {
  name: "",
  sku: "",
  description: "",
  category: "",
  product_type: "product",
  unit_price: "0",
  currency: "INR",
  tax_rate: "0",
  discount_eligible: true,
  status: "active",
};
const field = "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm";
export default function ProductsPage() {
  const { activeOrganisation, memberships } = useOrganisations();
  const { user } = useAuth();
  const orgId = activeOrganisation?.id;
  const queryClient = useQueryClient();
  const role = useCrmMembershipRole(orgId, user?.id);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("active");
  const [editing, setEditing] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<ProductForm>(blank);
  const [errorText, setErrorText] = useState("");
  const [saving, setSaving] = useState(false);
  const products = useQuery({
    queryKey: ["crm-products", orgId],
    enabled: Boolean(orgId && supabase),
    queryFn: async () => {
      if (!supabase || !orgId) throw new Error("Supabase is not configured.");
      const { data, error } = await supabase
        .from("crm_products")
        .select("*")
        .eq("organisation_id", orgId)
        .order("name")
        .limit(1000);
      if (error) throw error;
      return (data ?? []) as Product[];
    },
  });
  const canManage =
    role.data === "crm_admin" ||
    memberships.some(
      (member) => member.organisation_id === orgId && ["owner", "admin"].includes(member.role),
    );
  const rows = useMemo(
    () =>
      (products.data ?? []).filter(
        (item) =>
          (statusFilter === "all" || item.status === statusFilter) &&
          (!search.trim() ||
            `${item.name} ${item.sku ?? ""} ${item.category}`
              .toLowerCase()
              .includes(search.trim().toLowerCase())),
      ),
    [products.data, search, statusFilter],
  );
  function begin(product?: Product) {
    setErrorText("");
    setEditing(product?.id ?? null);
    setForm(
      product
        ? {
            name: product.name,
            sku: product.sku ?? "",
            description: product.description,
            category: product.category,
            product_type: product.product_type,
            unit_price: String(product.unit_price),
            currency: product.currency,
            tax_rate: String(product.tax_rate),
            discount_eligible: product.discount_eligible,
            status: product.status,
          }
        : blank,
    );
    setOpen(true);
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !orgId || !user) return;
    const price = Number(form.unit_price);
    const tax = Number(form.tax_rate);
    if (!Number.isFinite(price) || price < 0 || !Number.isFinite(tax) || tax < 0 || tax > 100) {
      setErrorText("Enter a valid price and tax rate from 0 to 100%.");
      return;
    }
    setSaving(true);
    setErrorText("");
    const payload = {
      ...form,
      name: form.name.trim(),
      sku: form.sku.trim() || null,
      description: form.description.trim(),
      category: form.category.trim(),
      unit_price: price,
      tax_rate: tax,
      currency: form.currency.toUpperCase(),
    };
    const result = editing
      ? await supabase
          .from("crm_products")
          .update(payload)
          .eq("organisation_id", orgId)
          .eq("id", editing)
      : await supabase
          .from("crm_products")
          .insert({ ...payload, organisation_id: orgId, created_by: user.id });
    if (result.error) setErrorText(result.error.message);
    else {
      setOpen(false);
      await queryClient.invalidateQueries({ queryKey: ["crm-products", orgId] });
    }
    setSaving(false);
  }
  async function setStatus(product: Product, status: Product["status"]) {
    if (!supabase || !orgId) return;
    setErrorText("");
    const { error } = await supabase
      .from("crm_products")
      .update({ status })
      .eq("organisation_id", orgId)
      .eq("id", product.id);
    if (error) setErrorText(error.message);
    else await queryClient.invalidateQueries({ queryKey: ["crm-products", orgId] });
  }
  if (products.isLoading || role.isLoading)
    return <LoadingState label="Loading product catalogue" />;
  if (products.error || role.error)
    return (
      <ErrorState
        title="Product catalogue could not be loaded"
        message={(products.error ?? role.error)?.message}
        onRetry={() => {
          void products.refetch();
          void role.refetch();
        }}
      />
    );
  const money = (amount: number, currency: string) =>
    new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency,
      maximumFractionDigits: 2,
    }).format(Number(amount));
  return (
    <div className="mx-auto max-w-7xl">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="mb-2 text-xs font-medium tracking-widest text-violet-700">ORBIT CRM</p>
          <h1 className="text-[28px] font-semibold">Products & services</h1>
          <p className="mt-2 text-sm text-slate-600">
            Maintain the catalogue used to price sales opportunities.
          </p>
        </div>
        {canManage && (
          <Button onClick={() => begin()}>
            <Plus className="size-4" /> New item
          </Button>
        )}
      </header>
      {errorText && !open && (
        <p role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-800">
          {errorText}
        </p>
      )}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-5">
          <div>
            <h2 className="font-semibold">Catalogue</h2>
            <p className="mt-1 text-sm text-slate-500">{products.data?.length ?? 0} items</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <label className="relative">
              <span className="sr-only">Search products</span>
              <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
              <input
                className={`${field} pl-9 sm:w-64`}
                placeholder="Search name, SKU, category"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
            <label>
              <span className="sr-only">Filter products by status</span>
              <select
                className={field}
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
                <option value="all">All statuses</option>
              </select>
            </label>
          </div>
        </div>
        {rows.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[850px] text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  {[
                    "Name",
                    "Type",
                    "SKU",
                    "Category",
                    "Unit price",
                    "Tax",
                    "Status",
                    ...(canManage ? ["Actions"] : []),
                  ].map((name) => (
                    <th className="px-4 py-3 font-medium" key={name}>
                      {name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((product) => (
                  <tr key={product.id}>
                    <td className="px-4 py-4">
                      <p className="font-medium">{product.name}</p>
                      {product.description && (
                        <p className="mt-1 max-w-72 truncate text-xs text-slate-500">
                          {product.description}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-4">{product.product_type}</td>
                    <td className="px-4 py-4">{product.sku ?? "—"}</td>
                    <td className="px-4 py-4">{product.category || "—"}</td>
                    <td className="px-4 py-4">{money(product.unit_price, product.currency)}</td>
                    <td className="px-4 py-4">{Number(product.tax_rate)}%</td>
                    <td className="px-4 py-4">{product.status}</td>
                    {canManage && (
                      <td className="px-4 py-4">
                        <div className="flex gap-1">
                          <button
                            className="rounded px-2 py-1 text-xs text-violet-700 hover:bg-violet-50"
                            onClick={() => begin(product)}
                          >
                            Edit
                          </button>
                          <button
                            className="rounded px-2 py-1 text-xs text-slate-600 hover:bg-slate-100"
                            onClick={() =>
                              void setStatus(
                                product,
                                product.status === "active" ? "inactive" : "active",
                              )
                            }
                          >
                            {product.status === "active" ? "Deactivate" : "Activate"}
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="p-12 text-center">
            <Boxes className="mx-auto mb-3 size-8 text-violet-700" />
            <p className="font-medium">No catalogue items found</p>
            <p className="mt-1 text-sm text-slate-500">
              {canManage
                ? "Add products and services to use as opportunity line items."
                : "No active catalogue items are available."}
            </p>
            {canManage && !products.data?.length && (
              <Button className="mt-4" onClick={() => begin()}>
                Add first item
              </Button>
            )}
          </div>
        )}
      </section>
      <ModalDialog open={open} onClose={() => setOpen(false)} labelledBy="product-form-title">
        <form onSubmit={(e) => void save(e)} className="space-y-4">
          <h2 id="product-form-title" className="text-xl font-semibold">
            {editing ? "Edit catalogue item" : "Create catalogue item"}
          </h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="text-sm font-medium sm:col-span-2">
              Name
              <input
                required
                minLength={2}
                maxLength={180}
                className={`${field} mt-1`}
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </label>
            <label className="text-sm font-medium">
              Type
              <select
                className={`${field} mt-1`}
                value={form.product_type}
                onChange={(e) =>
                  setForm({ ...form, product_type: e.target.value as ProductForm["product_type"] })
                }
              >
                <option value="product">Product</option>
                <option value="service">Service</option>
              </select>
            </label>
            <label className="text-sm font-medium">
              SKU
              <input
                maxLength={80}
                className={`${field} mt-1`}
                value={form.sku}
                onChange={(e) => setForm({ ...form, sku: e.target.value })}
              />
            </label>
            <label className="text-sm font-medium">
              Category
              <input
                maxLength={100}
                className={`${field} mt-1`}
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
              />
            </label>
            <label className="text-sm font-medium">
              Status
              <select
                className={`${field} mt-1`}
                value={form.status}
                onChange={(e) =>
                  setForm({ ...form, status: e.target.value as ProductForm["status"] })
                }
              >
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </label>
            <label className="text-sm font-medium">
              Unit price
              <input
                required
                type="number"
                min="0"
                step="0.01"
                className={`${field} mt-1`}
                value={form.unit_price}
                onChange={(e) => setForm({ ...form, unit_price: e.target.value })}
              />
            </label>
            <label className="text-sm font-medium">
              Currency
              <input
                required
                pattern="[A-Za-z]{3}"
                maxLength={3}
                className={`${field} mt-1`}
                value={form.currency}
                onChange={(e) => setForm({ ...form, currency: e.target.value.toUpperCase() })}
              />
            </label>
            <label className="text-sm font-medium">
              Tax rate %
              <input
                required
                type="number"
                min="0"
                max="100"
                step="0.01"
                className={`${field} mt-1`}
                value={form.tax_rate}
                onChange={(e) => setForm({ ...form, tax_rate: e.target.value })}
              />
            </label>
            <label className="flex items-center gap-2 text-sm font-medium">
              <input
                type="checkbox"
                checked={form.discount_eligible}
                onChange={(e) => setForm({ ...form, discount_eligible: e.target.checked })}
              />{" "}
              Discounts allowed
            </label>
            <label className="text-sm font-medium sm:col-span-2">
              Description
              <textarea
                maxLength={10000}
                className="mt-1 min-h-20 w-full rounded-lg border border-slate-200 p-3 text-sm"
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
              />
            </label>
          </div>
          {errorText && (
            <p role="alert" className="text-sm text-red-700">
              {errorText}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button disabled={saving}>{saving ? "Saving…" : "Save item"}</Button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
