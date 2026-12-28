"use client"

import type React from "react"
import { usePathname } from "next/navigation"
import { useAuthStore } from "@/lib/stores/auth-store"
import {
  SIDEBAR_WIDTH_COLLAPSED,
  SIDEBAR_WIDTH_EXPANDED,
  useSidebarStore,
} from "@/lib/stores/sidebar-store"
import { getNavItems } from "@/lib/auth/nav-items"
import { AppSidebar } from "@/components/shared/app-sidebar"

// Rotas autenticadas que exibem o painel lateral de módulos.
// Login, páginas externas (download/verificação) e docs ficam sem painel.
const NAV_ROUTES = ["/upload", "/compartilhamentos", "/supervisor", "/logs", "/monitor"]

export function AppChrome({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const hasHydrated = useAuthStore((state) => state._hasHydrated)
  const user = useAuthStore((state) => state.user)
  const collapsed = useSidebarStore((state) => state.collapsed)

  const isNavRoute = NAV_ROUTES.some(
    (route) => pathname === route || pathname.startsWith(`${route}/`),
  )
  const showSidebar =
    hasHydrated && !!user && isNavRoute && getNavItems(user).length > 0

  const wrapperStyle = showSidebar
    ? ({
        "--app-sidebar-width": collapsed
          ? SIDEBAR_WIDTH_COLLAPSED
          : SIDEBAR_WIDTH_EXPANDED,
      } as React.CSSProperties)
    : undefined

  return (
    <>
      {showSidebar && <AppSidebar />}
      <div
        className={
          showSidebar
            ? "transition-[padding-left] duration-200 ease-out md:pl-[var(--app-sidebar-width)]"
            : undefined
        }
        style={wrapperStyle}
      >
        {children}
      </div>
    </>
  )
}
