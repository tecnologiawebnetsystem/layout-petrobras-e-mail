"use client"

import { StatCard } from "@/components/shared/stat-card"
import { CheckCircle, Clock, FileText, XCircle } from "lucide-react"

type StatusFilter = "all" | "pending" | "approved" | "rejected"

interface ApprovalMetricsCardsProps {
  total: number
  pending: number
  approved: number
  rejected: number
  /** Filtro atualmente selecionado (destaca o card correspondente). */
  activeFilter: string
  /** Chamado ao clicar em um card, com o filtro correspondente. */
  onSelect: (filter: StatusFilter) => void
}

/**
 * Grade de 4 cards de metricas do painel do gestor (Total, Pendentes,
 * Aprovados, Rejeitados). Cada card e clicavel e aplica o filtro de status.
 */
export function ApprovalMetricsCards({
  total,
  pending,
  approved,
  rejected,
  activeFilter,
  onSelect,
}: ApprovalMetricsCardsProps) {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
      <StatCard
        title="Total para Analise"
        value={total}
        icon={<FileText className="h-6 w-6 text-white" />}
        gradient="bg-gradient-to-br from-primary to-secondary"
        active={activeFilter === "all"}
        activeRingClass="ring-2 ring-primary"
        onClick={() => onSelect("all")}
      />
      <StatCard
        title="Pendentes"
        value={pending}
        icon={<Clock className="h-6 w-6 text-white" />}
        gradient="bg-gradient-to-br from-yellow-500 to-orange-500"
        active={activeFilter === "pending"}
        activeRingClass="ring-2 ring-yellow-500"
        onClick={() => onSelect("pending")}
      />
      <StatCard
        title="Aprovados"
        value={approved}
        icon={<CheckCircle className="h-6 w-6 text-white" />}
        gradient="bg-gradient-to-br from-green-500 to-emerald-500"
        active={activeFilter === "approved"}
        activeRingClass="ring-2 ring-green-500"
        onClick={() => onSelect("approved")}
      />
      <StatCard
        title="Rejeitados"
        value={rejected}
        icon={<XCircle className="h-6 w-6 text-white" />}
        gradient="bg-gradient-to-br from-red-500 to-rose-500"
        active={activeFilter === "rejected"}
        activeRingClass="ring-2 ring-red-500"
        onClick={() => onSelect("rejected")}
      />
    </div>
  )
}
