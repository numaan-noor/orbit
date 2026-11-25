import { ShieldAlert } from "lucide-react";

/**
 * Placeholder only. Real protection must be enforced server-side (database policies and
 * server functions). This page deliberately performs no client-side role check.
 */
export default function PlatformAdmin() {
  return (
    <section className="mx-auto max-w-md px-4 py-16">
      <ShieldAlert className="size-8 text-destructive" aria-hidden />
      <h1 className="mt-3 text-3xl font-bold">Restricted</h1>
      <p className="mt-2 text-muted-foreground">
        Platform administration is for authorised ORBIT staff only and is not available yet.
      </p>
    </section>
  );
}
