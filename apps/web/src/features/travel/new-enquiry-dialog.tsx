import { useEffect, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/features/auth/auth-context";
import { supabase } from "@/lib/supabase";

const inputClass =
  "h-11 w-full rounded-lg border border-[#e1e4ec] bg-white px-3 text-sm text-slate-800 outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-100";

export function NewEnquiryDialog({
  organisationId,
  onClose,
  onCreated,
}: {
  organisationId: string;
  onClose: () => void;
  onCreated: () => void;
}) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [customerName, setCustomerName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [destination, setDestination] = useState("");
  const [departureDate, setDepartureDate] = useState("");
  const [returnDate, setReturnDate] = useState("");
  const [travellers, setTravellers] = useState("2");
  const [budget, setBudget] = useState("");
  const [source, setSource] = useState("Website");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (!supabase || !user) {
      setError("Your session is unavailable. Sign in again and retry.");
      return;
    }
    if (returnDate < departureDate) {
      setError("Return date must be on or after the departure date.");
      return;
    }
    setSubmitting(true);
    try {
      const { error: insertError } = await supabase.from("travel_enquiries").insert({
        organisation_id: organisationId,
        customer_name: customerName.trim(),
        customer_email: email.trim(),
        customer_phone: phone.trim() || null,
        destination: destination.trim(),
        departure_date: departureDate,
        return_date: returnDate,
        traveller_count: Number(travellers),
        budget_amount: budget ? Number(budget) : null,
        currency: "INR",
        source,
        notes: notes.trim(),
        created_by: user.id,
      });
      if (insertError) throw insertError;
      await queryClient.invalidateQueries({ queryKey: ["travel-enquiries", organisationId] });
      await queryClient.invalidateQueries({ queryKey: ["travel-quotations", organisationId] });
      onCreated();
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to save this enquiry.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/40 p-0 sm:items-center sm:p-5"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="new-enquiry-title"
        className="max-h-[95vh] w-full max-w-2xl overflow-y-auto rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl"
      >
        <div className="flex items-start justify-between border-b border-[#eff0f5] px-6 py-5">
          <div>
            <h2 id="new-enquiry-title" className="text-xl font-semibold">
              New enquiry
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Add a traveller request to your organisation’s pipeline.
            </p>
          </div>
          <button
            type="button"
            className="flex size-10 items-center justify-center rounded-md text-slate-500 hover:bg-slate-50"
            aria-label="Close new enquiry"
            onClick={onClose}
          >
            <X className="size-5" aria-hidden />
          </button>
        </div>
        <form className="space-y-5 p-6" onSubmit={submit}>
          <div className="grid gap-5 sm:grid-cols-2">
            <label className="space-y-2 text-sm font-medium text-slate-700">
              Customer name
              <input
                className={inputClass}
                required
                minLength={2}
                maxLength={120}
                autoComplete="name"
                value={customerName}
                onChange={(event) => setCustomerName(event.target.value)}
              />
            </label>
            <label className="space-y-2 text-sm font-medium text-slate-700">
              Email address
              <input
                className={inputClass}
                required
                type="email"
                maxLength={254}
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </label>
            <label className="space-y-2 text-sm font-medium text-slate-700">
              Phone number <span className="font-normal text-slate-400">Optional</span>
              <input
                className={inputClass}
                type="tel"
                maxLength={32}
                autoComplete="tel"
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
              />
            </label>
            <label className="space-y-2 text-sm font-medium text-slate-700">
              Enquiry source
              <select
                className={inputClass}
                value={source}
                onChange={(event) => setSource(event.target.value)}
              >
                {["Website", "Phone", "Email", "Walk-in", "Social media", "Referral", "Other"].map(
                  (option) => (
                    <option key={option}>{option}</option>
                  ),
                )}
              </select>
            </label>
            <label className="space-y-2 text-sm font-medium text-slate-700 sm:col-span-2">
              Destination or trip name
              <input
                className={inputClass}
                required
                minLength={2}
                maxLength={160}
                value={destination}
                onChange={(event) => setDestination(event.target.value)}
                placeholder="e.g. Kashmir family escape"
              />
            </label>
            <label className="space-y-2 text-sm font-medium text-slate-700">
              Departure date
              <input
                className={inputClass}
                required
                type="date"
                value={departureDate}
                onChange={(event) => setDepartureDate(event.target.value)}
              />
            </label>
            <label className="space-y-2 text-sm font-medium text-slate-700">
              Return date
              <input
                className={inputClass}
                required
                type="date"
                min={departureDate || undefined}
                value={returnDate}
                onChange={(event) => setReturnDate(event.target.value)}
              />
            </label>
            <label className="space-y-2 text-sm font-medium text-slate-700">
              Travellers
              <input
                className={inputClass}
                required
                type="number"
                min="1"
                max="100"
                step="1"
                value={travellers}
                onChange={(event) => setTravellers(event.target.value)}
              />
            </label>
            <label className="space-y-2 text-sm font-medium text-slate-700">
              Estimated budget (INR) <span className="font-normal text-slate-400">Optional</span>
              <input
                className={inputClass}
                type="number"
                min="0"
                max="9999999999"
                step="0.01"
                value={budget}
                onChange={(event) => setBudget(event.target.value)}
              />
            </label>
            <label className="space-y-2 text-sm font-medium text-slate-700 sm:col-span-2">
              Notes <span className="font-normal text-slate-400">Optional</span>
              <textarea
                className={`${inputClass} min-h-24 py-3`}
                maxLength={5000}
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
              />
            </label>
          </div>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2 border-t border-slate-100 pt-5">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? "Saving…" : "Save enquiry"}
            </Button>
          </div>
        </form>
      </section>
    </div>
  );
}
