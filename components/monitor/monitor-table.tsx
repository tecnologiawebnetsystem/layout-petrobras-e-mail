"use client";

import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Inbox,
  Loader2,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { DraggableScroll } from "@/components/ui/draggable-scroll";
import { Table } from "@/components/ui/table";
import { cn } from "@/lib/utils";

interface MonitorTableCardProps {
  icon: LucideIcon;
  title: string;
  description?: string;
  /** Total de registros exibido no cabeçalho do card. */
  count?: number;
  countLabel?: string;
  footer?: ReactNode;
  children: ReactNode;
}

/**
 * Card padrão das listagens do Monitor: cabeçalho com ícone azul, título,
 * contador de registros e corpo sem padding para a tabela ocupar toda a largura.
 */
export function MonitorTableCard({
  icon: Icon,
  title,
  description,
  count,
  countLabel,
  footer,
  children,
}: MonitorTableCardProps) {
  return (
    <section className="overflow-hidden rounded-xl border border-border/70 bg-card text-card-foreground shadow-sm">
      <div className="flex flex-col gap-3 border-b border-border/60 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <span
            aria-hidden="true"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-monitor-surface text-monitor-accent-strong ring-1 ring-monitor-border"
          >
            <Icon className="h-5 w-5" />
          </span>
          <div className="min-w-0 space-y-0.5">
            <h2 className="text-base leading-tight font-semibold text-card-foreground">
              {title}
            </h2>
            {description && (
              <p className="text-xs leading-relaxed text-muted-foreground">
                {description}
              </p>
            )}
          </div>
        </div>

        {typeof count === "number" && (
          <div className="flex shrink-0 items-baseline gap-1.5 self-start rounded-lg bg-monitor-surface px-3 py-1.5 sm:flex-col sm:items-end sm:self-auto sm:gap-0">
            <span className="text-lg leading-none font-bold text-monitor-accent-strong tabular-nums">
              {count.toLocaleString("pt-BR")}
            </span>
            {countLabel && (
              <span className="text-[11px] font-medium tracking-wider text-muted-foreground uppercase">
                {countLabel}
              </span>
            )}
          </div>
        )}
      </div>

      <div>{children}</div>
      {footer}
    </section>
  );
}

/** Tabela do Monitor: rolagem horizontal por arraste e visual `.monitor-table`. */
export function MonitorTable({ children }: { children: ReactNode }) {
  return (
    <DraggableScroll>
      <div className="min-w-max">
        <Table className="monitor-table">{children}</Table>
      </div>
    </DraggableScroll>
  );
}

interface MonitorTableStateProps {
  variant?: "loading" | "empty" | "error";
  icon?: LucideIcon;
  title: string;
  description?: string;
  action?: ReactNode;
}

/** Estados de carregamento, lista vazia e erro exibidos no lugar da tabela. */
export function MonitorTableState({
  variant = "empty",
  icon,
  title,
  description,
  action,
}: MonitorTableStateProps) {
  const StateIcon = icon ?? (variant === "error" ? AlertCircle : Inbox);
  const isLoading = variant === "loading";

  return (
    <div
      role={variant === "error" ? "alert" : "status"}
      className="flex flex-col items-center justify-center gap-3 px-6 py-14 text-center"
    >
      {isLoading ? (
        <Loader2
          className="h-7 w-7 animate-spin text-monitor-accent"
          aria-hidden="true"
        />
      ) : (
        <span
          aria-hidden="true"
          className={cn(
            "flex h-12 w-12 items-center justify-center rounded-full",
            variant === "error"
              ? "bg-destructive/10 text-destructive"
              : "bg-monitor-surface text-monitor-accent-strong",
          )}
        >
          <StateIcon className="h-6 w-6" />
        </span>
      )}

      <div className="space-y-1">
        <p
          className={cn(
            "text-sm font-semibold",
            variant === "error" ? "text-destructive" : "text-foreground",
          )}
        >
          {title}
        </p>
        {description && (
          <p className="mx-auto max-w-sm text-sm text-pretty text-muted-foreground">
            {description}
          </p>
        )}
      </div>

      {action}
    </div>
  );
}

interface MonitorPaginationProps {
  currentPage: number;
  totalPages: number;
  totalItems: number;
  /** Rótulo no plural do item listado, ex.: "usuários". */
  itemLabel: string;
  onPrevious: () => void;
  onNext: () => void;
}

/** Rodapé de paginação padrão das listagens do Monitor. */
export function MonitorPagination({
  currentPage,
  totalPages,
  totalItems,
  itemLabel,
  onPrevious,
  onNext,
}: MonitorPaginationProps) {
  return (
    <div className="flex flex-col gap-3 border-t border-border/60 bg-muted/30 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-xs text-muted-foreground">
        Página{" "}
        <span className="font-semibold text-foreground tabular-nums">
          {currentPage}
        </span>{" "}
        de{" "}
        <span className="font-semibold text-foreground tabular-nums">
          {totalPages}
        </span>
        <span className="mx-1.5 text-muted-foreground/50">•</span>
        <span className="tabular-nums">
          {totalItems.toLocaleString("pt-BR")}
        </span>{" "}
        {itemLabel}
      </p>

      {totalPages > 1 && (
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-1"
            onClick={onPrevious}
            disabled={currentPage <= 1}
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            Anterior
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-1"
            onClick={onNext}
            disabled={currentPage >= totalPages}
          >
            Próxima
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
      )}
    </div>
  );
}
