/**
 * Testes do auth-store (Zustand).
 *
 * O auth-store é o núcleo de estado de autenticação da aplicação.
 * Cobre: setAuth, clearAuth, logout por modo, refreshSession por modo,
 * validateSession e o bug corrigido de contrato de refresh (header vs body).
 *
 * Execução:
 *   npm test -- lib/stores/auth-store.test.ts
 */

import { act } from "react"

// ── Mock do getClientEnv para controlar o modo auth ───────────────────────────
jest.mock("@/lib/env", () => ({
  getClientEnv: jest.fn(() => "cav4"),
}))

// ── Mock do apiFetch ──────────────────────────────────────────────────────────
jest.mock("@/lib/services/api-fetch", () => ({
  apiFetch: jest.fn(),
}))

// fetch global mockado
global.fetch = jest.fn()

// ── Importações após mocks ────────────────────────────────────────────────────
import { useAuthStore } from "./auth-store"
import { getClientEnv } from "@/lib/env"
import { apiFetch } from "@/lib/services/api-fetch"

const mockGetClientEnv = getClientEnv as jest.Mock
const mockApiFetch = apiFetch as jest.Mock
const mockFetch = fetch as jest.Mock

// ── Helper: usuário de teste ───────────────────────────────────────────────────
const mockUser = {
  id: "1",
  email: "teste@petrobras.com.br",
  name: "Usuário Teste",
  userType: "internal" as const,
  permissions: ["shares:create", "shares:read", "file:upload"],
  allowedModules: ["upload", "compartilhamentos"],
}

// Limpa o store antes de cada teste
beforeEach(() => {
  useAuthStore.setState({
    user: null,
    accessToken: null,
    refreshToken: null,
    isAuthenticated: false,
    isLoading: false,
    _hasHydrated: false,
  })
  jest.clearAllMocks()
})

// ─────────────────────────────────────────────────────────────────────────────
// setAuth / clearAuth
// ─────────────────────────────────────────────────────────────────────────────

describe("setAuth", () => {
  it("deve salvar usuário, tokens e marcar autenticado", () => {
    act(() => {
      useAuthStore.getState().setAuth(mockUser, "access-abc", "refresh-xyz")
    })

    const state = useAuthStore.getState()
    expect(state.isAuthenticated).toBe(true)
    expect(state.user?.email).toBe("teste@petrobras.com.br")
    expect(state.accessToken).toBe("access-abc")
    expect(state.refreshToken).toBe("refresh-xyz")
  })
})

describe("clearAuth", () => {
  it("deve limpar todo o estado de autenticação", () => {
    act(() => {
      useAuthStore.getState().setAuth(mockUser, "access-abc", "refresh-xyz")
      useAuthStore.getState().clearAuth()
    })

    const state = useAuthStore.getState()
    expect(state.isAuthenticated).toBe(false)
    expect(state.user).toBeNull()
    expect(state.accessToken).toBeNull()
    expect(state.refreshToken).toBeNull()
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// validateSession
// ─────────────────────────────────────────────────────────────────────────────

describe("validateSession", () => {
  it("deve retornar false sem accessToken", async () => {
    const result = await useAuthStore.getState().validateSession()
    expect(result).toBe(false)
  })

  it("modo dev: deve retornar true sem chamar backend", async () => {
    mockGetClientEnv.mockReturnValue("dev")
    act(() => {
      useAuthStore.getState().setAuth(mockUser, "access-abc", "refresh-xyz")
    })

    const result = await useAuthStore.getState().validateSession()
    expect(result).toBe(true)
    expect(mockApiFetch).not.toHaveBeenCalled()
  })

  it("modo cav4: deve chamar session-check e retornar true se válido", async () => {
    mockGetClientEnv.mockReturnValue("cav4")
    mockApiFetch.mockResolvedValue({
      valid: true,
      user_id: 1,
      email: "teste@petrobras.com.br",
      role: "internal",
      expires_in: 3600,
    })

    act(() => {
      useAuthStore.getState().setAuth(mockUser, "access-abc", "refresh-xyz")
    })

    const result = await useAuthStore.getState().validateSession()
    expect(result).toBe(true)
    expect(mockApiFetch).toHaveBeenCalledWith("/auth/cav4/session-check")
  })

  it("modo cav4: deve limpar auth e retornar false se sessão inválida", async () => {
    mockGetClientEnv.mockReturnValue("cav4")
    mockApiFetch.mockResolvedValue({ valid: false })

    act(() => {
      useAuthStore.getState().setAuth(mockUser, "access-abc", "refresh-xyz")
    })

    const result = await useAuthStore.getState().validateSession()
    expect(result).toBe(false)
    expect(useAuthStore.getState().isAuthenticated).toBe(false)
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// logout
// ─────────────────────────────────────────────────────────────────────────────

describe("logout", () => {
  // jsdom não permite redefine de window.location — usar delete + assign
  const originalHref = window.location.href
  beforeEach(() => {
    delete (window as unknown as { location: unknown }).location
    ;(window as unknown as { location: { href: string } }).location = { href: "" }
  })
  afterEach(() => {
    delete (window as unknown as { location: unknown }).location
    ;(window as unknown as { location: { href: string } }).location = { href: originalHref }
  })

  it("modo cav4: deve chamar /auth/cav4/logout", async () => {
    mockGetClientEnv.mockReturnValue("cav4")
    mockApiFetch.mockResolvedValue({})
    act(() => {
      useAuthStore.getState().setAuth(mockUser, "access-abc", "refresh-xyz")
    })

    await act(async () => {
      await useAuthStore.getState().logout()
    })

    expect(mockApiFetch).toHaveBeenCalledWith(
      "/auth/cav4/logout",
      { method: "POST" },
    )
    expect(useAuthStore.getState().isAuthenticated).toBe(false)
  })

  it("modo dev: deve chamar /auth/internal/logout", async () => {
    mockGetClientEnv.mockReturnValue("dev")
    mockApiFetch.mockResolvedValue({})
    act(() => {
      useAuthStore.getState().setAuth(mockUser, "access-abc", "refresh-xyz")
    })

    await act(async () => {
      await useAuthStore.getState().logout()
    })

    expect(mockApiFetch).toHaveBeenCalledWith(
      "/auth/internal/logout",
      { method: "POST" },
    )
    expect(useAuthStore.getState().isAuthenticated).toBe(false)
  })

  it("deve limpar estado mesmo se o backend retornar erro", async () => {
    mockGetClientEnv.mockReturnValue("cav4")
    mockApiFetch.mockRejectedValue(new Error("network error"))
    act(() => {
      useAuthStore.getState().setAuth(mockUser, "access-abc", "refresh-xyz")
    })

    await act(async () => {
      await useAuthStore.getState().logout()
    })

    expect(useAuthStore.getState().isAuthenticated).toBe(false)
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// refreshSession
// ─────────────────────────────────────────────────────────────────────────────

describe("refreshSession", () => {
  it("deve retornar false sem refreshToken", async () => {
    const result = await useAuthStore.getState().refreshSession()
    expect(result).toBe(false)
  })

  it("modo cav4: deve enviar X-Refresh-Token via header (contrato correto)", async () => {
    mockGetClientEnv.mockReturnValue("cav4")
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        access_token: "new-access",
        refresh_token: "new-refresh",
        user: { id: 1, name: "Teste", email: "t@p.com", role: "internal" },
      }),
    })
    act(() => {
      useAuthStore.getState().setAuth(mockUser, "access-abc", "old-refresh")
    })

    const result = await useAuthStore.getState().refreshSession()

    expect(result).toBe(true)
    expect(mockFetch).toHaveBeenCalledWith(
      "/api/auth/cav4/refresh",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({ "X-Refresh-Token": "old-refresh" }),
      }),
    )
    expect(useAuthStore.getState().accessToken).toBe("new-access")
  })

  it("modo dev: deve enviar refresh_token via body JSON (bug corrigido)", async () => {
    // REGRESSÃO: antes o modo dev enviava X-Refresh-Token header em vez de body JSON.
    // O backend /auth/refresh espera { refresh_token } no body.
    mockGetClientEnv.mockReturnValue("dev")
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        access_token: "new-access-dev",
        refresh_token: "new-refresh-dev",
      }),
    })
    act(() => {
      useAuthStore.getState().setAuth(mockUser, "access-abc", "old-refresh-dev")
    })

    const result = await useAuthStore.getState().refreshSession()

    expect(result).toBe(true)
    expect(mockFetch).toHaveBeenCalledWith(
      "/api/auth/refresh",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({ "Content-Type": "application/json" }),
        body: JSON.stringify({ refresh_token: "old-refresh-dev" }),
      }),
    )
    expect(useAuthStore.getState().accessToken).toBe("new-access-dev")
  })

  it("deve limpar estado se refresh falhar (401)", async () => {
    mockGetClientEnv.mockReturnValue("cav4")
    mockFetch.mockResolvedValue({ ok: false, status: 401 })
    act(() => {
      useAuthStore.getState().setAuth(mockUser, "access-abc", "expired-refresh")
    })

    const result = await useAuthStore.getState().refreshSession()

    expect(result).toBe(false)
    expect(useAuthStore.getState().isAuthenticated).toBe(false)
    expect(useAuthStore.getState().accessToken).toBeNull()
  })
})

describe("persist migrate", () => {
  it("deve converter userType legado 'admin' para 'auditor'", () => {
    const migrate = useAuthStore.persist.getOptions().migrate!
    const migrated = migrate(
      { user: { ...mockUser, userType: "admin" }, isAuthenticated: true },
      0,
    ) as { user: { userType: string } }
    expect(migrated.user.userType).toBe("auditor")
  })
})
