export const ORBIT_BRAND = {
  name: "ORBIT",
  tagline: "One world. Every business.",
  company: "Codestack Software Solutions",
} as const;

/** Route paths shared between the web app and tests. */
export const ROUTES = {
  home: "/",
  auth: "/auth",
  onboarding: "/onboarding",
  dashboard: "/app",
  travel: "/app/travel",
  travelEnquiries: "/app/travel/enquiries",
  travelQuotations: "/app/travel/quotations",
  travelQuotationNew: "/app/travel/quotations/new",
  applications: "/app/applications",
  organisationSettings: "/app/organisation",
  platformAdmin: "/platform-admin",
} as const;
