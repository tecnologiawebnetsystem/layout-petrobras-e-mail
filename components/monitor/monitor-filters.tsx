"use client";

import type { ReactNode } from "react";
import { RotateCcw, Search, SlidersHorizontal, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

interface MonitorFilterPanelProps {
  /** Quantidade de filtros ativos; exibe o selo e o botão de limpar. */
  activeCount?: number;
  onReset?: () => void;
  /** Ações extras no cabeçalho do painel (contador de registros, exportação...). */
  actions?: ReactNode;
  children: ReactNode;
}

/**
 * Painel de filtros padrão do Monitor: cabeçalho com título, selo de filtros
 * ativos, ação de limpar e uma grade de 12 colunas para alinhar os campos.
 */
export function MonitorFilterPanel({
  activeCount = 0,
  onReset,
  actions,
  children,
}: MonitorFilterPanelProps) {
  const showReset = activeCount > 0 && typeof onReset === "function";

  return (
    <section
      aria-label="Filtros"
      className="overflow-hidden rounded-xl border border-border/70 bg-card shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 bg-monitor-surface px-4 py-2.5">
        <div className="flex items-center gap-2">
          <SlidersHorizontal
            className="h-4 w-4 text-monitor-accent"
            aria-hidden="true"
          />
          <h2 className="text-xs font-semibold tracking-wider text-monitor-accent-strong uppercase">
            Filtros
          </h2>
          {activeCount > 0 && (
            <span className="rounded-full bg-card px-2 py-0.5 text-[11px] font-semibold text-monitor-accent-strong ring-1 ring-monitor-border">
              {activeCount} {activeCount === 1 ? "ativo" : "ativos"}
            </span>
          )}
        </div>

        {(showReset || actions) && (
          <div className="flex flex-wrap items-center gap-2">
            {showReset && (
              <Button
                type="button"
                variant="ghost"
                onClick={onReset}
                className="text-muted-foreground hover:text-foreground"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                Limpar filtros
              </Button>
            )}
            {actions}
          </div>
        )}
      </div>

      <div className="monitor-filters grid grid-cols-1 items-end gap-3 p-4 sm:grid-cols-2 lg:grid-cols-12">
        {children}
      </div>
    </section>
  );
}

interface MonitorFilterFieldProps {
  label: string;
  htmlFor?: string;
  className?: string;
  children: ReactNode;
}

/** Rótulo + controle, com espaçamento padrão para os campos da barra de filtros. */
export function MonitorFilterField({
  label,
  htmlFor,
  className,
  children,
}: MonitorFilterFieldProps) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1.5", className)}>
      <label
        htmlFor={htmlFor}
        className="text-xs font-medium text-muted-foreground"
      >
        {label}
      </label>
      {children}
    </div>
  );
}

interface MonitorSearchFieldProps {
  id: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  label?: string;
  type?: "search" | "email" | "text";
  className?: string;
}

/** Campo de busca com ícone e botão para limpar o texto digitado. */
export function MonitorSearchField({
  id,
  value,
  onChange,
  placeholder,
  label = "Buscar",
  type = "search",
  className,
}: MonitorSearchFieldProps) {
  return (
    <MonitorFilterField label={label} htmlFor={id} className={className}>
      <div className="monitor-search relative">
        <Search
          className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <Input
          id={id}
          type={type}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          className="[&::-webkit-search-cancel-button]:hidden"
        />
        {value !== "" && (
          <button
            type="button"
            onClick={() => onChange("")}
            aria-label="Limpar busca"
            className="absolute top-1/2 right-2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>
    </MonitorFilterField>
  );
}
