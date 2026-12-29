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
    <aside className="app-sidebar fixed inset-y-16 left-0 z-40 hidden w-64 flex-col border-r bg-card shadow-sm md:flex">
      <div className="flex min-h-28 flex-col items-center justify-center border-b border-t-4 border-t-primary px-4 text-center">
        <span className="text-lg font-bold leading-tight text-primary">Compartilhamento</span>
        <span className="text-xs font-semibold tracking-wide text-primary">SEGURO DE ARQUIVOS</span>
      </div>
      <nav aria-label="Navegação principal" className="p-4">
        <p className="px-3 pb-2 pt-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Menu
        </p>
        <ul className="flex flex-col gap-2">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = pathname === item.route;

            return (
              <li key={item.route} className="w-full">
                <Link
                  href={item.route}
                  aria-current={isActive ? "page" : undefined}
                  className={cn(
                    "relative flex items-center gap-3 rounded-lg px-3 py-3 text-sm font-medium transition-colors",
                    "hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    isActive ? "bg-secondary/10 text-secondary" : "text-muted-foreground",
                  )}
                >
                  {isActive && (
                    <span aria-hidden="true" className="absolute inset-y-3 left-0 w-1 rounded-r-full bg-accent" />
                  )}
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
