import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useAuth } from "@/features/auth/auth-context";
import { supabase } from "@/lib/supabase";

export type Organisation = { id: string; name: string; slug: string };
export type OrganisationMembership = {
  organisation_id: string;
  role: string;
  organisations: Organisation;
};

type OrganisationState = {
  memberships: OrganisationMembership[];
  activeOrganisation: Organisation | null;
  setActiveOrganisationId: (id: string) => void;
  refresh: () => Promise<void>;
  loading: boolean;
  error: string | null;
};

const STORAGE_KEY = "orbit.active-organisation";
const OrganisationContext = createContext<OrganisationState | null>(null);

export function OrganisationProvider({ children }: { children: ReactNode }) {
  const { user, loading: authLoading } = useAuth();
  const [memberships, setMemberships] = useState<OrganisationMembership[]>([]);
  const [activeId, setActiveId] = useState(() => window.localStorage.getItem(STORAGE_KEY) ?? "");
  const [loading, setLoading] = useState(false);
  const [loadedUserId, setLoadedUserId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(0);

  const refresh = useCallback(async () => {
    const currentRequest = ++requestId.current;
    if (!user || !supabase) {
      setMemberships([]);
      setLoadedUserId(null);
      setError(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    const { data, error: queryError } = await supabase
      .from("organisation_memberships")
      .select("organisation_id, role, organisations(id, name, slug)")
      .eq("user_id", user.id)
      .order("created_at", { ascending: true });
    if (currentRequest !== requestId.current) return;
    if (queryError) {
      setError(queryError.message);
      setMemberships([]);
    } else {
      setMemberships((data ?? []) as unknown as OrganisationMembership[]);
    }
    setLoadedUserId(user.id);
    setLoading(false);
  }, [user]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (activeId && !memberships.some(({ organisation_id }) => organisation_id === activeId)) {
      setActiveId("");
      window.localStorage.removeItem(STORAGE_KEY);
    } else if (!activeId && memberships.length > 0) {
      setActiveId(memberships[0].organisation_id);
      window.localStorage.setItem(STORAGE_KEY, memberships[0].organisation_id);
    }
  }, [activeId, memberships]);

  const setActiveOrganisationId = (id: string) => {
    setActiveId(id);
    window.localStorage.setItem(STORAGE_KEY, id);
  };

  const activeOrganisation = useMemo(
    () =>
      memberships.find(({ organisation_id }) => organisation_id === activeId)?.organisations ??
      null,
    [memberships, activeId],
  );

  return (
    <OrganisationContext.Provider
      value={{
        memberships,
        activeOrganisation,
        setActiveOrganisationId,
        refresh,
        loading: loading || authLoading || Boolean(user && loadedUserId !== user.id),
        error,
      }}
    >
      {children}
    </OrganisationContext.Provider>
  );
}

export function useOrganisations() {
  const context = useContext(OrganisationContext);
  if (!context) throw new Error("useOrganisations must be used inside OrganisationProvider");
  return context;
}
