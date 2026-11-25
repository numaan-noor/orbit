import { useEffect, useState } from "react";
import { ShieldAlert, ShieldCheck } from "lucide-react";
import { useAuth } from "@/features/auth/auth-context";
import { supabase } from "@/lib/supabase";

type AccessState = "checking" | "allowed" | "denied" | "unavailable";

export default function PlatformAdmin() {
  const { user, loading } = useAuth();
  const [access, setAccess] = useState<AccessState>("checking");

  useEffect(() => {
    let current = true;
    if (loading) return;
    if (!user || !supabase) {
      setAccess("denied");
      return;
    }
    void supabase
      .from("platform_memberships")
      .select("role")
      .eq("user_id", user.id)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!current) return;
        setAccess(error ? "unavailable" : data?.role === "platform_admin" ? "allowed" : "denied");
      });
    return () => {
      current = false;
    };
  }, [user, loading]);

  if (access === "checking")
    return (
      <section className="mx-auto max-w-2xl px-4 py-16" role="status">
        Checking access…
      </section>
    );
  if (access === "unavailable")
    return (
      <section className="mx-auto max-w-2xl px-4 py-16">
        <h1 className="text-2xl font-bold">Access could not be verified</h1>
        <p className="mt-2 text-muted-foreground">
          The platform membership check failed. Try again after confirming the Supabase project is
          configured.
        </p>
      </section>
    );
  if (access !== "allowed")
    return (
      <section className="mx-auto max-w-2xl px-4 py-16">
        <ShieldAlert className="size-8 text-destructive" aria-hidden />
        <h1 className="mt-3 text-3xl font-bold">Restricted</h1>
        <p className="mt-2 text-muted-foreground">
          Platform administration is for authorised ORBIT staff only.
        </p>
      </section>
    );
  return (
    <section className="mx-auto max-w-3xl px-4 py-12">
      <div className="flex items-center gap-3">
        <ShieldCheck className="size-8 text-primary" aria-hidden />
        <div>
          <p className="text-sm font-medium text-primary">ORBIT operations</p>
          <h1 className="text-3xl font-bold">Platform administration</h1>
        </div>
      </div>
      <div className="mt-8 rounded-xl border bg-card p-6">
        <h2 className="text-lg font-semibold">Platform access verified</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          Signed in as {user?.email}. Platform membership is managed separately from organisation
          roles.
        </p>
      </div>
    </section>
  );
}
