import { fireEvent, render, screen } from "@testing-library/react"
import { BreadcrumbNav } from "./breadcrumb-nav"

const push = jest.fn()

jest.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
}))

beforeEach(() => {
  push.mockReset()
})

it("mostra so o icone de casa seguido do titulo da pagina", () => {
  const { container } = render(
    <BreadcrumbNav items={[{ label: "Meus Compartilhamentos" }]} dashboardLink="/upload" />,
  )

  const homeButton = screen.getByRole("button", { name: "Ir para Início" })
  expect(homeButton).toBeTruthy()
  expect(homeButton.className).toContain("cursor-pointer")
  expect(screen.getAllByRole("button")).toHaveLength(1)
  expect(container.textContent).not.toMatch(/in[ií]cio/i)
  expect(screen.getByText("Meus Compartilhamentos")).toBeTruthy()
  expect(container.querySelectorAll("svg.lucide-chevron-right")).toHaveLength(1)
})

it("descarta item inicial de Inicio mesmo que a pagina ainda o envie", () => {
  render(
    <BreadcrumbNav
      items={[{ label: "Início", href: "/supervisor" }, { label: "Painel do Gestor" }]}
      dashboardLink="/supervisor"
    />,
  )

  expect(screen.queryByText(/in[ií]cio/i)).toBeNull()
  expect(screen.getAllByRole("button")).toHaveLength(1)
  expect(screen.getByText("Painel do Gestor")).toBeTruthy()
})

it("navega pelo icone de casa e pelas migalhas intermediarias", () => {
  render(
    <BreadcrumbNav
      items={[{ label: "Arquivos", href: "/supervisor" }, { label: "Detalhe do Arquivo" }]}
      dashboardLink="/supervisor"
    />,
  )

  fireEvent.click(screen.getByRole("button", { name: "Ir para Início" }))
  fireEvent.click(screen.getByRole("button", { name: "Arquivos" }))

  expect(push).toHaveBeenNthCalledWith(1, "/supervisor")
  expect(push).toHaveBeenNthCalledWith(2, "/supervisor")
})
