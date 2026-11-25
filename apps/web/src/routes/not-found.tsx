import { ErrorState } from "@/components/page-state";

export default function NotFound() {
  return (
    <ErrorState title="Page not found" message="Check the address or go back to the start page." />
  );
}
