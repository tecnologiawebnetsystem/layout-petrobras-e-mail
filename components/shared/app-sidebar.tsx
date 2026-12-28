"use client"

import type React from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { PanelLeftClose, PanelLeftOpen } from "lucide-react"
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"
import { useAuthStore } from "@/lib/stores/auth-store"
import {
  SIDEBAR_WIDTH_COLLAPSED,
  SIDEBAR_WIDTH_EXPANDED,
  useSidebarStore,
} from "@/lib/stores/sidebar-store"
import { getNavItems, type NavItem } from "@/lib/auth/nav-items"
import { getProfileTheme } from "@/lib/auth/profile-theme"

function isRouteActive(pathname: string, route: string) {
  return pathname === route || pathname.startsWith(`${route}/`)
}

function SidebarItem({
  item,
  active,
  collapsed,
  activeStyle,
}: {
  item: NavItem
  active: boolean
  collapsed: boolean
  activeStyle: React.CSSProperties
}) {
  const Icon = item.icon

  const link = (
    <Link
      href={item.route}
      aria-current={active ? "page" : undefined}
      title={collapsed ? undefined : item.label}
      className={cn(
        "relative flex items-center rounded-xl text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
        collapsed ? "h-11 w-11 justify-center" : "min-h-11 gap-3 px-3 py-2.5",
        active
          ? "text-white shadow-sm"
          : "text-muted-foreground hover:bg-muted hover:text-foreground",
      )}
      style={active ? activeStyle : undefined}
    >
      {active && !collapsed && (
        <span
          aria-hidden="true"
          className="absolute left-0 top-1/2 h-6 w-1 -translate-y-1/2 rounded-r-full bg-accent"
        />
      )}
      <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
      {collapsed ? (
        <span className="sr-only">{item.label}</span>
      ) : (
        <span className="truncate">{item.label}</span>
      )}
    </Link>
  )

  if (!collapsed) {
    return <li>{link}</li>
  }

  return (
    <li className="flex justify-center">
      <Tooltip>
        <TooltipTrigger asChild>{link}</TooltipTrigger>
        <TooltipContent side="right">{item.label}</TooltipContent>
      </Tooltip>
    </li>
  )
}

export function AppSidebar() {
  const { user } = useAuthStore()
  const pathname = usePathname()
  const { collapsed, toggle } = useSidebarStore()

  const navItems = getNavItems(user)
  const theme = getProfileTheme(user?.userType)
  const ProfileIcon = theme.Icon

  if (navItems.length === 0) return null

  return (
    <TooltipProvider delayDuration={150}>
      <aside
        aria-label="Painel de navegação"
        data-collapsed={collapsed}
        className="fixed inset-y-0 left-0 z-50 hidden flex-col border-r border-border/60 bg-sidebar text-sidebar-foreground shadow-sm transition-[width] duration-200 ease-out md:flex"
        style={{ width: collapsed ? SIDEBAR_WIDTH_COLLAPSED : SIDEBAR_WIDTH_EXPANDED }}
      >
        {/* Faixa tricolor Petrobras: verde, amarelo e azul */}
        <div
          aria-hidden="true"
          className="h-1.5 w-full shrink-0"
          style={{
            background:
              "linear-gradient(90deg, #00a859 0% 40%, #fdb913 40% 60%, #003f7f 60% 100%)",
          }}
        />

        <div
          className={cn(
            "flex items-center gap-2 pb-3 pt-4",
            collapsed ? "justify-center px-2" : "justify-between px-4",
          )}
        >
          {!collapsed && (
            <div className="min-w-0">
              <p className="truncate text-sm font-bold leading-tight text-foreground">
                Compartilhamento
              </p>
              <p className="truncate text-[11px] font-medium leading-tight text-muted-foreground">
                Seguro de Arquivos
              </p>
            </div>
          )}

          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={toggle}
                aria-expanded={!collapsed}
                aria-label={
                  collapsed ? "Expandir menu de navegação" : "Recolher menu de navegação"
                }
                className={cn(
                  "flex shrink-0 cursor-pointer items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
                  collapsed ? "h-11 w-11" : "h-10 w-10",
                )}
              >
                {collapsed ? (
                  <PanelLeftOpen className="h-5 w-5" aria-hidden="true" />
                ) : (
                  <PanelLeftClose className="h-5 w-5" aria-hidden="true" />
                )}
              </button>
            </TooltipTrigger>
            <TooltipContent side={collapsed ? "right" : "bottom"}>
              {collapsed ? "Expandir menu" : "Recolher menu"}
            </TooltipContent>
          </Tooltip>
        </div>

        <nav aria-label="Módulos" className="flex-1 overflow-y-auto px-3 py-2">
          {!collapsed && (
            <p className="px-2 pb-2 text-[11px] font-semibold uppercase tracking-widest text-muted-foreground">
              Menu
            </p>
          )}
          <ul className="flex flex-col gap-1">
            {navItems.map((item) => (
              <SidebarItem
                key={item.route}
                item={item}
                active={isRouteActive(pathname, item.route)}
                collapsed={collapsed}
                activeStyle={theme.sidebarActiveStyle}
              />
            ))}
          </ul>
        </nav>

        <div className="border-t border-border/60 p-3">
          <div
            className={cn(
              "flex items-center rounded-xl bg-muted/60 text-xs font-semibold text-muted-foreground",
              collapsed ? "justify-center py-2" : "gap-2 px-2.5 py-2",
            )}
            title={`Perfil: ${theme.label}`}
          >
            <ProfileIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
            {!collapsed && <span className="truncate">Perfil: {theme.label}</span>}
            {collapsed && <span className="sr-only">Perfil: {theme.label}</span>}
          </div>
        </div>
      </aside>
    </TooltipProvider>
  )
}
