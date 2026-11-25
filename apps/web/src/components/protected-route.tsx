import { Navigate, Outlet, useLocation } from "react-router-dom";
import { LoadingState } from "@/components/page-state";
import { useAuth } from "@/features/auth/auth-context";

export function ProtectedRoute() {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <LoadingState />;
  if (!user) return <Navigate to="/auth" replace state={{ from: location }} />;
  return <Outlet />;
}
