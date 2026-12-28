import Link from "next/link"
import { ChevronRight, Home } from "lucide-react"

interface BreadcrumbNavProps {
  items: { label: string; href?: string }[]
  dashboardLink: string
}

export function BreadcrumbNav({ items, dashboardLink }: BreadcrumbNavProps) {
  return (
    <nav aria-label="Navegação estrutural" className="flex items-center justify-between mb-8 pb-6 border-b">
      <div className="flex items-center gap-2.5 text-sm">
        <Link
          href={dashboardLink}
          className="text-secondary hover:text-secondary/90 hover:bg-blue-50 dark:hover:bg-blue-950/20 p-1.5 rounded-md transition-all"
          aria-label="Ir para a página principal"
          title="Página principal"
        >
          <Home className="h-4 w-4" aria-hidden="true" />
        </Link>
        <ChevronRight className="h-4 w-4 text-muted-foreground" />
        {items.map((item, index) => (
          <div key={index} className="flex items-center gap-2.5">
            {index > 0 && <ChevronRight className="h-4 w-4 text-muted-foreground" />}
            {item.href ? (
              <Link
                href={item.href}
                className="text-secondary hover:text-secondary/90 hover:underline font-medium transition-colors text-base"
              >
                {item.label}
              </Link>
            ) : (
              <span className="text-muted-foreground font-medium text-base">{item.label}</span>
            )}
          </div>
        ))}
      </div>
    </nav>
  )
}
