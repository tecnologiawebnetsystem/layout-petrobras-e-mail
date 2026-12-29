import { fireEvent, render, screen } from "@testing-library/react"
import { AppHeader } from "./app-header"
import { AppShell } from "./app-shell"
import { useAuthStore } from "@/lib/stores/auth-store"

const mockPush = jest.fn()
let mockedPathname = "/upload"

jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush }),
  usePathname: () => mockedPathname,
}))

const setUser = (userType: "internal" | "auditor") =>
  useAuthStore.setState({
    user: {
      id: "user-1",
      name: "Pessoa de Teste",
      email: "pessoa@example.com",
      userType,
    },
    isAuthenticated: true,
    _hasHydrated: true,
  })

const openProfileMenu = () => {
  fireEvent.keyDown(screen.getByRole("button", { name: /Pessoa de Teste/ }), {
    key: "Enter",
    code: "Enter",
  })
}

beforeEach(() => {
  mockedPathname = "/upload"
  mockPush.mockClear()
  setUser("internal")
})

it("mostra os módulos do perfil dentro do cartão e não exibe barra lateral", () => {
  render(
    <>
      <AppHeader />
      <AppShell>
        <main>Conteúdo</main>
      </AppShell>
    </>,
  )

  openProfileMenu()

  expect(screen.getByRole("menuitem", { name: "Compartilhar" })).toBeTruthy()
  expect(screen.getByRole("menuitem", { name: "Meus Compartilhamentos" })).toBeTruthy()
  expect(screen.queryByRole("complementary", { name: "Painel de navegação" })).toBeNull()
})

it("mantém a filtragem de módulos conforme as permissões do perfil", () => {
  setUser("auditor")
  render(<AppHeader />)

  openProfileMenu()

  expect(screen.getByRole("menuitem", { name: "Atividades Realizadas (Monitor)" })).toBeTruthy()
  expect(screen.queryByRole("menuitem", { name: "Compartilhar" })).toBeNull()
})

it("navega ao selecionar um módulo do cartão do perfil", () => {
  render(<AppHeader />)

  openProfileMenu()
  fireEvent.click(screen.getByRole("menuitem", { name: "Meus Compartilhamentos" }))

  expect(mockPush).toHaveBeenCalledWith("/compartilhamentos")
})
