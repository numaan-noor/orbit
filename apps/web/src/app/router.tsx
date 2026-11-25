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
            ],
          },
        ],
      },
      { path: "*", ...page(() => import("@/routes/not-found")) },
    ],
  },
];
