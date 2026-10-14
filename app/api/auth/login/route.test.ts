/** @jest-environment node */
/**
 * Testes de POST /api/auth/login (Route Handler).
 *
 * O handler possui lógica própria (não usa proxyJSON) — valida o payload,
 * chama o backend e formata a resposta. Cobre: payload inválido, credenciais
 * inválidas, sucesso e backend indisponível.
 */

global.fetch = jest.fn()

jest.mock("@/lib/api/route-handler-utils", () => ({
  BACKEND_URL: "http://backend-test",
}))

import { POST } from "./route"
import { NextRequest } from "next/server"

const mockFetch = fetch as jest.Mock

function makeRequest(body: unknown): NextRequest {
  return {
    json: async () => body,
  } as unknown as NextRequest
}

beforeEach(() => jest.clearAllMocks())

describe("POST /api/auth/login", () => {
  it("deve retornar 400 para payload sem email ou senha", async () => {
    const req = makeRequest({ email: "x@p.com" }) // sem password
    const res = await POST(req)
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.success).toBe(false)
    expect(body.error.code).toBe("INVALID_INPUT")
  })

  it("deve retornar 401 para credenciais inválidas (backend retorna 401)", async () => {
    mockFetch.mockResolvedValue({
      ok: false,
      status: 401,
      headers: { get: () => "application/json" },
      json: async () => ({ detail: "Credenciais invalidas" }),
    })
    const req = makeRequest({ email: "x@p.com", password: "errada" })
    const res = await POST(req)
    expect(res.status).toBe(401)
    const body = await res.json()
    expect(body.error.code).toBe("INVALID_CREDENTIALS")
  })

  it("deve retornar os tokens em caso de sucesso", async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      status: 200,
      headers: { get: () => "application/json" },
      json: async () => ({
        access_token: "token-abc",
        refresh_token: "refresh-xyz",
        token_type: "bearer",
      }),
    })
    const req = makeRequest({ email: "admin@p.com", password: "senha123" })
    const res = await POST(req)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.access_token).toBe("token-abc")
  })

  it("deve retornar 503 se o backend estiver indisponível", async () => {
    mockFetch.mockRejectedValue(new Error("ECONNREFUSED"))
    const req = makeRequest({ email: "x@p.com", password: "pass" })
    const res = await POST(req)
    expect(res.status).toBe(503)
    const body = await res.json()
    expect(body.error.code).toBe("BACKEND_UNAVAILABLE")
  })
})