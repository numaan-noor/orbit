import { ORBIT_BRAND, ROUTES } from "@orbit/shared";
import { Link, Outlet } from "react-router-dom";
import { OrbitMark } from "@/components/orbit-mark";
import { Button } from "@/components/ui/button";

export function PublicLayout() {
  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link to={ROUTES.home} className="flex items-center gap-2 text-ink">
            <OrbitMark className="size-8" />
            <span className="font-display text-xl font-bold tracking-tight">
              {ORBIT_BRAND.name}
            </span>
          </Link>
          <nav className="flex items-center gap-2">
            <Button asChild variant="ghost">
              <Link to={ROUTES.auth}>Sign in</Link>
            </Button>
            <Button asChild>
              <Link to={ROUTES.onboarding}>Create organisation</Link>
            </Button>
          </nav>
        </div>
      </header>
      <main className="flex-1">
        <Outlet />
      </main>
      <footer className="border-t py-6 text-sm text-muted-foreground">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">© {ORBIT_BRAND.company}</div>
      </footer>
    </div>
  );
}
