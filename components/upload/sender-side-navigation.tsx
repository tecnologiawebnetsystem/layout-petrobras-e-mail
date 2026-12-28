"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuthStore } from "@/lib/stores/auth-store";
import { getNavItems } from "@/lib/auth/nav-items";
import { cn } from "@/lib/utils";

export function SenderSideNavigation() {
  const { user } = useAuthStore();
  const pathname = usePathname();
  const navItems = getNavItems(user);

  return (
    <aside className="h-fit rounded-xl border bg-card p-3 shadow-sm lg:sticky lg:top-6">
      <nav aria-label="Navegação principal">
        <p className="px-3 pb-2 pt-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Navegação
        </p>
        <ul className="flex gap-2 overflow-x-auto lg:flex-col">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = pathname === item.route;

            return (
              <li key={item.route} className="shrink-0 lg:w-full">
                <Link
                  href={item.route}
                  aria-current={isActive ? "page" : undefined}
                  className={cn(
                    "flex items-center gap-3 rounded-lg px-3 py-3 text-sm font-medium transition-colors",
                    "hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    isActive
                      ? "bg-primary/10 text-primary"
                      : "text-muted-foreground",
                  )}
                >
                  <Icon aria-hidden="true" className="size-5 shrink-0" />
                  <span className="whitespace-nowrap">{item.label}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </aside>
  );
}
