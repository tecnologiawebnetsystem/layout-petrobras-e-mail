"use client"

import { useRouter } from "next/navigation"
import { useAuthStore } from "@/lib/stores/auth-store"
import { Button } from "@/components/ui/button"
import { Home, ArrowLeft, Search } from "lucide-react"
import Image from "next/image"

export default function NotFound() {
  const router = useRouter()
  const { isAuthenticated } = useAuthStore()

  const homeRoute = isAuthenticated ? "/upload" : "/"

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-background p-4">
      {/* Pontos de luz de fundo */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -top-32 -left-32 h-80 w-80 rounded-full blur-3xl opacity-20 bg-[#00a859]" />
        <div className="absolute -bottom-24 -right-24 h-64 w-64 rounded-full blur-3xl opacity-15 bg-[#003f7f]" />
      </div>

      <div className="relative z-10 w-full max-w-[420px] rounded-2xl border border-border bg-card shadow-xl overflow-hidden animate-in fade-in zoom-in-95 duration-500">
        {/* Faixa superior Petrobras */}
        <div
          className="h-1 w-full"
          style={{ background: "linear-gradient(90deg, #00a859 0%, #fdb913 100%)" }}
          aria-hidden="true"
        />

        <div className="flex flex-col items-center gap-6 px-8 py-10">
          {/* Logo */}
          <Image
            src="/images/petrobras-full-logo.png"
            alt="Petrobras"
            className="h-7 w-auto opacity-90"
            width={112}
            height={28}
          />

          {/* Ícone 404 */}
          <div className="relative flex items-center justify-center">
            <div className="h-20 w-20 rounded-2xl bg-muted flex items-center justify-center shadow-inner">
              <Search className="h-9 w-9 text-muted-foreground" />
            </div>
          </div>

          {/* Código e mensagem */}
          <div className="text-center space-y-2">
            <p className="text-5xl font-bold text-foreground tracking-tight">404</p>
            <p className="text-base font-semibold text-foreground">Página não encontrada</p>
            <p className="text-sm text-muted-foreground text-pretty leading-relaxed">
              A URL que você digitou não existe ou foi removida do sistema SCAC. Verifique o endereço e tente novamente.
            </p>
          </div>

          {/* Ações */}
          <div className="w-full flex flex-col gap-3 pt-2">
            <Button
              className="w-full gap-2"
              onClick={() => router.push(homeRoute)}
            >
              <Home className="h-4 w-4" />
              Ir para o início
            </Button>
            <Button
              variant="outline"
              className="w-full gap-2"
              onClick={() => router.back()}
            >
              <ArrowLeft className="h-4 w-4" />
              Voltar à página anterior
            </Button>
          </div>

          {/* Rodapé discreto */}
          <p className="text-xs text-muted-foreground/60 text-center">
            Solução de Compartilhamento de Arquivos Corporativos — Petrobras
          </p>
        </div>
      </div>
    </div>
  )
}
