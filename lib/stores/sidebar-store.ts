/**
 * Sidebar Store — preferência de exibição do painel de navegação lateral.
 * Persistida apenas como preferência de interface (mesmo padrão do theme-store).
 */

import { create } from "zustand"
import { persist } from "zustand/middleware"

export const SIDEBAR_WIDTH_COLLAPSED = "4.5rem"
export const SIDEBAR_WIDTH_EXPANDED = "16rem"

interface SidebarState {
  collapsed: boolean
  toggle: () => void
  setCollapsed: (collapsed: boolean) => void
}

export const useSidebarStore = create<SidebarState>()(
  persist(
    (set) => ({
      collapsed: false,
      toggle: () => set((state) => ({ collapsed: !state.collapsed })),
      setCollapsed: (collapsed) => set({ collapsed }),
    }),
    {
      name: "petrobras-sidebar-storage",
    },
  ),
)
