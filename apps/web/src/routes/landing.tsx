import { ORBIT_BRAND, ROUTES } from "@orbit/shared";
import { Link } from "react-router-dom";
import { OrbitMark } from "@/components/orbit-mark";
import { Button } from "@/components/ui/button";
import { env } from "@/lib/env";

export default function Landing() {
  return (
    <section className="mx-auto grid max-w-6xl items-center gap-8 px-4 py-12 sm:px-6 md:grid-cols-2 md:py-20">
      <div>
        <h1 className="text-5xl font-bold text-ink sm:text-6xl">{ORBIT_BRAND.tagline}</h1>
        <p className="mt-5 max-w-prose text-lg text-muted-foreground">
          ORBIT is a set of business applications built for specific industries. It starts with
          ORBIT Travel, for agencies, tour operators and destination companies.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Button asChild size="lg">
            <Link to={ROUTES.onboarding}>Create organisation</Link>
          </Button>
          <Button asChild size="lg" variant="outline">
            <Link to={ROUTES.dashboard}>Open the app shell</Link>
          </Button>
        </div>
        <p className="mt-6 text-sm text-muted-foreground">
          Backend connection:{" "}
          {env.isSupabaseConfigured ? "configured" : "not configured (see README)"}
        </p>
      </div>
      <OrbitMark animated className="mx-auto w-full max-w-md text-dal" />
    </section>
  );
}
