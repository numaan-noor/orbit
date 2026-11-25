import { useOrganisations } from "@/features/organisations/organisation-context";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Plane, ShieldCheck } from "lucide-react";
import { Link } from "react-router-dom";
import { ROUTES } from "@orbit/shared";

export default function Dashboard() {
  const { activeOrganisation, memberships } = useOrganisations();
  const role = memberships.find(
    ({ organisations }) => organisations.id === activeOrganisation?.id,
  )?.role;

  return (
    <div>
      <p className="text-sm font-medium text-primary">ORBIT platform</p>
      <h1 className="mt-1 text-3xl font-bold">Good to see you</h1>
      <p className="mt-2 max-w-prose text-muted-foreground">
        Manage applications for{" "}
        <strong className="font-semibold text-foreground">{activeOrganisation?.name}</strong>. Your
        workspace data is protected by organisation membership policies.
      </p>
      <div className="mt-8 grid gap-4 sm:grid-cols-2">
        <Link to={ROUTES.travel} className="group block rounded-xl focus-visible:outline-none">
          <Card className="h-full transition-colors group-hover:border-primary/50 group-hover:bg-card">
            <CardHeader className="flex flex-row items-center gap-3">
              <span className="grid size-11 place-items-center rounded-lg bg-primary/10 text-primary">
                <Plane className="size-5" aria-hidden />
              </span>
              <div>
                <CardTitle>ORBIT Travel</CardTitle>
                <p className="mt-1 text-sm text-muted-foreground">Travel business management</p>
              </div>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-muted-foreground">
                Open the Travel workspace. Enquiries, itineraries and bookings are being built in
                upcoming increments.
              </p>
              <span className="mt-4 inline-flex rounded-full bg-muted px-2.5 py-1 text-xs font-medium">
                Foundation preview
              </span>
            </CardContent>
          </Card>
        </Link>
        <Card>
          <CardHeader className="flex flex-row items-center gap-3">
            <span className="grid size-11 place-items-center rounded-lg bg-muted text-foreground">
              <ShieldCheck className="size-5" aria-hidden />
            </span>
            <div>
              <CardTitle>Workspace access</CardTitle>
              <p className="mt-1 text-sm text-muted-foreground">Your current role</p>
            </div>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-semibold capitalize">{role ?? "Member"}</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Membership controls which organisation data you can access.
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
