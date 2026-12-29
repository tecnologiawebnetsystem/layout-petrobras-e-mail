/**
 * Testes do api-fetch — interceptor central de chamadas ao backend.
 *
 * Cobre:
 * - Adição automática de Authorization header
 * - Tratamento de erros HTTP (400, 401, 500)
 * - Interceptor de refresh automático ao receber 401
 * - Retry da requisição original após refresh bem-sucedido
 * - Logout automático se refresh falhar
 * - Retorno undefined para respostas 204
 *
 * Execução:
 *   npm test -- lib/services/api-fetch.test.ts
 */

// ── Mocks ─────────────────────────────────────────────────────────────────────
global.fetch = jest.fn()

jest.mock("@/lib/stores/auth-store", () => ({
  useAuthStore: {
    getState: jest.fn(),
  },
}))

jest.mock("@/lib/env", () => ({
  getClientEnv: jest.fn(() => "dev"),
}))

import { apiFetch, ApiRequestError } from "./api-fetch"
import { useAuthStore } from "@/lib/stores/auth-store"
import { getClientEnv } from "@/lib/env"

const mockFetch = fetch as jest.Mock
const mockGetState = useAuthStore.getState as jest.Mock
const mockGetClientEnv = getClientEnv as jest.Mock

// ── Helpers ───────────────────────────────────────────────────────────────────
function makeStoreState(overrides = {}) {
  return {
    accessToken: "valid-access-token",
    refreshToken: "valid-refresh-token",
    updateAccessToken: jest.fn(),
    setTokens: jest.fn(),
    clearAuth: jest.fn(),
    ...overrides,
  }
}

function makeOkResponse(body: unknown, status = 200) {
  return {
    ok: true,
    status,
    json: async () => body,
    statusText: "OK",
  }
}

function makeErrorResponse(body: unknown, status: number) {
  return {
    ok: false,
    status,
    json: async () => body,
    statusText: "Error",
  }
}

beforeEach(() => {
  jest.clearAllMocks()
  mockGetClientEnv.mockReturnValue("dev")
})

// ─────────────────────────────────────────────────────────────────────────────
// Requisição bem-sucedida
// ─────────────────────────────────────────────────────────────────────────────

describe("apiFetch — sucesso", () => {
  it("deve adicionar Authorization header automaticamente", async () => {
    mockGetState.mockReturnValue(makeStoreState())
    mockFetch.mockResolvedValue(makeOkResponse({ data: "ok" }))

    await apiFetch("/shares/")

    expect(mockFetch).toHaveBeenCalledWith(
      "/api/shares/",
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: "Bearer valid-access-token",
        }),
      }),
    )
  })

  it("deve não adicionar Authorization se skipAuth=true", async () => {
    mockGetState.mockReturnValue(makeStoreState())
    mockFetch.mockResolvedValue(makeOkResponse({ data: "ok" }))

    await apiFetch("/auth/internal/login", { skipAuth: true })

    const callHeaders = mockFetch.mock.calls[0][1].headers
    expect(callHeaders).not.toHaveProperty("Authorization")
  })

  it("deve retornar o JSON da resposta", async () => {
    mockGetState.mockReturnValue(makeStoreState())
    mockFetch.mockResolvedValue(makeOkResponse({ id: 42, name: "Share Teste" }))

    const result = await apiFetch<{ id: number; name: string }>("/shares/1")

    expect(result.id).toBe(42)
    expect(result.name).toBe("Share Teste")
  })

  it("deve retornar undefined para respostas 204 No Content", async () => {
    mockGetState.mockReturnValue(makeStoreState())
    mockFetch.mockResolvedValue({ ok: true, status: 204, json: jest.fn() })

    const result = await apiFetch("/shares/1/cancel")

    expect(result).toBeUndefined()
  })

  it("deve adicionar Content-Type JSON para body não-FormData", async () => {
    mockGetState.mockReturnValue(makeStoreState())
    mockFetch.mockResolvedValue(makeOkResponse({}))

    await apiFetch("/shares/", { method: "POST", body: { name: "teste" } })

    expect(mockFetch).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        headers: expect.objectContaining({
          "Content-Type": "application/json",
        }),
      }),
    )
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// Erros HTTP
// ─────────────────────────────────────────────────────────────────────────────

describe("apiFetch — erros HTTP", () => {
  it("deve lançar ApiRequestError para resposta 400", async () => {
    mockGetState.mockReturnValue(makeStoreState())
    mockFetch.mockResolvedValue(
      makeErrorResponse({ detail: "Dados inválidos" }, 400),
    )

    await expect(apiFetch("/shares/")).rejects.toMatchObject({
      status: 400,
      detail: "Dados inválidos",
    })
  })

  it("deve lançar ApiRequestError para resposta 500", async () => {
    mockGetState.mockReturnValue(makeStoreState())
    mockFetch.mockResolvedValue(makeErrorResponse({ detail: "Erro interno" }, 500))

    await expect(apiFetch("/shares/")).rejects.toMatchObject({ status: 500 })
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// Interceptor automático de refresh (401)
// ─────────────────────────────────────────────────────────────────────────────

describe("apiFetch — interceptor 401 + refresh", () => {
  it("deve tentar refresh e repetir a requisição original ao receber 401", async () => {
    const storeState = makeStoreState()
    mockGetState.mockReturnValue(storeState)

    // 1ª chamada → 401; refresh → ok; 2ª chamada → 200
    mockFetch
      .mockResolvedValueOnce(makeErrorResponse({ detail: "Não autorizado" }, 401))
      .mockResolvedValueOnce(
        makeOkResponse({ access_token: "new-access", refresh_token: "new-refresh" }),
      )
      .mockResolvedValueOnce(makeOkResponse({ id: 1 }))

    const result = await apiFetch<{ id: number }>("/shares/1")

    expect(mockFetch).toHaveBeenCalledTimes(3)
    // refresh chamado com body correto
    expect(mockFetch).toHaveBeenNthCalledWith(
      2,
      "/api/auth/refresh",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ refresh_token: "valid-refresh-token" }),
      }),
    )
    expect(result.id).toBe(1)
    expect(storeState.setTokens).toHaveBeenCalledWith("new-access", "new-refresh")
  })

  it("deve renovar a sessão pelo endpoint CAv4 usando o header correto", async () => {
    const storeState = makeStoreState()
    mockGetState.mockReturnValue(storeState)
    mockGetClientEnv.mockReturnValue("cav4")
    mockFetch
      .mockResolvedValueOnce(makeErrorResponse({ detail: "Token expirado" }, 401))
      .mockResolvedValueOnce(
        makeOkResponse({
          access_token: "new-cav4-access",
          refresh_token: "new-cav4-refresh",
        }),
      )
      .mockResolvedValueOnce(makeOkResponse({ ok: true }))

    await apiFetch("/monitor/dashboard")

    expect(mockFetch).toHaveBeenNthCalledWith(
      2,
      "/api/auth/cav4/refresh",
      expect.objectContaining({
        method: "POST",
        headers: { "X-Refresh-Token": "valid-refresh-token" },
      }),
    )
    expect(storeState.setTokens).toHaveBeenCalledWith(
      "new-cav4-access",
      "new-cav4-refresh",
    )
    expect(mockFetch).toHaveBeenNthCalledWith(
      3,
      "/api/monitor/dashboard",
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: "Bearer new-cav4-access",
        }),
      }),
    )
  })

  it("deve compartilhar uma renovação entre requisições 401 simultâneas", async () => {
    const storeState = makeStoreState()
    mockGetState.mockReturnValue(storeState)
    mockGetClientEnv.mockReturnValue("cav4")
    let dashboardRequests = 0
    let refreshRequests = 0
    mockFetch.mockImplementation(async (requestUrl: string) => {
      if (requestUrl === "/api/auth/cav4/refresh") {
        refreshRequests += 1
        return makeOkResponse({
          access_token: "new-cav4-access",
          refresh_token: "new-cav4-refresh",
        })
      }

      dashboardRequests += 1
      return dashboardRequests <= 2
        ? makeErrorResponse({ detail: "Token expirado" }, 401)
        : makeOkResponse({ ok: true })
    })

    await Promise.all([
      apiFetch("/monitor/dashboard"),
      apiFetch("/monitor/dashboard"),
    ])

    expect(refreshRequests).toBe(1)
    expect(dashboardRequests).toBe(4)
  })

  it("deve chamar clearAuth se o refresh retornar erro", async () => {
    const storeState = makeStoreState()
    mockGetState.mockReturnValue(storeState)

    // 1ª chamada → 401 (acesso negado)
    // 2ª chamada → refresh também falha com 401
    mockFetch
      .mockResolvedValueOnce(makeErrorResponse({ detail: "Não autorizado" }, 401))
      .mockResolvedValueOnce(makeErrorResponse({ detail: "Token expirado" }, 401))

    await expect(apiFetch("/shares/")).rejects.toThrow(ApiRequestError)
    expect(storeState.clearAuth).toHaveBeenCalled()
    // Apenas 2 chamadas: original + refresh (sem retry pois refresh falhou)
    expect(mockFetch).toHaveBeenCalledTimes(2)
  })

  it("deve não tentar refresh se skipAuth=true", async () => {
    const storeState = makeStoreState()
    mockGetState.mockReturnValue(storeState)
    mockFetch.mockResolvedValue(makeErrorResponse({}, 401))

    await expect(
      apiFetch("/auth/internal/login", { skipAuth: true }),
    ).rejects.toThrow(ApiRequestError)

    // Apenas 1 chamada — sem retry de refresh
    expect(mockFetch).toHaveBeenCalledTimes(1)
  })

  it("deve não tentar refresh se não houver refreshToken", async () => {
    mockGetState.mockReturnValue(makeStoreState({ refreshToken: null }))
    mockFetch.mockResolvedValue(makeErrorResponse({}, 401))

    await expect(apiFetch("/shares/")).rejects.toThrow(ApiRequestError)
    expect(mockFetch).toHaveBeenCalledTimes(1)
  })
})
