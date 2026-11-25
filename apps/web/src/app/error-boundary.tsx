import { isRouteErrorResponse, useRouteError } from "react-router-dom";
import { ErrorState } from "@/components/page-state";

/** Used as the router errorElement, so render and loader errors land here. */
export function RouteError() {
  const error = useRouteError();
  if (isRouteErrorResponse(error) && error.status === 404) {
    return (
      <ErrorState
        title="Page not found"
        message="Check the address or go back to the start page."
      />
    );
  }
  const message = error instanceof Error ? error.message : undefined;
  return <ErrorState message={message} onRetry={() => window.location.reload()} />;
}
