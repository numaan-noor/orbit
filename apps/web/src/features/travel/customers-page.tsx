import { useMemo, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Plus, Search, Trash2, Users } from "lucide-react";
import { useAuth } from "@/features/auth/auth-context";
import { useOrganisations } from "@/features/organisations/organisation-context";
import { ErrorState, LoadingState } from "@/components/page-state";
import { ModalDialog } from "@/components/ui/dialog";
import { formatTravelDate } from "@/features/travel/travel-ui";
import { type TravelCustomer, useTravelCustomers } from "@/features/travel/travel-queries";
import { supabase } from "@/lib/supabase";

type CustomerFormState = {
  full_name: string;
  email: string;
  phone: string;
  passport_number: string;
  nationality: string;
  notes: string;
};

const EMPTY_CUSTOMER_FORM: CustomerFormState = {
  full_name: "",
  email: "",
  phone: "",
  passport_number: "",
  nationality: "",
  notes: "",
};

/** Travel customer directory connected to `public.travel_customers`. */
export function TravelCustomersPage() {
  const { user } = useAuth();
  const { activeOrganisation: currentOrg } = useOrganisations();
  const queryClient = useQueryClient();
  const { data: customers, isLoading, error, refetch } = useTravelCustomers(currentOrg?.id);

  const [query, setQuery] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<TravelCustomer | null>(null);
  const [form, setForm] = useState<CustomerFormState>(EMPTY_CUSTOMER_FORM);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: "success" | "error"; text: string } | null>(
    null,
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (customers ?? []).filter((customer) => {
      if (!q) return true;
      return (
        customer.full_name.toLowerCase().includes(q) ||
        customer.email.toLowerCase().includes(q) ||
        (customer.phone ?? "").toLowerCase().includes(q) ||
        (customer.nationality ?? "").toLowerCase().includes(q)
      );
    });
  }, [customers, query]);

  if (isLoading) return <LoadingState label="Loading travel customers" />;
  if (error) {
    return (
      <ErrorState
        title="Could not load customers"
        message={error.message}
        onRetry={() => refetch()}
      />
    );
  }

  function openCreateModal() {
    setEditing(null);
    setForm(EMPTY_CUSTOMER_FORM);
    setFormError(null);
    setModalOpen(true);
  }

  function openEditModal(customer: TravelCustomer) {
    setEditing(customer);
    setForm({
      full_name: customer.full_name,
      email: customer.email,
      phone: customer.phone ?? "",
      passport_number: customer.passport_number ?? "",
      nationality: customer.nationality ?? "",
      notes: customer.notes ?? "",
    });
    setFormError(null);
    setModalOpen(true);
  }

  async function handleSave(event: FormEvent) {
    event.preventDefault();
    if (!supabase || !currentOrg || !user) return;
    setFormError(null);

    const fullName = form.full_name.trim();
    const email = form.email.trim();
    if (!fullName || !email) {
      setFormError("Full name and email address are required.");
      return;
    }

    setSaving(true);
    try {
      if (editing) {
        const { error: updateError } = await supabase
          .from("travel_customers")
          .update({
            full_name: fullName,
            email,
            phone: form.phone.trim() || null,
            passport_number: form.passport_number.trim() || null,
            nationality: form.nationality.trim() || null,
            notes: form.notes.trim(),
          })
          .eq("id", editing.id)
          .eq("organisation_id", currentOrg.id);
        if (updateError) throw updateError;
        setFeedback({ kind: "success", text: `Updated customer ${fullName}.` });
      } else {
        const { error: insertError } = await supabase.from("travel_customers").insert({
          organisation_id: currentOrg.id,
          full_name: fullName,
          email,
          phone: form.phone.trim() || null,
          passport_number: form.passport_number.trim() || null,
          nationality: form.nationality.trim() || null,
          notes: form.notes.trim(),
          created_by: user.id,
        });
        if (insertError) throw insertError;
        setFeedback({ kind: "success", text: `Added customer ${fullName}.` });
      }
      await queryClient.invalidateQueries({ queryKey: ["travel-customers", currentOrg.id] });
      await queryClient.invalidateQueries({
        queryKey: ["travel-dashboard-summary", currentOrg.id],
      });
      setModalOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Could not save customer record.");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(customer: TravelCustomer) {
    if (!supabase || !currentOrg) return;
    setFeedback(null);
    const { error: deleteError } = await supabase
      .from("travel_customers")
      .delete()
      .eq("id", customer.id)
      .eq("organisation_id", currentOrg.id);
    if (deleteError) {
      setFeedback({ kind: "error", text: deleteError.message });
      return;
    }
    setFeedback({ kind: "success", text: `Removed customer ${customer.full_name}.` });
    await queryClient.invalidateQueries({ queryKey: ["travel-customers", currentOrg.id] });
    await queryClient.invalidateQueries({ queryKey: ["travel-dashboard-summary", currentOrg.id] });
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Travel customers</h2>
          <p className="text-sm text-slate-500">
            Traveller profiles scoped to {currentOrg?.name ?? "this workspace"} and linked to
            bookings.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[#7860db] px-4 text-sm font-medium text-white shadow-sm hover:bg-[#6a52cf]"
        >
          <Plus className="size-4" aria-hidden /> New customer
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
          <h3 className="text-base font-medium text-slate-900">Customers ({filtered.length})</h3>
          <label className="relative w-full sm:w-72">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400"
              aria-hidden
            />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search name, email, phone"
              aria-label="Search travel customers"
              className="min-h-11 w-full rounded-lg border border-[#e4e6ee] bg-[#fafbfe] pr-3 pl-9 text-sm text-slate-900 outline-none focus:border-[#7860db]"
            />
          </label>
        </div>

        {filtered.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="bg-[#fafbfe] text-xs text-slate-500">
                <tr>
                  <th className="px-5 py-3.5 font-medium">Customer</th>
                  <th className="px-5 py-3.5 font-medium">Phone</th>
                  <th className="px-5 py-3.5 font-medium">Nationality</th>
                  <th className="px-5 py-3.5 font-medium">Passport ref</th>
                  <th className="px-5 py-3.5 font-medium">Created</th>
                  <th className="px-5 py-3.5 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((customer) => (
                  <tr key={customer.id} className="border-t border-[#eff0f5] hover:bg-[#fcfbff]">
                    <td className="px-5 py-3.5">
                      <p className="font-medium text-slate-900">{customer.full_name}</p>
                      <p className="text-xs text-slate-500">{customer.email}</p>
                    </td>
                    <td className="px-5 py-3.5 text-slate-600">{customer.phone ?? "—"}</td>
                    <td className="px-5 py-3.5 text-slate-600">{customer.nationality ?? "—"}</td>
                    <td className="px-5 py-3.5 font-mono text-xs text-slate-600">
                      {customer.passport_number ?? "—"}
                    </td>
                    <td className="px-5 py-3.5 text-slate-600">
                      {formatTravelDate(customer.created_at.slice(0, 10))}
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openEditModal(customer)}
                          className="min-h-9 rounded-lg border border-[#e4e6ee] px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete ${customer.full_name}`}
                          onClick={() => handleDelete(customer)}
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
        ) : customers?.length ? (
          <p className="p-10 text-center text-sm text-slate-500">No customers match your search.</p>
        ) : (
          <div className="p-10 text-center">
            <Users className="mx-auto mb-3 size-8 text-violet-700" aria-hidden />
            <p className="font-medium text-slate-900">No travel customers yet</p>
            <p className="mt-1 text-sm text-slate-500">
              Add a traveller profile or create a booking to automatically register the customer.
            </p>
          </div>
        )}
      </section>

      <ModalDialog
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        labelledBy="travel-customer-dialog-title"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="travel-customer-dialog-title" className="text-xl font-semibold text-slate-900">
              {editing ? "Edit customer" : "New customer"}
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Stored in this organisation&apos;s Travel customer directory.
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
          <label className="grid gap-1.5 text-sm">
            <span className="font-medium text-slate-700">Full name *</span>
            <input
              required
              value={form.full_name}
              onChange={(event) => setForm({ ...form, full_name: event.target.value })}
              className="min-h-11 rounded-lg border border-[#e4e6ee] px-3 outline-none focus:border-[#7860db]"
            />
          </label>
          <label className="grid gap-1.5 text-sm">
            <span className="font-medium text-slate-700">Email *</span>
            <input
              type="email"
              required
              value={form.email}
              onChange={(event) => setForm({ ...form, email: event.target.value })}
              className="min-h-11 rounded-lg border border-[#e4e6ee] px-3 outline-none focus:border-[#7860db]"
            />
          </label>
          <label className="grid gap-1.5 text-sm">
            <span className="font-medium text-slate-700">Phone</span>
            <input
              value={form.phone}
              onChange={(event) => setForm({ ...form, phone: event.target.value })}
              className="min-h-11 rounded-lg border border-[#e4e6ee] px-3 outline-none focus:border-[#7860db]"
            />
          </label>
          <label className="grid gap-1.5 text-sm">
            <span className="font-medium text-slate-700">Nationality</span>
            <input
              value={form.nationality}
              onChange={(event) => setForm({ ...form, nationality: event.target.value })}
              className="min-h-11 rounded-lg border border-[#e4e6ee] px-3 outline-none focus:border-[#7860db]"
            />
          </label>
          <label className="grid gap-1.5 text-sm sm:col-span-2">
            <span className="font-medium text-slate-700">Passport reference (optional)</span>
            <input
              value={form.passport_number}
              onChange={(event) => setForm({ ...form, passport_number: event.target.value })}
              className="min-h-11 rounded-lg border border-[#e4e6ee] px-3 outline-none focus:border-[#7860db]"
            />
          </label>
          <label className="grid gap-1.5 text-sm sm:col-span-2">
            <span className="font-medium text-slate-700">Preferences & notes</span>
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
              {saving ? "Saving…" : editing ? "Save customer" : "Create customer"}
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}

export default TravelCustomersPage;
