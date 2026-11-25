import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";

export type ApplicationRecord = {
  id: string;
  slug: string;
  name: string;
  description: string;
  category: string;
  is_available: boolean;
};

export type OrganisationApplication = {
  id: string;
  organisation_id: string;
  application_id: string;
  status: "active" | "suspended";
  applications: ApplicationRecord;
};

export function useOrganisationApplications(organisationId: string | undefined) {
  return useQuery({
    queryKey: ["organisation-applications", organisationId],
    enabled: Boolean(organisationId && supabase),
    queryFn: async () => {
      if (!supabase || !organisationId) throw new Error("Supabase is not configured.");
      const { data, error } = await supabase
        .from("organisation_applications")
        .select(
          "id, organisation_id, status, applications(id, slug, name, description, category, is_available)",
        )
        .eq("organisation_id", organisationId)
        .order("activated_at", { ascending: true });
      if (error) throw error;
      return (data ?? []) as unknown as OrganisationApplication[];
    },
  });
}

export function useApplicationCatalogue() {
  return useQuery({
    queryKey: ["application-catalogue"],
    enabled: Boolean(supabase),
    queryFn: async () => {
      if (!supabase) throw new Error("Supabase is not configured.");
      const { data, error } = await supabase
        .from("applications")
        .select("id, slug, name, description, category, is_available")
        .order("name");
      if (error) throw error;
      return (data ?? []) as unknown as ApplicationRecord[];
    },
  });
}
