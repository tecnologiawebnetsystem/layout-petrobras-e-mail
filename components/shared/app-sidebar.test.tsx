import { fireEvent, render, screen } from "@testing-library/react"
import { AppSidebar } from "./app-sidebar"
import { useAuthStore } from "@/lib/stores/auth-store"
import { useSidebarStore } from "@/lib/stores/sidebar-store"

let mockedPathname = "/upload"

jest.mock("next/navigation", () => ({
  usePathname: () => mockedPathname,
}))
jest.mock("@/components/ui/petrobras-logo", () => ({ PetrobrasLogo: () => null }))
jest.mock("@/components/ui/tooltip", () => ({
  TooltipProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  Tooltip: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  TooltipTrigger: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  TooltipContent: () => null,
}))

const setUser = (user: Record<string, unknown>) =>
  useAuthStore.setState({
    user: user as never,
    isAuthenticated: true,
    _hasHydrated: true,
  })

beforeEach(() => {
  mockedPathname = "/upload"
  useSidebarStore.setState({ collapsed: false })
})

it("mostra apenas os módulos do perfil Remetente", () => {
  setUser({ userType: "internal" })
  render(<AppSidebar />)

  expect(screen.getByRole("link", { name: "Compartilhar" })).toBeTruthy()
  expect(screen.getByRole("link", { name: "Meus Compartilhamentos" })).toBeTruthy()
  expect(screen.queryByRole("link", { name: /Módulo Gestor/ })).toBeNull()
  expect(screen.queryByRole("link", { name: "Atividades Realizadas (Monitor)" })).toBeNull()
})

it("mostra os módulos do perfil Gestor e do Monitor conforme o perfil", () => {
  setUser({ userType: "supervisor" })
  const { unmount } = render(<AppSidebar />)
  expect(screen.getByRole("link", { name: /Módulo Gestor/ })).toBeTruthy()
  expect(screen.getByRole("link", { name: "Logs e Rastreamento" })).toBeTruthy()
  unmount()

  setUser({ userType: "auditor" })
  render(<AppSidebar />)
  expect(screen.getByRole("link", { name: "Atividades Realizadas (Monitor)" })).toBeTruthy()
  expect(screen.queryByRole("link", { name: "Compartilhar" })).toBeNull()
})

it("marca o módulo ativo também em rotas filhas", () => {
  mockedPathname = "/supervisor/detalhes/123"
  setUser({ userType: "supervisor" })
  render(<AppSidebar />)

  const link = screen.getByRole("link", { name: /Módulo Gestor/ })
  expect(link.getAttribute("aria-current")).toBe("page")
})

it("recolhe o menu mantendo os links acessíveis pelos ícones", () => {
  setUser({ userType: "internal" })
  render(<AppSidebar />)

  fireEvent.click(screen.getByRole("button", { name: "Recolher menu de navegação" }))

  expect(screen.getByRole("button", { name: "Expandir menu de navegação" })).toBeTruthy()
  expect(screen.getByRole("link", { name: "Compartilhar" })).toBeTruthy()
  expect(useSidebarStore.getState().collapsed).toBe(true)
})
