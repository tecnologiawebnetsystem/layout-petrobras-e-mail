import { after, NextResponse } from "next/server"
import { microsoftGraphMailService } from "@/lib/services/microsoft-graph-mail"
import { logEmailToBackend } from "@/lib/services/email-log"

export async function POST(request: Request) {
  try {
    const body = await request.json()
    const { email, code, shareInfo, accessToken } = body

    const buildOtpEmail = (otpCode: string) =>
      microsoftGraphMailService.createExternalUserOTPEmail({
        recipientEmail: email,
        otpCode,
        senderName: shareInfo.senderName,
        fileName: shareInfo.fileName,
        expirationHours: shareInfo.expirationHours || 72,
      })

    const result = await microsoftGraphMailService.sendEmail(buildOtpEmail(code), accessToken)

    // Registra no backend (email_log + audit) apos a resposta, inclusive falhas de envio.
    after(() => logEmailToBackend({
      messageId: result.messageId,
      emailType: "otp",
      toEmail: email,
      subject: `[Graph/OTP] Codigo de acesso para ${shareInfo.fileName}`,
      bodyPreview: `OTP ${result.success ? "enviado" : "nao enviado"} para ${email} ref. ${shareInfo.senderName}/${shareInfo.fileName}`,
      // O codigo OTP nunca e persistido: o log guarda o HTML com o codigo mascarado.
      bodyHtml: buildOtpEmail("******").body.content,
      status: result.success ? "sent" : "failed",
      errorMessage: result.error,
    }, request.headers))

    if (!result.success) {
      console.error("[API] Erro ao enviar email OTP:", result.error)
      return NextResponse.json({ error: result.error }, { status: 500 })
    }

    return NextResponse.json({ success: true, messageId: result.messageId })
  } catch (error) {
    // console.error("[API] Erro crítico ao enviar email OTP:", error)
    return NextResponse.json({ error: error instanceof Error ? error.message : "Erro desconhecido" }, { status: 500 })
  }
}
