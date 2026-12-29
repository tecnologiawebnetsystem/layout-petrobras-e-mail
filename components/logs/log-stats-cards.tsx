"use client"

import { StatCard } from "@/components/shared/stat-card"
import { Activity, AlertTriangle, CheckCircle, History, XCircle } from "lucide-react"

interface LogStatsCardsProps {
  total: number
  success: number
  error: number
  warning: number
  info: number
  /** Filtro de nivel ativo (destaca o card). */
  activeFilter: string
  /** Chamado ao clicar em um card, com o nivel correspondente. */
  onSelect: (level: string) => void
}

/**
 * Cards de estatisticas dos logs (Total, Sucesso, Erro, Aviso, Info).
 * Cada card e clicavel e aplica o filtro de nivel. Extraido da pagina de logs.
 */
export function LogStatsCards({ total, success, error, warning, info, activeFilter, onSelect }: LogStatsCardsProps) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-6 mb-8">
      <StatCard
        title="Total"
        value={total}
        icon={<History className="h-6 w-6 text-white" />}
        gradient="bg-gradient-to-br from-primary to-secondary"
        active={activeFilter === "all"}
        activeRingClass="ring-2 ring-secondary"
        onClick={() => onSelect("all")}
      />
      <StatCard
        title="Sucesso"
        value={success}
        icon={<CheckCircle className="h-6 w-6 text-white" />}
        gradient="bg-gradient-to-br from-green-500 to-emerald-500"
        active={activeFilter === "success"}
        activeRingClass="ring-2 ring-green-500"
        onClick={() => onSelect("success")}
      />
      <StatCard
        title="Erro"
        value={error}
        icon={<XCircle className="h-6 w-6 text-white" />}
        gradient="bg-gradient-to-br from-red-500 to-rose-500"
        active={activeFilter === "error"}
        activeRingClass="ring-2 ring-red-500"
        onClick={() => onSelect("error")}
      />
      <StatCard
        title="Aviso"
        value={warning}
        icon={<AlertTriangle className="h-6 w-6 text-white" />}
        gradient="bg-gradient-to-br from-yellow-500 to-orange-500"
        active={activeFilter === "warning"}
        activeRingClass="ring-2 ring-yellow-500"
        onClick={() => onSelect("warning")}
      />
      <StatCard
        title="Info"
        value={info}
        icon={<Activity className="h-6 w-6 text-white" />}
        gradient="bg-gradient-to-br from-blue-500 to-indigo-500"
        active={activeFilter === "info"}
        activeRingClass="ring-2 ring-blue-500"
        onClick={() => onSelect("info")}
      />
    </div>
  )
}
