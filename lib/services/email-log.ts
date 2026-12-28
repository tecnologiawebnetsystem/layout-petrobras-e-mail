const BACKEND_URL = process.env.BACKEND_URL || "http://127.0.0.1:8080"
const RETRY_DELAYS_MS = [500, 1500]

export interface EmailLogEntry {
  messageId?: string
  emailType: string
  toEmail: string
  subject: string
  bodyPreview?: string
  bodyHtml?: string
  status: "sent" | "failed"
  errorMessage?: string
  userId?: number
  shareId?: number
}

const isRetryableStatus = (status: number) => status === 408 || status === 429 || status >= 500

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Registra no backend (email_log + audit) um e-mail enviado via Graph.
 * Usa o mesmo message_id em todas as tentativas; o backend ignora duplicatas.
 */
export async function logEmailToBackend(entry: EmailLogEntry, requestHeaders: Headers): Promise<void> {
  const headers: Record<string, string> = { "Content-Type": "application/json" }
  // Encaminha a sessao da app, nao o access token MSAL usado para o Graph.
  for (const [source, target] of [
    ["authorization", "Authorization"],
    ["cookie", "Cookie"],
    ["x-forwarded-for", "X-Forwarded-For"],
    ["user-agent", "User-Agent"],
  ] as const) {
    const value = requestHeaders.get(source)
    if (value) headers[target] = value
  }

  const body = JSON.stringify({
    message_id: entry.messageId || `graph_${crypto.randomUUID()}`,
    email_type: entry.emailType,
    to_email: entry.toEmail,
    subject: entry.subject,
    body_preview: entry.bodyPreview,
    body_html: entry.bodyHtml,
    status: entry.status,
    error_message: entry.errorMessage,
    user_id: entry.userId,
    share_id: entry.shareId,
  })

  let lastError: string | number = "Erro desconhecido"
  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
    if (attempt > 0) await wait(RETRY_DELAYS_MS[attempt - 1])
    try {
      const response = await fetch(`${BACKEND_URL}/api/v1/emails/log-external`, {
        method: "POST",
        headers,
        body,
      })
      if (response.ok) return
      lastError = response.status
      if (!isRetryableStatus(response.status)) break
    } catch (err) {
      lastError = err instanceof Error ? err.message : "Erro desconhecido"
    }
  }
  console.error("[API] Falha ao registrar email no backend:", lastError)
}
