import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { SWRConfig } from "swr"
import { apiFetch } from "@/lib/services/api-fetch"
import MonitorPage from "./page"

jest.mock("@/lib/stores/auth-store", () => ({
  useAuthStore: (selector: (state: { _hasHydrated: boolean }) => boolean) =>
    selector({ _hasHydrated: true }),
}))
jest.mock("@/lib/services/api-fetch", () => ({ apiFetch: jest.fn() }))
jest.mock("@/components/auth/protected-route", () => ({
  ProtectedRoute: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}))
jest.mock("@/components/shared/app-header", () => ({ AppHeader: () => null }))
jest.mock("@/components/shared/breadcrumb-nav", () => ({ BreadcrumbNav: () => null }))
jest.mock("@/components/shared/scroll-to-top", () => ({ ScrollToTop: () => null }))
jest.mock("@/components/shared/page-header", () => ({ PageHeader: () => null }))
jest.mock("@/components/shared/export-csv-dialog", () => ({ ExportCsvDialog: () => null }))
jest.mock("@/components/monitor/email-detail-dialog", () => ({ EmailDetailDialog: () => null }))
jest.mock("@/components/ui/draggable-scroll", () => ({
  DraggableScroll: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}))

const mockApiFetch = jest.mocked(apiFetch)

function emailResponse(address: string) {
  return {
    emails: [{
      id: 1,
      email_type: "system",
      status: "failed",
      to_email: address,
      subject: "Teste",
      error_message: null,
      error_code: null,
      share_id: null,
      created_at: null,
    }],
    pagination: { current_page: 1, total_pages: 1, total_items: 1, limit: 50 },
  }
}

async function openEmailsTab() {
  render(
    <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
      <MonitorPage />
    </SWRConfig>,
  )
  const tab = await screen.findByRole("tab", { name: "E-mails" })
  await act(async () => {
    fireEvent.mouseDown(tab, { button: 0, ctrlKey: false })
  })
}

beforeEach(() => {
  mockApiFetch.mockReset()
})

it("informa a falha ao carregar e permite tentar novamente", async () => {
  let attempts = 0
  mockApiFetch.mockImplementation((path) => {
    if (!path.startsWith("/monitor/emails?")) return Promise.resolve(null)
    attempts += 1
    return attempts === 1
      ? Promise.reject(new Error("Falha na API"))
      : Promise.resolve(emailResponse("falha@example.com"))
  })

  await openEmailsTab()

  expect(await screen.findByText("Não foi possível carregar os e-mails.")).toBeTruthy()
  expect(screen.queryByText("Nenhum e-mail encontrado")).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }))
  expect(await screen.findByText("falha@example.com")).toBeTruthy()
})

it("mantém o resultado do filtro mais recente quando respostas chegam fora de ordem", async () => {
  let resolveFirst!: (value: ReturnType<typeof emailResponse>) => void
  let resolveLast!: (value: ReturnType<typeof emailResponse>) => void
  const first = new Promise<ReturnType<typeof emailResponse>>((resolve) => { resolveFirst = resolve })
  const last = new Promise<ReturnType<typeof emailResponse>>((resolve) => { resolveLast = resolve })
  mockApiFetch.mockImplementation((path) => {
    if (path.includes("search=primeiro")) return first
    if (path.includes("search=ultimo")) return last
    if (path.startsWith("/monitor/emails?")) {
      return Promise.resolve({
        emails: [],
        pagination: { current_page: 1, total_pages: 1, total_items: 0, limit: 50 },
      })
    }
    return Promise.resolve(null)
  })

  await openEmailsTab()
  const search = screen.getByPlaceholderText("Buscar por destinatário, assunto ou erro...")
  fireEvent.change(search, { target: { value: "primeiro" } })
  await waitFor(() => expect(mockApiFetch).toHaveBeenCalledWith(
    expect.stringContaining("search=primeiro"),
  ))
  fireEvent.change(search, { target: { value: "ultimo" } })
  await waitFor(() => expect(mockApiFetch).toHaveBeenCalledWith(
    expect.stringContaining("search=ultimo"),
  ))
  await act(async () => { resolveLast(emailResponse("novo@example.com")) })
  expect(await screen.findByText("novo@example.com")).toBeTruthy()
  await act(async () => { resolveFirst(emailResponse("antigo@example.com")) })

  expect(screen.getByText("novo@example.com")).toBeTruthy()
  expect(screen.queryByText("antigo@example.com")).toBeNull()
})
