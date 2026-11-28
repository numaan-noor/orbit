import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeft,
  ArrowRight,
  BriefcaseBusiness,
  CalendarClock,
  ContactRound,
  FileText,
  Search,
  TicketCheck,
  UserRound,
} from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { ErrorState, LoadingState } from "@/components/page-state";
import { useOrganisations } from "@/features/organisations/organisation-context";
import { supabase } from "@/lib/supabase";
import { ROUTES } from "@orbit/shared";

type SearchResult = {
  entity_type: "lead" | "contact" | "account" | "opportunity" | "activity" | "quote" | "ticket";
  record_id: string;
  title: string;
  detail: string;
  status: string;
  created_at: string;
  relevance: number;
};
const destinations: Record<
  SearchResult["entity_type"],
  { label: string; path: string; icon: typeof UserRound }
> = {
  lead: { label: "Lead", path: ROUTES.crmLeads, icon: UserRound },
  contact: { label: "Contact", path: ROUTES.crmContacts, icon: ContactRound },
  account: { label: "Account", path: ROUTES.crmAccounts, icon: BriefcaseBusiness },
  opportunity: { label: "Opportunity", path: ROUTES.crmOpportunities, icon: BriefcaseBusiness },
  activity: { label: "Activity", path: ROUTES.crmActivities, icon: CalendarClock },
  quote: { label: "Quotation", path: ROUTES.crmQuotes, icon: FileText },
  ticket: { label: "Support case", path: ROUTES.crmSupport, icon: TicketCheck },
};

export default function CrmSearchPage() {
  const { activeOrganisation } = useOrganisations();
  const [params, setParams] = useSearchParams();
  const term = (params.get("q") ?? "").trim();
  const page = Math.max(0, Number(params.get("page") ?? 0) || 0);
  const [draft, setDraft] = useState(term);
  const [validation, setValidation] = useState("");
  const results = useQuery({
    queryKey: ["crm-global-search", activeOrganisation?.id, term, page],
    enabled: Boolean(supabase && activeOrganisation?.id && term.length >= 2),
    queryFn: async () => {
      if (!supabase || !activeOrganisation) throw new Error("Supabase is not configured.");
      const { data, error } = await supabase.rpc("crm_global_search", {
        target_organisation_id: activeOrganisation.id,
        search_text: term,
        result_limit: 21,
        result_offset: page * 20,
      });
      if (error) throw error;
      return (data ?? []) as SearchResult[];
    },
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = draft.trim();
    if (query.length < 2) {
      setValidation("Enter at least two characters to search.");
      return;
    }
    setValidation("");
    setParams({ q: query });
  }
  if (!supabase)
    return (
      <ErrorState
        title="Supabase is not configured"
        message="Configure Supabase to search CRM records."
      />
    );
  return (
    <main className="mx-auto max-w-5xl space-y-6">
      <header>
        <p className="text-xs font-semibold uppercase tracking-[.16em] text-violet-700">
          ORBIT CRM
        </p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">Global search</h1>
        <p className="mt-2 text-sm text-slate-500">
          Search leads, contacts, accounts, opportunities, activities, quotations, and support cases
          in {activeOrganisation?.name ?? "your workspace"}.
        </p>
      </header>
      <form
        onSubmit={submit}
        className="flex gap-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm"
      >
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">Search CRM records</span>
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
          <input
            autoFocus
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="Search names, companies, deals, tasks, quotes…"
            className="h-11 w-full rounded-lg border border-slate-200 pl-10 pr-3 text-sm outline-none focus:border-violet-400 focus:ring-2 focus:ring-violet-100"
          />
        </label>
        <Button type="submit">Search</Button>
      </form>
      {validation && (
        <p role="alert" className="text-sm text-rose-700">
          {validation}
        </p>
      )}
      {term.length < 2 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center">
          <Search className="mx-auto size-8 text-violet-500" />
          <h2 className="mt-3 font-semibold">Search across your CRM</h2>
          <p className="mt-1 text-sm text-slate-500">
            Results respect your current organisation and CRM role.
          </p>
        </div>
      ) : results.isLoading ? (
        <LoadingState label="Searching CRM records" />
      ) : results.error ? (
        <ErrorState
          title="Search failed"
          message={results.error.message}
          onRetry={() => void results.refetch()}
        />
      ) : (
        <>
          <div className="flex items-center justify-between text-sm text-slate-500">
            <p>
              Results for <span className="font-medium text-slate-900">{term}</span>
            </p>
            <p>Page {page + 1}</p>
          </div>
          {results.data?.length ? (
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
              {results.data.slice(0, 20).map((result) => {
                const item = destinations[result.entity_type];
                const Icon = item.icon;
                return (
                  <Link
                    key={`${result.entity_type}-${result.record_id}`}
                    to={`${item.path}?record=${result.record_id}`}
                    className="flex items-start gap-4 border-b border-slate-100 p-4 last:border-0 hover:bg-slate-50"
                  >
                    <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-violet-50 text-violet-700">
                      <Icon className="size-5" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-slate-900">{result.title}</span>
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">
                          {item.label}
                        </span>
                        {result.status && (
                          <span className="rounded-full bg-violet-50 px-2 py-0.5 text-[11px] capitalize text-violet-700">
                            {result.status.replaceAll("_", " ")}
                          </span>
                        )}
                      </span>
                      <span className="mt-1 block truncate text-sm text-slate-500">
                        {result.detail}
                      </span>
                      <span className="mt-1 block text-xs text-slate-400">
                        Updated{" "}
                        {new Intl.DateTimeFormat("en-IN", { dateStyle: "medium" }).format(
                          new Date(result.created_at),
                        )}
                      </span>
                    </span>
                    <ArrowRight className="mt-2 size-4 shrink-0 text-slate-400" />
                  </Link>
                );
              })}
            </div>
          ) : (
            <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
              <p className="font-medium">No matching CRM records</p>
              <p className="mt-1 text-sm text-slate-500">
                Try another name, company, email address, or keyword.
              </p>
            </div>
          )}
          <div className="flex justify-between">
            <Button
              variant="outline"
              disabled={page === 0}
              onClick={() => setParams({ q: term, page: String(page - 1) })}
            >
              <ArrowLeft className="mr-2 size-4" />
              Previous
            </Button>
            <Button
              variant="outline"
              disabled={(results.data?.length ?? 0) <= 20 || page >= 49}
              onClick={() => setParams({ q: term, page: String(page + 1) })}
            >
              Next
              <ArrowRight className="ml-2 size-4" />
            </Button>
          </div>
        </>
      )}
    </main>
  );
}
