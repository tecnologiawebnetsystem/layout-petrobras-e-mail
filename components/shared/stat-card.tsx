"use client"

import type { KeyboardEvent, ReactNode } from "react"

import { Card } from "@/components/ui/card"
import { cn } from "@/lib/utils"

interface StatCardProps {
  title: string
  value: string | number
  icon: ReactNode
  /** Classes do gradiente do ícone; também entra como textura leve no fundo do card. */
  gradient: string
  /** Linha auxiliar opcional exibida abaixo do rótulo. */
  hint?: string
  onClick?: () => void
  /** Marca o card como filtro selecionado (aplicado junto com activeRingClass). */
  active?: boolean
  activeRingClass?: string
}

/**
 * Card de métrica padrão do sistema: fundo claro com o gradiente apenas como
 * textura (opacity-5), ícone colorido no topo, número em destaque e rótulo abaixo.
 * Quando recebe onClick, funciona como botão (clique, Enter e Espaço).
 */
export function StatCard({
  title,
  value,
  icon,
  gradient,
  hint,
  onClick,
  active,
  activeRingClass,
}: StatCardProps) {
  const interactive = typeof onClick === "function"

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Enter" && event.key !== " ") return
    event.preventDefault()
    onClick?.()
  }

  return (
    <Card
      role={interactive ? "button" : undefined}
      tabIndex={interactive ? 0 : undefined}
      aria-pressed={interactive ? active : undefined}
      onClick={onClick}
      onKeyDown={interactive ? handleKeyDown : undefined}
      className={cn(
        "card-hover relative overflow-hidden p-6 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
        interactive && "cursor-pointer",
        active && activeRingClass,
      )}
    >
      <div aria-hidden="true" className={cn("absolute inset-0 opacity-5", gradient)} />
      <div className="relative z-10">
        <div className="mb-4 flex items-center justify-between">
          <div className={cn("flex h-12 w-12 items-center justify-center rounded-xl", gradient)}>{icon}</div>
        </div>
        <p className="mb-1 text-2xl font-bold text-foreground">{value}</p>
        <p className="text-sm text-muted-foreground">{title}</p>
        {hint ? <p className="mt-1 text-xs text-muted-foreground/80">{hint}</p> : null}
      </div>
    </Card>
  )
}
