"use client"

import { useRouter } from "next/navigation"
import { ChevronRight, Home } from "lucide-react"

interface BreadcrumbNavProps {
  items: { label: string; href?: string }[]
  dashboardLink: string
}

const HOME_LABELS = new Set(["inicio", "início", "home"])

export function BreadcrumbNav({ items, dashboardLink }: BreadcrumbNavProps) {
  const router = useRouter()
  const crumbs = items[0] && HOME_LABELS.has(items[0].label.trim().toLowerCase()) ? items.slice(1) : items

  return (
    <div className="flex items-center justify-between mb-8 pb-6 border-b">
      <div className="flex items-center gap-2.5 text-sm">
        <button
          onClick={() => router.push(dashboardLink)}
          className="cursor-pointer text-secondary hover:text-secondary/90 hover:bg-blue-50 dark:hover:bg-blue-950/20 p-1.5 rounded-md transition-all"
          aria-label="Ir para Início"
        >
          <Home className="h-4 w-4" />
        </button>
        <ChevronRight className="h-4 w-4 text-muted-foreground" />
        {crumbs.map((item, index) => (
          <div key={index} className="flex items-center gap-2.5">
            {index > 0 && <ChevronRight className="h-4 w-4 text-muted-foreground" />}
            {item.href ? (
              <button
                onClick={() => router.push(item.href!)}
                className="cursor-pointer text-secondary hover:text-secondary/90 hover:underline font-medium transition-colors text-base"
              >
                {item.label}
              </button>
            ) : (
              <span className="text-muted-foreground font-medium text-base">{item.label}</span>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}
