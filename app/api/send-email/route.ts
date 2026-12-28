import { after, NextResponse } from "next/server"
import { microsoftGraphMailService } from "@/lib/services/microsoft-graph-mail"
import { logEmailToBackend } from "@/lib/services/email-log"

type GraphEmailMessage = Parameters<typeof microsoftGraphMailService.sendEmail>[0]

export async function POST(request: Request) {
  try {
    const body = await request.json()
    const { type, uploadData, accessToken } = body

    if (!accessToken) {
      return NextResponse.json({ error: "Token de acesso não fornecido" }, { status: 401 })
    }

    let emailMessage: GraphEmailMessage

    switch (type) {
      case "sender":
        emailMessage = microsoftGraphMailService.createUploadConfirmationEmail({
          senderName: uploadData.sender.name,
          fileName: uploadData.name,
          recipient: uploadData.recipient,
          fileCount: uploadData.files.length,
          expirationHours: uploadData.expirationHours,
          uploadDate: uploadData.uploadDate,
        })
        break

      case "supervisor":
        emailMessage = microsoftGraphMailService.createSupervisorNotificationEmail({
          supervisorName: uploadData.supervisorName || "Supervisor",
          supervisorEmail: uploadData.supervisorEmail,
          senderName: uploadData.sender.name,
          fileName: uploadData.name,
          recipient: uploadData.recipient,
          description: uploadData.description,
          fileCount: uploadData.files.length,
          uploadDate: uploadData.uploadDate,
          uploadId: uploadData.uploadId,
        })
        break

      case "cancellation":
        emailMessage = {
          subject: `Compartilhamento Cancelado - ${uploadData.name}`,
          body: {
            contentType: "HTML",
            content: `
              <p>O compartilhamento <strong>${uploadData.name}</strong> foi cancelado por <strong>${uploadData.sender.name}</strong>.</p>
              <p><strong>Motivo:</strong> ${uploadData.cancellationReason || "Não informado"}</p>
              <p><strong>Data do cancelamento:</strong> ${uploadData.cancellationDate}</p>
            `,
          },
          toRecipients: [
            {
              emailAddress: {
                address: uploadData.supervisorEmail,
              },
            },
          ],
          importance: "Normal",
        }
        break

      default:
        return NextResponse.json({ error: "Tipo de email inválido" }, { status: 400 })
    }

    const result = await microsoftGraphMailService.sendEmail(emailMessage, accessToken)

    const emailTypeMap: Record<string, string> = {
      sender: "file_share",
      supervisor: "approval_request",
      cancellation: "system",
    }
    const recipientEmail = type === "sender" ? uploadData.recipient : uploadData.supervisorEmail

    // Registra no backend (email_log + audit) apos a resposta, inclusive falhas de envio.
    after(() => logEmailToBackend({
      messageId: result.messageId,
      emailType: emailTypeMap[type] || "system",
      toEmail: recipientEmail,
      subject: `[Graph/${type}] ${uploadData.name}`,
      bodyPreview: result.success
        ? `Email tipo ${type} enviado via Microsoft Graph`
        : `Falha ao enviar email tipo ${type} via Microsoft Graph`,
      bodyHtml: emailMessage.body.content,
      status: result.success ? "sent" : "failed",
      errorMessage: result.error,
      shareId: uploadData.uploadId,
    }, request.headers))

    if (!result.success) {
      return NextResponse.json({ error: result.error }, { status: 500 })
    }

    return NextResponse.json({ success: true, messageId: result.messageId })
  } catch (error) {
    // console.error("[API] Erro crítico ao processar envio de email:", error)
    return NextResponse.json({ error: error instanceof Error ? error.message : "Erro desconhecido" }, { status: 500 })
  }
}
