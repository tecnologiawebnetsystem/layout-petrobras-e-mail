import { render, screen } from "@testing-library/react"
import UploadPage from "./page"

jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: jest.fn() }),
}))
jest.mock("@/lib/stores/auth-store", () => ({
  useAuthStore: () => ({
    user: { autoApprove: false, manager: null },
    isAuthenticated: true,
    _hasHydrated: true,
    accessToken: "token",
  }),
}))
jest.mock("@/lib/stores/workflow-store", () => ({
  useWorkflowStore: () => ({ uploads: [], loadUploads: jest.fn() }),
}))
jest.mock("@/components/auth/protected-route", () => ({
  ProtectedRoute: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}))
jest.mock("@/components/shared/app-header", () => ({ AppHeader: () => null }))
jest.mock("@/components/shared/breadcrumb-nav", () => ({ BreadcrumbNav: () => null }))
jest.mock("@/components/shared/page-header", () => ({ PageHeader: () => null }))
jest.mock("@/components/shared/scroll-to-top", () => ({ ScrollToTop: () => null }))
jest.mock("@/components/shared/notification-modal", () => ({ NotificationModal: () => null }))
jest.mock("@/components/dashboard/metrics-dashboard", () => ({
  MetricsDashboard: () => <div data-testid="metricas-upload" />,
}))
jest.mock("@/components/upload/upload-success-modal", () => ({ UploadSuccessModal: () => null }))
jest.mock("@/components/upload/mip-auth-modal", () => ({ MipAuthModal: () => null }))
jest.mock("@/components/upload/drag-drop-zone", () => ({
  DragDropZone: () => <div data-testid="secao-anexos" />,
}))
jest.mock("@/components/upload/expiration-select", () => ({
  ExpirationSelect: () => <div data-testid="secao-tempo" />,
}))
jest.mock("@/components/upload/recipient-field", () => ({
  RecipientField: () => <div data-testid="secao-destinatario" />,
}))
jest.mock("@/components/sender/approver-info-card", () => ({
  ApproverInfoCard: () => <div data-testid="secao-aprovador" />,
}))

it("exibe anexos, tempo de disponibilidade e descricao antes do aprovador", () => {
  render(<UploadPage />)

  const secoes = [
    screen.getByTestId("secao-anexos"),
    screen.getByTestId("secao-tempo"),
    screen.getByLabelText("Descrição do envio"),
    screen.getByTestId("secao-aprovador"),
    screen.getByTestId("secao-destinatario"),
  ]

  for (let i = 1; i < secoes.length; i += 1) {
    expect(
      secoes[i - 1].compareDocumentPosition(secoes[i]) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
  }
})

it("exibe as métricas somente depois do formulário na página Upload", () => {
  render(<UploadPage />)

  const formulario = screen.getByLabelText("Enviar arquivos para aprovacao").closest("form")
  const metricas = screen.getByTestId("metricas-upload")

  expect(formulario).not.toBeNull()
  expect(
    formulario!.compareDocumentPosition(metricas) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy()
})
