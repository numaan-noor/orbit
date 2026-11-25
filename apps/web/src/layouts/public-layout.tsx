import { ORBIT_BRAND, ROUTES } from "@orbit/shared";
import { Link, Outlet, useLocation } from "react-router-dom";
import { OrbitMark } from "@/components/orbit-mark";
import { Button } from "@/components/ui/button";

export function PublicLayout() {
  const { pathname } = useLocation();
  const showNavigation = pathname === ROUTES.home || pathname === ROUTES.platformAdmin;

  return (
    <div className="flex min-h-screen flex-col">
      {showNavigation && (
        <header className="border-b border-[#e6e8ef] bg-white">
          <div className="mx-auto flex h-[72px] max-w-7xl items-center justify-between px-5 sm:px-8">
            <Link to={ROUTES.home} className="flex items-center gap-2.5 text-ink">
              <OrbitMark className="size-8" />
              <span className="text-[25px] font-semibold tracking-[.15em]">{ORBIT_BRAND.name}</span>
            </Link>
            <nav className="flex items-center gap-2">
              <Button asChild variant="ghost">
                <Link to={ROUTES.auth}>Sign in</Link>
              </Button>
              <Button asChild>
                <Link to={ROUTES.onboarding}>Get started</Link>
              </Button>
            </nav>
          </div>
        </header>
      )}
      <main className="flex-1">
        <Outlet />
      </main>
      {showNavigation && (
        <footer className="border-t border-[#e6e8ef] bg-white py-6 text-sm text-muted-foreground">
          <div className="mx-auto flex max-w-7xl flex-wrap justify-between gap-3 px-5 sm:px-8">
            <span>ORBIT — {ORBIT_BRAND.tagline}</span>
            <span>By {ORBIT_BRAND.company}</span>
          </div>
        </footer>
      )}
    </div>
  );
}
