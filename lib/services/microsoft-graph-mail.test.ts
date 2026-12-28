/** @jest-environment node */

import { microsoftGraphMailService } from "./microsoft-graph-mail"

describe("microsoftGraphMailService", () => {
  it("gera identificadores distintos para envios aceitos pelo Graph", async () => {
    const fetchMock = jest
      .spyOn(global, "fetch")
      .mockResolvedValue(new Response(null, { status: 202 }))
    const message = {
      subject: "Teste",
      body: { contentType: "HTML", content: "<p>Mensagem</p>" },
      toRecipients: [{ emailAddress: { address: "destinatario@example.com" } }],
    }

    try {
      const first = await microsoftGraphMailService.sendEmail(message, "token")
      const second = await microsoftGraphMailService.sendEmail(message, "token")

      expect(first.success).toBe(true)
      expect(second.success).toBe(true)
      expect(first.messageId).toBeDefined()
      expect(second.messageId).toBeDefined()
      expect(first.messageId).not.toBe(second.messageId)
    } finally {
      fetchMock.mockRestore()
    }
  })
})
