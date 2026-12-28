/** @jest-environment node */

jest.mock("next/server", () => ({
  ...jest.requireActual("next/server"),
  after: jest.fn(),
}))

jest.mock("@/lib/services/microsoft-graph-mail", () => ({
  microsoftGraphMailService: {
    sendEmail: jest.fn(),
    createUploadConfirmationEmail: jest.fn(),
    createExternalUserOTPEmail: jest.fn(),
  },
}))

import { after } from "next/server"
import { microsoftGraphMailService } from "@/lib/services/microsoft-graph-mail"
import { POST as sendEmail } from "./send-email/route"
import { POST as sendOtpEmail } from "./send-otp-email/route"

const mockAfter = jest.mocked(after)
const mockMail = jest.mocked(microsoftGraphMailService)

function request(path: string, body: object, includeCookie = false): Request {
  return new Request(`http://localhost${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: "Bearer app-token",
      ...(includeCookie ? { cookie: "app_session=test" } : {}),
    },
    body: JSON.stringify(body),
  })
}

describe("registro de e-mails enviados via Graph", () => {
  const tasks: Array<() => unknown> = []
  let fetchMock: jest.SpyInstance
  let errorMock: jest.SpyInstance

  beforeEach(() => {
    tasks.length = 0
    jest.clearAllMocks()
    mockAfter.mockImplementation((task) => {
      if (typeof task !== "function") throw new Error("Tarefa esperada")
      tasks.push(task)
    })
    mockMail.sendEmail.mockResolvedValue({ success: true, messageId: "graph-test" })
    fetchMock = jest.spyOn(global, "fetch")
    errorMock = jest.spyOn(console, "error").mockImplementation(() => {})
  })

  afterEach(() => {
    jest.useRealTimers()
    fetchMock.mockRestore()
    errorMock.mockRestore()
  })

  async function runLogTask() {
    jest.useFakeTimers()
    const done = tasks[0]()
    await jest.runAllTimersAsync()
    await done
  }

  const sentBody = (call: number) => JSON.parse((fetchMock.mock.calls[call][1] as RequestInit).body as string)

  it("agenda o registro e repete ap?s falha de rede sem alterar o envio realizado", async () => {
    mockMail.createUploadConfirmationEmail.mockReturnValue({
      subject: "Confirmação",
      body: { contentType: "HTML", content: "<p>Enviado</p>" },
      toRecipients: [{ emailAddress: { address: "destinatario@example.com" } }],
    })
    fetchMock.mockRejectedValue(new Error("backend indisponível"))

    const response = await sendEmail(request("/api/send-email", {
      type: "sender",
      accessToken: "token",
      uploadData: {
        sender: { name: "Remetente" },
        name: "Arquivo",
        recipient: "destinatario@example.com",
        files: [],
        expirationHours: 24,
        uploadDate: "2026-01-01",
      },
    }))

    expect(response.status).toBe(200)
    expect(tasks).toHaveLength(1)
    expect(fetchMock).not.toHaveBeenCalled()
    await runLogTask()
    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(sentBody(2).message_id).toBe(sentBody(0).message_id)
    const init = fetchMock.mock.calls[0][1] as RequestInit
    expect(init.body).toContain("<p>Enviado</p>")
    expect(init.headers).toEqual(expect.objectContaining({ Authorization: "Bearer app-token" }))
    expect(errorMock).toHaveBeenCalledWith(
      expect.any(String),
      "backend indisponível",
    )
  })

  it("registra falhas HTTP e mantém o código OTP mascarado", async () => {
    mockMail.createExternalUserOTPEmail.mockImplementation(({ otpCode }) => ({
      subject: "Código",
      body: { contentType: "HTML", content: `<p>${otpCode}</p>` },
      toRecipients: [{ emailAddress: { address: "destinatario@example.com" } }],
    }))
    fetchMock.mockResolvedValue(new Response(null, { status: 503 }))

    const response = await sendOtpEmail(request("/api/send-otp-email", {
      email: "destinatario@example.com",
      code: "123456",
      accessToken: "token",
      shareInfo: { senderName: "Remetente", fileName: "Arquivo" },
    }, true))

    expect(response.status).toBe(200)
    expect(tasks).toHaveLength(1)
    await runLogTask()
    expect(fetchMock).toHaveBeenCalledTimes(3)
    const init = fetchMock.mock.calls[0][1] as RequestInit
    expect(init.body).toContain("******")
    expect(init.body).not.toContain("123456")
    expect(init.headers).toEqual(expect.objectContaining({
      Authorization: "Bearer app-token",
      Cookie: "app_session=test",
    }))
    expect(errorMock).toHaveBeenCalledWith(expect.any(String), 503)
  })

  it("registra a falha do Graph sem repetir erros de autoriza??o do backend", async () => {
    mockMail.sendEmail.mockResolvedValue({ success: false, error: "403 Forbidden" })
    mockMail.createExternalUserOTPEmail.mockImplementation(({ otpCode }) => ({
      subject: "C?digo",
      body: { contentType: "HTML", content: `<p>${otpCode}</p>` },
      toRecipients: [{ emailAddress: { address: "destinatario@example.com" } }],
    }))
    fetchMock.mockResolvedValue(new Response(null, { status: 401 }))

    const response = await sendOtpEmail(request("/api/send-otp-email", {
      email: "destinatario@example.com",
      code: "123456",
      accessToken: "token",
      shareInfo: { senderName: "Remetente", fileName: "Arquivo" },
    }))

    expect(response.status).toBe(500)
    expect(tasks).toHaveLength(1)
    await runLogTask()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(sentBody(0)).toEqual(expect.objectContaining({
      status: "failed",
      error_message: "403 Forbidden",
      message_id: expect.stringMatching(/^graph_/),
    }))
    expect(sentBody(0).body_html).not.toContain("123456")
    expect(errorMock).toHaveBeenCalledWith(expect.any(String), 401)
  })
})
