import { useEffect, useMemo, useState } from "react";
import { Plus, Search, Users } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { Card, CardContent } from "@/components/ui/card";
import { ErrorState, LoadingState } from "@/components/page-state";
import { useOrganisations } from "@/features/organisations/organisation-context";
import { NewEnquiryDialog } from "@/features/travel/new-enquiry-dialog";
import { EnquiryTable } from "@/features/travel/travel-ui";
import { useTravelEnquiries, type EnquiryStatus } from "@/features/travel/travel-queries";

const statuses: { value: EnquiryStatus | "all"; label: string }[] = [
  { value: "all", label: "All statuses" },
  { value: "new", label: "New" },
  { value: "contacted", label: "Contacted" },
  { value: "quoted", label: "Quoted" },
  { value: "in_progress", label: "In progress" },
  { value: "confirmed", label: "Confirmed" },
  { value: "lost", label: "Lost" },
];

export default function EnquiriesPage() {
  const { activeOrganisation } = useOrganisations();
  const { data: enquiries, isLoading, error, refetch } = useTravelEnquiries(activeOrganisation?.id);
  const [searchParams, setSearchParams] = useSearchParams();
  const [createOpen, setCreateOpen] = useState(searchParams.get("create") === "1");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<EnquiryStatus | "all">("all");
  const [createdMessage, setCreatedMessage] = useState(false);

  useEffect(() => {
    if (searchParams.get("create") === "1") {
      setCreateOpen(true);
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const filtered = useMemo(
    () =>
      (enquiries ?? []).filter((enquiry) => {
        const matchesSearch =
          `${enquiry.customer_name} ${enquiry.customer_email} ${enquiry.destination}`
            .toLowerCase()
            .includes(search.toLowerCase().trim());
        return matchesSearch && (status === "all" || enquiry.status === status);
      }),
    [enquiries, search, status],
  );
  const newCount =
    enquiries?.filter(({ status: enquiryStatus }) => enquiryStatus === "new").length ?? 0;

  if (isLoading) return <LoadingState label="Loading enquiries" />;
  if (error)
    return (
      <ErrorState
        title="Enquiries could not be loaded"
        message={error.message}
        onRetry={() => void refetch()}
      />
    );

  return (
    <div className="mx-auto max-w-6xl">
      <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="mb-2 flex items-center gap-2 text-xs font-medium tracking-wide text-slate-500">
            <span className="size-1.5 rounded-full bg-[#9473dd]" /> ORBIT TRAVEL
          </p>
          <h1 className="text-[28px] font-semibold tracking-[-.8px]">Enquiries</h1>
          <p className="mt-2 text-sm text-slate-600">
            Keep traveller requests and follow-ups in one pipeline.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setCreatedMessage(false);
            setCreateOpen(true);
          }}
          className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[#7860db] px-4 text-sm font-medium text-white shadow-[0_3px_6px_#7860db20] transition-colors hover:bg-[#6650c1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2"
        >
          <Plus className="size-4" aria-hidden /> New enquiry
        </button>
      </div>

      <div className="mb-6 grid gap-4 sm:grid-cols-2">
        <Card className="rounded-xl border-[#e6e8ef] p-5">
          <CardContent className="flex items-center justify-between p-0 text-foreground">
            <div>
              <p className="text-sm text-slate-500">Total enquiries</p>
              <p className="mt-2 text-3xl font-semibold">{enquiries?.length ?? 0}</p>
            </div>
            <span className="grid size-10 place-items-center rounded-lg bg-[#f0ebfc] text-[#8060c4]">
              <Users className="size-5" aria-hidden />
            </span>
          </CardContent>
        </Card>
        <Card className="rounded-xl border-[#e6e8ef] p-5">
          <CardContent className="flex items-center justify-between p-0 text-foreground">
            <div>
              <p className="text-sm text-slate-500">New requests</p>
              <p className="mt-2 text-3xl font-semibold">{newCount}</p>
            </div>
            <span className="grid size-10 place-items-center rounded-lg bg-[#eaf1fd] text-[#4774ba]">
              <span className="size-2 rounded-full bg-current" />
            </span>
          </CardContent>
        </Card>
      </div>

      <section
        className="overflow-hidden rounded-xl border border-[#e6e8ef] bg-white"
        aria-labelledby="enquiry-list-heading"
      >
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#eff0f5] px-5 py-5 sm:px-6">
          <div>
            <h2 id="enquiry-list-heading" className="font-semibold">
              Enquiry pipeline
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              {filtered.length} {filtered.length === 1 ? "request" : "requests"}
            </p>
          </div>
          <div className="flex w-full flex-wrap gap-2 sm:w-auto">
            <label className="relative min-w-48 flex-1 sm:flex-none">
              <span className="sr-only">Search enquiries</span>
              <Search
                className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400"
                aria-hidden
              />
              <input
                className="h-10 w-full rounded-lg border border-[#e3e5ec] bg-white pl-9 pr-3 text-sm outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-100 sm:w-56"
                placeholder="Search enquiries"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </label>
            <label>
              <span className="sr-only">Filter by status</span>
              <select
                className="h-10 rounded-lg border border-[#e3e5ec] bg-white px-3 text-sm text-slate-700 outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-100"
                value={status}
                onChange={(event) => setStatus(event.target.value as EnquiryStatus | "all")}
              >
                {statuses.map((item) => (
                  <option value={item.value} key={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
        {filtered.length ? (
          <EnquiryTable enquiries={filtered} />
        ) : enquiries?.length ? (
          <p className="p-10 text-center text-sm text-slate-500">
            No enquiries match your filters.
          </p>
        ) : (
          <div className="p-10 text-center">
            <Users className="mx-auto mb-4 size-8 text-violet-700" aria-hidden />
            <p className="font-medium">No enquiries yet</p>
            <p className="mt-2 text-sm text-slate-500">
              Add a traveller request to start building your pipeline.
            </p>
            <button
              type="button"
              className="mt-4 min-h-11 text-sm font-semibold text-violet-700"
              onClick={() => setCreateOpen(true)}
            >
              Create your first enquiry
            </button>
          </div>
        )}
      </section>
      {createdMessage && (
        <p role="status" className="mt-4 text-sm text-emerald-700">
          Enquiry saved to your organisation.
        </p>
      )}
      {createOpen && activeOrganisation && (
        <NewEnquiryDialog
          organisationId={activeOrganisation.id}
          onClose={() => setCreateOpen(false)}
          onCreated={() => setCreatedMessage(true)}
        />
      )}
    </div>
  );
}
