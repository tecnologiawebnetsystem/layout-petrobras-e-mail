"use client"

import { useEffect, useState, type ReactNode } from "react"
import { AlertCircle, Loader2 } from "lucide-react"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Badge } from "@/components/ui/badge"
import { apiFetch } from "@/lib/services/api-fetch"

interface UserSummary {
  id: number
  name: string | null
  email: string
}

interface EmailShareSummary {
  id: number
  name: string | null
  status: string
  external_email: string
  created_at: string | null
  approved_at: string | null
  rejected_at: string | null
  expires_at: string | null
  rejection_reason: string | null
  created_by: UserSummary | null
  approver: UserSummary | null
  files_requested: number
  files_approved: number | null
  files_rejected: number
  files_downloaded: number
}

type EmailMetadataValue = string | number | boolean | null

export interface EmailDetail {
  id: number
  message_id: string
  email_type: string
  status: string
  from_email: string
  to_email: string
  subject: string
  error_message: string | null
  error_code: string | null
  created_at: string | null
  sent_at: string | null
  delivered_at: string | null
  opened_at: string | null
  bounced_at: string | null
  metadata: Record<string, EmailMetadataValue>
  user: UserSummary | null
  share: EmailShareSummary | null
}

interface EmailDetailDialogProps {
  emailId: number | null
  onClose: () => void
  renderStatusBadge: (status: string) => ReactNode
  getTypeLabel: (type: string) => string
}

const SHARE_STATUS_LABELS: Record<string, string> = {
  pendente: "Pendente",
  ativo: "Ativo",
  aprovado: "Aprovado",
  rejeitado: "Rejeitado",
  concluido: "Concluído",
  expirado: "Expirado",
  cancelado: "Cancelado",
}

function formatDate(value: string | null | undefined): string {
  if (!value) return "-"
  return new Date(value).toLocaleString("pt-BR")
}

function formatUser(user: UserSummary | null): string {
  if (!user) return "-"
  return user.name ? `${user.name} (${user.email})` : user.email
}

function metadataNumber(metadata: Record<string, EmailMetadataValue>, key: string): number | null {
  const value = metadata[key]
  return typeof value === "number" ? value : null
}

/** Contagem de arquivos em destaque conforme o tipo de e-mail. */
function getHighlightedCount(detail: EmailDetail): { label: string; value: number | null } | null {
  const { metadata, share } = detail
  switch (detail.email_type) {
    case "approval_request":
      return {
        label: "Arquivos solicitados para aprovação",
        value: metadataNumber(metadata, "files_requested") ?? share?.files_requested ?? null,
      }
    case "approval_granted":
    case "file_share":
      return {
        label: "Arquivos aprovados",
        value: metadataNumber(metadata, "files_approved") ?? share?.files_approved ?? null,
      }
    case "approval_rejected":
      return { label: "Arquivos rejeitados", value: share?.files_rejected ?? null }
    default:
      return null
  }
}

function InfoRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-0.5">
      <p className="text-xs text-muted-foreground">{label}</p>
      <div className="text-sm break-words">{children}</div>
    </div>
  )
}

function CountCard({ label, value }: { label: string; value: number | null }) {
  return (
    <div className="rounded-md border p-3 text-center">
      <p className="text-2xl font-semibold">{value ?? "-"}</p>
      <p className="text-xs text-muted-foreground">{label}</p>
    </div>
  )
}

export function EmailDetailDialog({
  emailId,
  onClose,
  renderStatusBadge,
  getTypeLabel,
}: EmailDetailDialogProps) {
  const [detail, setDetail] = useState<EmailDetail | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (emailId === null) return
    let cancelled = false
    setLoading(true)
    setError(null)
    setDetail(null)
    apiFetch<EmailDetail>(`/monitor/emails/${emailId}`)
      .then((data) => {
        if (!cancelled) setDetail(data)
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Erro ao carregar e-mail")
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [emailId])

  const highlighted = detail ? getHighlightedCount(detail) : null
  const share = detail?.share ?? null

  return (
    <Dialog open={emailId !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-4xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{detail?.subject ?? "E-mail"}</DialogTitle>
          <DialogDescription>
            {detail ? `${getTypeLabel(detail.email_type)} · #${detail.id}` : "Carregando detalhes do e-mail"}
          </DialogDescription>
        </DialogHeader>

        {loading && (
          <div className="flex justify-center py-10">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        )}

        {error && (
          <div className="flex items-center gap-2 rounded-md border border-destructive/50 p-3 text-sm text-destructive">
            <AlertCircle className="h-4 w-4" />
            {error}
          </div>
        )}

        {detail && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <InfoRow label="Status">{renderStatusBadge(detail.status)}</InfoRow>
              <InfoRow label="De">{detail.from_email}</InfoRow>
              <InfoRow label="Para">{detail.to_email}</InfoRow>
              <InfoRow label="Registrado em">{formatDate(detail.created_at)}</InfoRow>
              <InfoRow label="Enviado em">{formatDate(detail.sent_at)}</InfoRow>
              <InfoRow label="Usuário vinculado">{formatUser(detail.user)}</InfoRow>
              {detail.delivered_at && (
                <InfoRow label="Entregue em">{formatDate(detail.delivered_at)}</InfoRow>
              )}
              {detail.opened_at && (
                <InfoRow label="Aberto em">{formatDate(detail.opened_at)}</InfoRow>
              )}
              {detail.bounced_at && (
                <InfoRow label="Devolvido em">{formatDate(detail.bounced_at)}</InfoRow>
              )}
            </div>

            {detail.error_message && (
              <div className="rounded-md border border-destructive/50 bg-destructive/5 p-3">
                <p className="text-xs font-medium text-destructive">
                  Erro{detail.error_code ? ` [${detail.error_code}]` : ""}
                </p>
                <p className="mt-1 text-sm font-mono break-words">{detail.error_message}</p>
              </div>
            )}

            {highlighted && (
              <div className="flex items-center justify-between rounded-md bg-muted p-3">
                <span className="text-sm font-medium">{highlighted.label}</span>
                <span className="text-2xl font-semibold">{highlighted.value ?? "-"}</span>
              </div>
            )}

            {share && (
              <div className="space-y-3 rounded-md border p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-semibold">
                    {share.name || `Compartilhamento #${share.id}`}
                  </p>
                  <Badge variant={share.status === "rejeitado" ? "destructive" : "outline"}>
                    {SHARE_STATUS_LABELS[share.status] ?? share.status}
                  </Badge>
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <CountCard label="Solicitados" value={share.files_requested} />
                  <CountCard label="Aprovados" value={share.files_approved} />
                  <CountCard label="Rejeitados/removidos" value={share.files_rejected} />
                  <CountCard label="Baixados" value={share.files_downloaded} />
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <InfoRow label="Destinatário externo">{share.external_email}</InfoRow>
                  <InfoRow label="Solicitante">{formatUser(share.created_by)}</InfoRow>
                  <InfoRow label="Aprovador">{formatUser(share.approver)}</InfoRow>
                  <InfoRow label="Criado em">{formatDate(share.created_at)}</InfoRow>
                  <InfoRow label={share.rejected_at ? "Rejeitado em" : "Aprovado em"}>
                    {formatDate(share.rejected_at ?? share.approved_at)}
                  </InfoRow>
                  <InfoRow label="Expira em">{formatDate(share.expires_at)}</InfoRow>
                </div>
                {share.rejection_reason && (
                  <InfoRow label="Motivo da rejeição">{share.rejection_reason}</InfoRow>
                )}
                <p className="text-xs text-muted-foreground">
                  Contagens refletem o estado atual do compartilhamento.
                </p>
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
