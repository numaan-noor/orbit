import { useEffect, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { ErrorState, LoadingState } from "@/components/page-state";
import { useAuth } from "@/features/auth/auth-context";
import { useCrmMembershipRole, useCrmOrganisationPreferences } from "@/features/crm/crm-queries";
import { useOrganisations } from "@/features/organisations/organisation-context";
import { supabase } from "@/lib/supabase";

const field =
  "h-11 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-100 disabled:bg-slate-50";

export default function CrmSettingsPage() {
  const { activeOrganisation, memberships } = useOrganisations();
  const { user } = useAuth();
  const orgId = activeOrganisation?.id;
  const preferences = useCrmOrganisationPreferences(orgId);
  const role = useCrmMembershipRole(orgId, user?.id);
  const queryClient = useQueryClient();
  const membership = memberships.find((item) => item.organisation_id === orgId);
  const canManage =
    role.data === "crm_admin" || membership?.role === "owner" || membership?.role === "admin";
  const [defaultCurrency, setDefaultCurrency] = useState("INR");
  const [currencies, setCurrencies] = useState("INR");
  const [quotePrefix, setQuotePrefix] = useState("CRM-Q-");
  const [orderPrefix, setOrderPrefix] = useState("CRM-SO-");
  const [padding, setPadding] = useState("6");
  const [saving, setSaving] = useState(false);
  const [errorText, setErrorText] = useState("");
  const [successText, setSuccessText] = useState("");

  useEffect(() => {
    if (!preferences.data) return;
    setDefaultCurrency(preferences.data.default_currency);
    setCurrencies(preferences.data.currencies.join(", "));
    setQuotePrefix(preferences.data.quote_number_prefix);
    setOrderPrefix(preferences.data.order_number_prefix);
    setPadding(String(preferences.data.number_padding));
  }, [preferences.data]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorText("");
    setSuccessText("");
    if (!supabase || !orgId) return;
    const currencyList = [
      ...new Set(
        currencies
          .split(",")
          .map((value) => value.trim().toUpperCase())
          .filter(Boolean),
      ),
    ];
    if (!currencyList.length || currencyList.some((value) => !/^[A-Z]{3}$/.test(value))) {
      setErrorText("Enter one or more three-letter currency codes, separated by commas.");
      return;
    }
    if (!currencyList.includes(defaultCurrency)) {
      setErrorText("The default currency must be included in the currency list.");
      return;
    }
    setSaving(true);
    const { error } = await supabase.from("crm_organisation_preferences").upsert(
      {
        organisation_id: orgId,
        default_currency: defaultCurrency,
        currencies: currencyList,
        quote_number_prefix: quotePrefix.trim(),
        order_number_prefix: orderPrefix.trim(),
        number_padding: Number(padding),
      },
      { onConflict: "organisation_id" },
    );
    if (error) setErrorText(error.message);
    else {
      await queryClient.invalidateQueries({ queryKey: ["crm-organisation-preferences", orgId] });
      setSuccessText("CRM preferences saved for this organisation.");
    }
    setSaving(false);
  }

  if (!supabase)
    return (
      <ErrorState
        title="Supabase is not configured"
        message="Configure Supabase to manage CRM preferences."
      />
    );
  if (preferences.isLoading) return <LoadingState label="Loading CRM preferences" />;
  if (preferences.isError)
    return (
      <ErrorState title="Could not load CRM preferences" message={preferences.error.message} />
    );

  return (
    <section className="mx-auto max-w-3xl space-y-6">
      <header>
        <p className="text-xs font-semibold tracking-widest text-violet-700">
          ORGANISATION SETTINGS
        </p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-900">CRM settings</h1>
        <p className="mt-2 text-sm text-slate-500">
          Set currency options and document numbering for{" "}
          {activeOrganisation?.name ?? "this organisation"}.
        </p>
      </header>
      <form
        onSubmit={(event) => void save(event)}
        className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6"
      >
        <div className="grid gap-5 sm:grid-cols-2">
          <label className="space-y-2 text-sm font-medium text-slate-700">
            Default currency
            <select
              className={field}
              disabled={!canManage}
              value={defaultCurrency}
              onChange={(event) => setDefaultCurrency(event.target.value)}
            >
              {[
                ...new Set([
                  defaultCurrency,
                  ...currencies
                    .split(",")
                    .map((value) => value.trim().toUpperCase())
                    .filter((value) => /^[A-Z]{3}$/.test(value)),
                ]),
              ].map((currency) => (
                <option key={currency}>{currency}</option>
              ))}
            </select>
          </label>
          <label className="space-y-2 text-sm font-medium text-slate-700">
            Supported currencies
            <input
              className={field}
              disabled={!canManage}
              value={currencies}
              onChange={(event) => setCurrencies(event.target.value)}
              placeholder="INR, USD, EUR"
            />
            <span className="block text-xs font-normal text-slate-500">
              ISO 4217 codes, separated by commas.
            </span>
          </label>
          <label className="space-y-2 text-sm font-medium text-slate-700">
            Quotation number prefix
            <input
              className={field}
              disabled={!canManage}
              required
              maxLength={20}
              pattern="[A-Z0-9-]{1,20}"
              value={quotePrefix}
              onChange={(event) => setQuotePrefix(event.target.value.toUpperCase())}
            />
          </label>
          <label className="space-y-2 text-sm font-medium text-slate-700">
            Sales order number prefix
            <input
              className={field}
              disabled={!canManage}
              required
              maxLength={20}
              pattern="[A-Z0-9-]{1,20}"
              value={orderPrefix}
              onChange={(event) => setOrderPrefix(event.target.value.toUpperCase())}
            />
          </label>
          <label className="space-y-2 text-sm font-medium text-slate-700">
            Number padding
            <input
              className={field}
              disabled={!canManage}
              type="number"
              min={4}
              max={12}
              required
              value={padding}
              onChange={(event) => setPadding(event.target.value)}
            />
            <span className="block text-xs font-normal text-slate-500">
              Minimum digits shown in document numbers.
            </span>
          </label>
        </div>
        <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-500">
          These settings format quotations and sales orders and set the default currency for new
          quotations and opportunities. Existing numeric IDs remain unchanged.
        </p>
        {errorText && (
          <p role="alert" className="text-sm text-red-700">
            {errorText}
          </p>
        )}
        {successText && (
          <p role="status" className="text-sm text-emerald-700">
            {successText}
          </p>
        )}
        {canManage ? (
          <Button type="submit" disabled={saving}>
            {saving ? "Saving…" : "Save preferences"}
          </Button>
        ) : (
          <p className="text-sm text-slate-500">
            Only CRM administrators and organisation admins can change these settings.
          </p>
        )}
      </form>
    </section>
  );
}
