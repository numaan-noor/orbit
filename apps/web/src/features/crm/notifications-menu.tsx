import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, ExternalLink, RefreshCw } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/features/auth/auth-context";
import { useOrganisations } from "@/features/organisations/organisation-context";
import { supabase } from "@/lib/supabase";
import { ROUTES } from "@orbit/shared";

type Notification = {
  id: string;
  notification_type: string;
  title: string;
  body: string;
  subject_type: string;
  subject_id: string;
  created_at: string;
  read_at: string | null;
};
const targetRoute = (notification: Notification) => {
  const base =
    notification.subject_type === "crm_leads"
      ? ROUTES.crmLeads
      : notification.subject_type === "crm_opportunities"
        ? ROUTES.crmOpportunities
        : notification.subject_type === "crm_activities"
          ? ROUTES.crmActivities
          : ROUTES.crmSupport;
  return `${base}?record=${notification.subject_id}`;
};

export function NotificationsMenu() {
  const { activeOrganisation } = useOrganisations();
  const { user } = useAuth();
  const organisationId = activeOrganisation?.id;
  const [open, setOpen] = useState(false);
  const cache = useQueryClient();
  const navigate = useNavigate();
  const query = useQuery({
    queryKey: ["crm-notifications", organisationId, user?.id],
    enabled: Boolean(supabase && organisationId && user?.id),
    queryFn: async () => {
      if (!supabase || !organisationId) throw new Error("Notifications are not configured.");
      const [{ data, error }, { count, error: countError }] = await Promise.all([
        supabase
          .from("crm_notifications")
          .select("id,notification_type,title,body,subject_type,subject_id,created_at,read_at")
          .eq("organisation_id", organisationId)
          .eq("recipient_user_id", user!.id)
          .order("created_at", { ascending: false })
          .limit(30),
        supabase
          .from("crm_notifications")
          .select("id", { count: "exact", head: true })
          .eq("organisation_id", organisationId)
          .eq("recipient_user_id", user!.id)
          .is("read_at", null),
      ]);
      if (error) throw error;
      if (countError) throw countError;
      return { items: (data ?? []) as Notification[], unread: count ?? 0 };
    },
    refetchInterval: 60_000,
  });
  async function openNotification(notification: Notification) {
    if (!supabase || !organisationId) return;
    if (!notification.read_at) {
      const { error } = await supabase.rpc("crm_mark_notification_read", {
        target_organisation_id: organisationId,
        target_notification_id: notification.id,
      });
      if (error) return;
      await cache.invalidateQueries({ queryKey: ["crm-notifications", organisationId, user?.id] });
    }
    setOpen(false);
    navigate(targetRoute(notification));
  }
  if (!supabase) return null;
  return (
    <div className="relative">
      <button
        type="button"
        aria-label={
          query.data?.unread ? `Notifications, ${query.data.unread} unread` : "Notifications"
        }
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="relative flex size-10 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-violet-600"
      >
        <Bell className="size-[18px]" aria-hidden />
        {Boolean(query.data?.unread) && (
          <span className="absolute right-1 top-1 min-w-4 rounded-full bg-violet-600 px-1 text-[10px] font-semibold leading-4 text-white">
            {query.data!.unread > 99 ? "99+" : query.data!.unread}
          </span>
        )}
      </button>
      {open && (
        <section
          aria-label="Notification history"
          className="absolute right-0 top-12 z-50 w-[min(24rem,calc(100vw-2rem))] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl"
        >
          <header className="flex items-center justify-between border-b px-4 py-3">
            <div>
              <h2 className="text-sm font-semibold">Notifications</h2>
              <p className="text-xs text-slate-500">
                {query.data?.unread ?? 0} unread · {activeOrganisation?.name}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void query.refetch()}
              aria-label="Refresh notifications"
              className="rounded-md p-2 text-slate-500 hover:bg-slate-100"
            >
              <RefreshCw className="size-4" />
            </button>
          </header>
          <div className="max-h-[min(70vh,28rem)] overflow-y-auto">
            {query.isLoading ? (
              <p className="p-5 text-sm text-slate-500">Loading notifications…</p>
            ) : query.error ? (
              <p role="alert" className="p-5 text-sm text-rose-700">
                Could not load notifications.
              </p>
            ) : query.data?.items.length ? (
              query.data.items.map((notification) => (
                <button
                  key={notification.id}
                  type="button"
                  onClick={() => void openNotification(notification)}
                  className={`block w-full border-b px-4 py-3 text-left transition hover:bg-slate-50 ${notification.read_at ? "bg-white" : "bg-violet-50/60"}`}
                >
                  <span className="flex items-start justify-between gap-3">
                    <span className="text-sm font-medium text-slate-900">{notification.title}</span>
                    {notification.read_at ? (
                      <ExternalLink className="mt-0.5 size-3.5 shrink-0 text-slate-400" />
                    ) : (
                      <span className="mt-1 size-2 shrink-0 rounded-full bg-violet-600" />
                    )}
                  </span>
                  <span className="mt-1 block text-xs text-slate-600">{notification.body}</span>
                  <span className="mt-2 block text-[11px] text-slate-400">
                    {new Intl.DateTimeFormat("en-IN", {
                      dateStyle: "medium",
                      timeStyle: "short",
                    }).format(new Date(notification.created_at))}
                  </span>
                </button>
              ))
            ) : (
              <p className="p-6 text-center text-sm text-slate-500">
                No notifications yet. Assignment and deal updates will show up here.
              </p>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
