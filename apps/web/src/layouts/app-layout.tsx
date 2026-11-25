import { ORBIT_BRAND, ROUTES } from "@orbit/shared";
import { LayoutDashboard, Plane } from "lucide-react";
import { Link, NavLink, Outlet } from "react-router-dom";
import { OrbitMark } from "@/components/orbit-mark";
import { cn } from "@/lib/utils";

const nav = [
  { to: ROUTES.dashboard, label: "Dashboard", icon: LayoutDashboard, end: true },
  { to: ROUTES.travel, label: "ORBIT Travel", icon: Plane, end: false },
];

export function AppLayout() {
  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <aside className="border-b bg-ink text-white md:w-60 md:border-b-0">
        <Link to={ROUTES.home} className="flex h-16 items-center gap-2 px-4">
          <OrbitMark className="size-8 text-white" />
          <span className="font-display text-xl font-bold">{ORBIT_BRAND.name}</span>
        </Link>
        <nav
          aria-label="Applications"
          className="flex gap-1 overflow-x-auto px-2 pb-2 md:flex-col md:pb-0"
        >
          {nav.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                cn(
                  "flex items-center gap-2 rounded-md px-3 py-2 text-sm whitespace-nowrap hover:bg-white/10",
                  isActive && "bg-white/15 font-medium",
                )
              }
            >
              <Icon className="size-4" aria-hidden /> {label}
            </NavLink>
          ))}
        </nav>
      </aside>
      <div className="flex-1">
        <p className="border-b bg-accent/20 px-4 py-2 text-sm text-ink">
          Preview shell: sign-in and organisation data are not connected yet.
        </p>
        <main className="mx-auto max-w-5xl p-4 sm:p-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
