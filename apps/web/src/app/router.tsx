import { ROUTES } from "@orbit/shared";
import { Outlet, type RouteObject } from "react-router-dom";
import { RouteError } from "./error-boundary";
import { LoadingState } from "@/components/page-state";
import { PublicLayout } from "@/layouts/public-layout";
import { AppLayout } from "@/layouts/app-layout";
import { ProtectedRoute } from "@/components/protected-route";

const page = (load: () => Promise<{ default: React.ComponentType }>) => ({
  lazy: async () => ({ Component: (await load()).default }),
});

export const routes: RouteObject[] = [
  {
    element: <Outlet />,
    errorElement: <RouteError />,
    hydrateFallbackElement: <LoadingState />,
    children: [
      {
        element: <PublicLayout />,
        children: [
          { path: ROUTES.home, ...page(() => import("@/routes/landing")) },
          { path: ROUTES.auth, ...page(() => import("@/routes/auth")) },
          {
            element: <ProtectedRoute />,
            children: [{ path: ROUTES.onboarding, ...page(() => import("@/routes/onboarding")) }],
          },
          { path: ROUTES.platformAdmin, ...page(() => import("@/routes/platform-admin")) },
        ],
      },
      {
        element: <ProtectedRoute />,
        children: [
          {
            element: <AppLayout />,
            children: [
              { path: ROUTES.dashboard, ...page(() => import("@/routes/dashboard")) },
              { path: ROUTES.travel, ...page(() => import("@/features/travel/travel-home")) },
              {
                path: ROUTES.travelEnquiries,
                ...page(() => import("@/features/travel/enquiries-page")),
              },
              {
                path: ROUTES.travelQuotations,
                ...page(() => import("@/features/travel/quotations-page")),
              },
              {
                path: ROUTES.travelQuotationNew,
                ...page(() => import("@/features/travel/quotation-builder-page")),
              },
              {
                path: ROUTES.travelBookings,
                ...page(() => import("@/features/travel/bookings-page")),
              },
              {
                path: ROUTES.travelCustomers,
                ...page(() => import("@/features/travel/customers-page")),
              },
              {
                path: ROUTES.travelSuppliers,
                ...page(() => import("@/features/travel/suppliers-page")),
              },
              { path: ROUTES.crm, ...page(() => import("@/features/crm/crm-dashboard")) },
              { path: ROUTES.crmLeads, ...page(() => import("@/features/crm/leads-page")) },
              { path: ROUTES.crmContacts, ...page(() => import("@/features/crm/contacts-page")) },
              { path: ROUTES.crmAccounts, ...page(() => import("@/features/crm/accounts-page")) },
              {
                path: ROUTES.crmOpportunities,
                ...page(() => import("@/features/crm/opportunities-page")),
              },
              {
                path: ROUTES.crmActivities,
                ...page(() => import("@/features/crm/activities-page")),
              },
              { path: ROUTES.crmCalendar, ...page(() => import("@/features/crm/calendar-page")) },
              { path: ROUTES.crmSupport, ...page(() => import("@/features/crm/support-page")) },
              { path: ROUTES.crmTeam, ...page(() => import("@/features/crm/team-page")) },
              { path: ROUTES.crmCampaigns, ...page(() => import("@/features/crm/campaigns-page")) },
              { path: ROUTES.crmProducts, ...page(() => import("@/features/crm/products-page")) },
              { path: ROUTES.crmQuotes, ...page(() => import("@/features/crm/quotes-page")) },
              { path: ROUTES.crmOrders, ...page(() => import("@/features/crm/orders-page")) },
              { path: ROUTES.crmReports, ...page(() => import("@/features/crm/reports-page")) },
              { path: ROUTES.crmSearch, ...page(() => import("@/features/crm/search-page")) },
              {
                path: ROUTES.crmCustomFields,
                ...page(() => import("@/features/crm/custom-fields-page")),
              },
              {
                path: ROUTES.crmAutomation,
                ...page(() => import("@/features/crm/automation-page")),
              },
              {
                path: ROUTES.crmEmailTemplates,
                ...page(() => import("@/features/crm/email-templates-page")),
              },
              { path: ROUTES.crmSettings, ...page(() => import("@/features/crm/settings-page")) },
              { path: ROUTES.applications, ...page(() => import("@/routes/applications")) },
              {
                path: ROUTES.organisationSettings,
                ...page(() => import("@/routes/organisation-settings")),
              },
            ],
          },
        ],
      },
      { path: "*", ...page(() => import("@/routes/not-found")) },
    ],
  },
];
