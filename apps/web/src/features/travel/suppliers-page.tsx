import { useMemo, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Building2, Plus, Search, Trash2 } from "lucide-react";
import { useAuth } from "@/features/auth/auth-context";
import { useOrganisations } from "@/features/organisations/organisation-context";
import { ErrorState, LoadingState } from "@/components/page-state";
import { ModalDialog } from "@/components/ui/dialog";
import { formatSupplierType } from "@/features/travel/travel-ui";
import {
  type TravelSupplier,
  type TravelSupplierType,
  useTravelSuppliers,
} from "@/features/travel/travel-queries";
import { supabase } from "@/lib/supabase";

const SUPPLIER_TYPES: TravelSupplierType[] = [
  "hotel",
  "airline",
  "transport",
  "activity_operator",
  "dmc",
  "visa_insurance",
  "other",
];

type SupplierFormState = {
  name: string;
  supplier_type: TravelSupplierType;
  status: "active" | "inactive";
  contact_name: string;
  contact_email: string;
  contact_phone: string;
  country: string;
  city: string;
  notes: string;
};

const EMPTY_SUPPLIER_FORM: SupplierFormState = {
  name: "",
  supplier_type: "hotel",
  status: "active",
  contact_name: "",
  contact_email: "",
  contact_phone: "",
  country: "",
  city: "",
  notes: "",
};

/** Tenant-scoped Travel supplier directory connected to `public.travel_suppliers`. */
export function TravelSuppliersPage() {
  const { user } = useAuth();
  const { activeOrganisation: currentOrg } = useOrganisations();
  const queryClient = useQueryClient();
  const { data: suppliers, isLoading, error, refetch } = useTravelSuppliers(currentOrg?.id);

  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<"all" | TravelSupplierType>("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive">("all");
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<TravelSupplier | null>(null);
  const [form, setForm] = useState<SupplierFormState>(EMPTY_SUPPLIER_FORM);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: "success" | "error"; text: string } | null>(
    null,
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (suppliers ?? []).filter((supplier) => {
      const matchesType = typeFilter === "all" || supplier.supplier_type === typeFilter;
      const matchesStatus = statusFilter === "all" || supplier.status === statusFilter;
      const matchesQuery =
        !q ||
        supplier.name.toLowerCase().includes(q) ||
        supplier.contact_name.toLowerCase().includes(q) ||
        supplier.contact_email.toLowerCase().includes(q) ||
        supplier.city.toLowerCase().includes(q) ||
        supplier.country.toLowerCase().includes(q);
      return matchesType && matchesStatus && matchesQuery;
    });
  }, [suppliers, query, typeFilter, statusFilter]);

  if (isLoading) return <LoadingState label="Loading supplier directory" />;
  if (error) {
    return (
      <ErrorState
        title="Could not load suppliers"
        message={error.message}
        onRetry={() => refetch()}
      />
    );
  }

  function openCreateModal() {
    setEditing(null);
    setForm(EMPTY_SUPPLIER_FORM);
    setFormError(null);
    setModalOpen(true);
  }

  function openEditModal(supplier: TravelSupplier) {
    setEditing(supplier);
    setForm({
      name: supplier.name,
      supplier_type: supplier.supplier_type,
      status: supplier.status,
      contact_name: supplier.contact_name,
      contact_email: supplier.contact_email,
      contact_phone: supplier.contact_phone ?? "",
      country: supplier.country,
      city: supplier.city,
      notes: supplier.notes,
    });
    setFormError(null);
    setModalOpen(true);
  }

  async function handleSave(event: FormEvent) {
    event.preventDefault();
    if (!supabase || !currentOrg || !user) return;
    setFormError(null);

    const name = form.name.trim();
    if (!name) {
      setFormError("Supplier name is required.");
      return;
    }

    setSaving(true);
    try {
      const payload = {
        name,
        supplier_type: form.supplier_type,
        status: form.status,
        contact_name: form.contact_name.trim(),
        contact_email: form.contact_email.trim(),
        contact_phone: form.contact_phone.trim() || null,
        country: form.country.trim(),
        city: form.city.trim(),
        notes: form.notes.trim(),
      };
      if (editing) {
        const { error: updateError } = await supabase
          .from("travel_suppliers")
          .update(payload)
          .eq("id", editing.id)
          .eq("organisation_id", currentOrg.id);
        if (updateError) throw updateError;
        setFeedback({ kind: "success", text: `Updated supplier ${name}.` });
      } else {
        const { error: insertError } = await supabase.from("travel_suppliers").insert({
          organisation_id: currentOrg.id,
          ...payload,
          created_by: user.id,
        });
        if (insertError) throw insertError;
        setFeedback({ kind: "success", text: `Added supplier ${name}.` });
      }
      await queryClient.invalidateQueries({ queryKey: ["travel-suppliers", currentOrg.id] });
      await queryClient.invalidateQueries({
        queryKey: ["travel-dashboard-summary", currentOrg.id],
      });
      setModalOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Could not save supplier.");
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleStatus(supplier: TravelSupplier) {
    if (!supabase || !currentOrg) return;
    setFeedback(null);
    const nextStatus = supplier.status === "active" ? "inactive" : "active";
    const { error: updateError } = await supabase
      .from("travel_suppliers")
      .update({ status: nextStatus })
      .eq("id", supplier.id)
      .eq("organisation_id", currentOrg.id);
    if (updateError) {
      setFeedback({ kind: "error", text: updateError.message });
      return;
    }
    setFeedback({
      kind: "success",
      text: `${supplier.name} marked ${nextStatus}.`,
    });
    await queryClient.invalidateQueries({ queryKey: ["travel-suppliers", currentOrg.id] });
    await queryClient.invalidateQueries({ queryKey: ["travel-dashboard-summary", currentOrg.id] });
  }

  async function handleDelete(supplier: TravelSupplier) {
    if (!supabase || !currentOrg) return;
    setFeedback(null);
    const { error: deleteError } = await supabase
      .from("travel_suppliers")
      .delete()
      .eq("id", supplier.id)
      .eq("organisation_id", currentOrg.id);
    if (deleteError) {
      setFeedback({ kind: "error", text: deleteError.message });
      return;
    }
    setFeedback({ kind: "success", text: `Removed supplier ${supplier.name}.` });
    await queryClient.invalidateQueries({ queryKey: ["travel-suppliers", currentOrg.id] });
    await queryClient.invalidateQueries({ queryKey: ["travel-dashboard-summary", currentOrg.id] });
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Supplier directory</h2>
          <p className="text-sm text-slate-500">
            Hotels, airlines, DMCs, and transport partners approved for{" "}
            {currentOrg?.name ?? "this workspace"}.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[#7860db] px-4 text-sm font-medium text-white shadow-sm hover:bg-[#6a52cf]"
        >
          <Plus className="size-4" aria-hidden /> New supplier
        </button>
      </div>

      {feedback ? (
        <div
          role={feedback.kind === "error" ? "alert" : "status"}
          className={`rounded-xl border px-4 py-3 text-sm ${
            feedback.kind === "error"
              ? "border-rose-200 bg-rose-50 text-rose-800"
              : "border-emerald-200 bg-emerald-50 text-emerald-800"
          }`}
        >
          {feedback.text}
        </div>
      ) : null}

      <section className="overflow-hidden rounded-xl border border-[#e6e8ef] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#eceef4] px-5 py-4">
          <div className="flex flex-wrap items-center gap-2">
            {(["all", "active", "inactive"] as const).map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => setStatusFilter(status)}
                className={`min-h-9 rounded-lg px-3 text-xs font-medium capitalize transition-colors ${
                  statusFilter === status
                    ? "bg-[#efebf8] text-[#6d54d4]"
                    : "text-slate-500 hover:bg-slate-50"
                }`}
              >
                {status}
              </button>
            ))}
            <select
              aria-label="Filter by supplier type"
              value={typeFilter}
              onChange={(event) => setTypeFilter(event.target.value as "all" | TravelSupplierType)}
              className="min-h-9 rounded-lg border border-[#e4e6ee] bg-white px-2.5 text-xs font-medium text-slate-700 outline-none focus:border-[#7860db]"
            >
              <option value="all">All categories</option>
              {SUPPLIER_TYPES.map((type) => (
                <option key={type} value={type}>
                  {formatSupplierType(type)}
                </option>
              ))}
            </select>
          </div>

          <label className="relative w-full sm:w-64">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400"
              aria-hidden
            />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search supplier or city"
              aria-label="Search suppliers"
              className="min-h-11 w-full rounded-lg border border-[#e4e6ee] bg-[#fafbfe] pr-3 pl-9 text-sm text-slate-900 outline-none focus:border-[#7860db]"
            />
          </label>
        </div>

        {filtered.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px] text-left text-sm">
              <thead className="bg-[#fafbfe] text-xs text-slate-500">
                <tr>
                  <th className="px-5 py-3.5 font-medium">Supplier</th>
                  <th className="px-5 py-3.5 font-medium">Category</th>
                  <th className="px-5 py-3.5 font-medium">Primary contact</th>
                  <th className="px-5 py-3.5 font-medium">Location</th>
                  <th className="px-5 py-3.5 font-medium">Status</th>
                  <th className="px-5 py-3.5 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((supplier) => (
                  <tr key={supplier.id} className="border-t border-[#eff0f5] hover:bg-[#fcfbff]">
                    <td className="px-5 py-3.5 font-medium text-slate-900">{supplier.name}</td>
                    <td className="px-5 py-3.5 text-slate-600">
                      {formatSupplierType(supplier.supplier_type)}
                    </td>
                    <td className="px-5 py-3.5">
                      <p className="text-slate-700">{supplier.contact_name || "—"}</p>
                      <p className="text-xs text-slate-500">
                        {supplier.contact_email || supplier.contact_phone || "No contact info"}
                      </p>
                    </td>
                    <td className="px-5 py-3.5 text-slate-600">
                      {[supplier.city, supplier.country].filter(Boolean).join(", ") || "—"}
                    </td>
                    <td className="px-5 py-3.5">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium capitalize ${
                          supplier.status === "active"
                            ? "bg-emerald-50 text-emerald-800"
                            : "bg-slate-100 text-slate-600"
                        }`}
                      >
                        <span className="size-1.5 rounded-full bg-current" /> {supplier.status}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleToggleStatus(supplier)}
                          className="min-h-9 rounded-lg border border-[#e4e6ee] px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          {supplier.status === "active" ? "Deactivate" : "Activate"}
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditModal(supplier)}
                          className="min-h-9 rounded-lg border border-[#e4e6ee] px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete ${supplier.name}`}
                          onClick={() => handleDelete(supplier)}
                          className="inline-flex min-h-9 items-center rounded-lg border border-[#e4e6ee] px-2.5 text-xs font-medium text-rose-700 hover:bg-rose-50"
                        >
                          <Trash2 className="size-3.5" aria-hidden />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : suppliers?.length ? (
          <p className="p-10 text-center text-sm text-slate-500">
            No suppliers match your filters.
          </p>
        ) : (
          <div className="p-10 text-center">
            <Building2 className="mx-auto mb-3 size-8 text-violet-700" aria-hidden />
            <p className="font-medium text-slate-900">No suppliers configured yet</p>
            <p className="mt-1 text-sm text-slate-500">
              Add hotels, DMCs, airlines, or ground operators so they can be assigned to bookings.
            </p>
          </div>
        )}
      </section>

      <ModalDialog
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        labelledBy="travel-supplier-dialog-title"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="travel-supplier-dialog-title" className="text-xl font-semibold text-slate-900">
              {editing ? "Edit supplier" : "New supplier"}
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Only active suppliers can be newly allocated to bookings.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setModalOpen(false)}
            className="min-h-10 rounded-lg px-3 text-sm font-medium text-slate-500 hover:bg-slate-100"
          >
            Close
          </button>
        </div>

        <form onSubmit={handleSave} className="mt-5 grid gap-4 sm:grid-cols-2">
          <label className="grid gap-1.5 text-sm sm:col-span-2">
            <span className="font-medium text-slate-700">Supplier name *</span>
            <input
              required
              value={form.name}
              onChange={(event) => setForm({ ...form, name: event.target.value })}
              className="min-h-11 rounded-lg border border-[#e4e6ee] px-3 outline-none focus:border-[#7860db]"
            />
          </label>
          <label className="grid gap-1.5 text-sm">
            <span className="font-medium text-slate-700">Category</span>
            <select
              value={form.supplier_type}
              onChange={(event) =>
                setForm({ ...form, supplier_type: event.target.value as TravelSupplierType })
              }
              className="min-h-11 rounded-lg border border-[#e4e6ee] px-3 outline-none focus:border-[#7860db]"
            >
              {SUPPLIER_TYPES.map((type) => (
                <option key={type} value={type}>
                  {formatSupplierType(type)}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1.5 text-sm">
            <span className="font-medium text-slate-700">Status</span>
            <select
              value={form.status}
              onChange={(event) =>
                setForm({ ...form, status: event.target.value as "active" | "inactive" })
              }
              className="min-h-11 rounded-lg border border-[#e4e6ee] px-3 outline-none focus:border-[#7860db]"
            >
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          </label>
          <label className="grid gap-1.5 text-sm">
            <span className="font-medium text-slate-700">Contact person</span>
            <input
              value={form.contact_name}
              onChange={(event) => setForm({ ...form, contact_name: event.target.value })}
              className="min-h-11 rounded-lg border border-[#e4e6ee] px-3 outline-none focus:border-[#7860db]"
            />
          </label>
          <label className="grid gap-1.5 text-sm">
            <span className="font-medium text-slate-700">Contact email</span>
            <input
              type="email"
              value={form.contact_email}
              onChange={(event) => setForm({ ...form, contact_email: event.target.value })}
              className="min-h-11 rounded-lg border border-[#e4e6ee] px-3 outline-none focus:border-[#7860db]"
            />
          </label>
          <label className="grid gap-1.5 text-sm">
            <span className="font-medium text-slate-700">Contact phone</span>
            <input
              value={form.contact_phone}
              onChange={(event) => setForm({ ...form, contact_phone: event.target.value })}
              className="min-h-11 rounded-lg border border-[#e4e6ee] px-3 outline-none focus:border-[#7860db]"
            />
          </label>
          <label className="grid gap-1.5 text-sm">
            <span className="font-medium text-slate-700">City</span>
            <input
              value={form.city}
              onChange={(event) => setForm({ ...form, city: event.target.value })}
              className="min-h-11 rounded-lg border border-[#e4e6ee] px-3 outline-none focus:border-[#7860db]"
            />
          </label>
          <label className="grid gap-1.5 text-sm sm:col-span-2">
            <span className="font-medium text-slate-700">Country</span>
            <input
              value={form.country}
              onChange={(event) => setForm({ ...form, country: event.target.value })}
              className="min-h-11 rounded-lg border border-[#e4e6ee] px-3 outline-none focus:border-[#7860db]"
            />
          </label>
          <label className="grid gap-1.5 text-sm sm:col-span-2">
            <span className="font-medium text-slate-700">Contract terms & notes</span>
            <textarea
              rows={3}
              value={form.notes}
              onChange={(event) => setForm({ ...form, notes: event.target.value })}
              className="rounded-lg border border-[#e4e6ee] p-3 outline-none focus:border-[#7860db]"
            />
          </label>
          {formError ? (
            <p role="alert" className="text-sm text-rose-700 sm:col-span-2">
              {formError}
            </p>
          ) : null}
          <div className="flex justify-end gap-3 pt-2 sm:col-span-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="min-h-11 rounded-lg border border-[#e4e6ee] px-4 text-sm font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-11 rounded-lg bg-[#7860db] px-5 text-sm font-medium text-white hover:bg-[#6a52cf] disabled:opacity-60"
            >
              {saving ? "Saving…" : editing ? "Save supplier" : "Create supplier"}
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}

export default TravelSuppliersPage;
