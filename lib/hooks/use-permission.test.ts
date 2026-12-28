/**
 * Testes dos hooks de controle de acesso baseado em permissões.
 *
 * Cobre usePermission, useHasAnyPermission, useHasAllPermissions, useHasRole.
 * Usa renderHook do @testing-library/react para testar hooks Zustand.
 *
 * Execução:
 *   npm test -- lib/hooks/use-permission.test.ts
 */

import { renderHook } from "@testing-library/react"
import { act } from "react"
import { useAuthStore } from "@/lib/stores/auth-store"
import {
  usePermission,
  useHasAnyPermission,
  useHasAllPermissions,
  useHasRole,
} from "./use-permission"

// ── Helper: popula o store com um usuário de teste ────────────────────────────
function setUser(
  permissions: string[],
  userType: "internal" | "external" | "supervisor" | "auditor" = "internal",
) {
  useAuthStore.setState({
    user: {
      id: "1",
      email: "teste@petrobras.com.br",
      name: "Teste",
      userType,
      permissions,
    },
    accessToken: "token",
    refreshToken: "refresh",
    isAuthenticated: true,
  })
}

// Limpa estado antes de cada teste
beforeEach(() => {
  useAuthStore.setState({
    user: null,
    accessToken: null,
    refreshToken: null,
    isAuthenticated: false,
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// usePermission
// ─────────────────────────────────────────────────────────────────────────────

describe("usePermission", () => {
  it("deve retornar false se usuário não estiver autenticado", () => {
    const { result } = renderHook(() => usePermission("shares:create"))
    expect(result.current).toBe(false)
  })

  it("deve retornar true se o usuário possui a permissão", () => {
    act(() => setUser(["shares:create", "shares:read"]))
    const { result } = renderHook(() => usePermission("shares:create"))
    expect(result.current).toBe(true)
  })

  it("deve retornar false se o usuário não possui a permissão", () => {
    act(() => setUser(["shares:read"]))
    const { result } = renderHook(() => usePermission("shares:approve"))
    expect(result.current).toBe(false)
  })

  it("deve retornar true para qualquer permissão se possui '*'", () => {
    act(() => setUser(["*"]))
    const { result } = renderHook(() => usePermission("shares:approve"))
    expect(result.current).toBe(true)
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// useHasAnyPermission
// ─────────────────────────────────────────────────────────────────────────────

describe("useHasAnyPermission", () => {
  it("deve retornar true se possui pelo menos uma das permissões", () => {
    act(() => setUser(["file:upload"]))
    const { result } = renderHook(() =>
      useHasAnyPermission(["shares:create", "file:upload"]),
    )
    expect(result.current).toBe(true)
  })

  it("deve retornar false se não possui nenhuma das permissões", () => {
    act(() => setUser(["shares:read"]))
    const { result } = renderHook(() =>
      useHasAnyPermission(["shares:approve", "shares:reject"]),
    )
    expect(result.current).toBe(false)
  })

  it("deve retornar true com '*' independente da lista", () => {
    act(() => setUser(["*"]))
    const { result } = renderHook(() =>
      useHasAnyPermission(["shares:approve", "audit:read"]),
    )
    expect(result.current).toBe(true)
  })

  it("deve retornar false para lista vazia sem permissões", () => {
    act(() => setUser([]))
    const { result } = renderHook(() =>
      useHasAnyPermission(["shares:create"]),
    )
    expect(result.current).toBe(false)
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// useHasAllPermissions
// ─────────────────────────────────────────────────────────────────────────────

describe("useHasAllPermissions", () => {
  it("deve retornar true se possui todas as permissões", () => {
    act(() => setUser(["shares:create", "shares:read", "file:upload"]))
    const { result } = renderHook(() =>
      useHasAllPermissions(["shares:create", "shares:read"]),
    )
    expect(result.current).toBe(true)
  })

  it("deve retornar false se falta ao menos uma permissão", () => {
    act(() => setUser(["shares:create"]))
    const { result } = renderHook(() =>
      useHasAllPermissions(["shares:create", "shares:approve"]),
    )
    expect(result.current).toBe(false)
  })

  it("deve retornar true com '*' para qualquer conjunto", () => {
    act(() => setUser(["*"]))
    const { result } = renderHook(() =>
      useHasAllPermissions(["shares:create", "shares:approve", "audit:read"]),
    )
    expect(result.current).toBe(true)
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// useHasRole
// ─────────────────────────────────────────────────────────────────────────────

describe("useHasRole", () => {
  it("deve retornar true para o papel correto", () => {
    act(() => setUser([], "supervisor"))
    const { result } = renderHook(() => useHasRole("supervisor"))
    expect(result.current).toBe(true)
  })

  it("deve retornar false para papel diferente", () => {
    act(() => setUser([], "internal"))
    const { result } = renderHook(() => useHasRole("supervisor"))
    expect(result.current).toBe(false)
  })

  it("deve retornar false se não estiver autenticado", () => {
    const { result } = renderHook(() => useHasRole("internal"))
    expect(result.current).toBe(false)
  })

  it("auditor deve retornar true apenas para role auditor", () => {
    act(() => setUser(["*"], "auditor"))
    const { result: isAuditor } = renderHook(() => useHasRole("auditor"))
    const { result: isSupervisor } = renderHook(() => useHasRole("supervisor"))
    expect(isAuditor.current).toBe(true)
    expect(isSupervisor.current).toBe(false)
  })
})
