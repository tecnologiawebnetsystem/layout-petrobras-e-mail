"use client"

import type React from "react"

import { useEffect, useState, useRef } from "react"
import { useRouter } from "next/navigation"
import { useAuthStore } from "@/lib/stores/auth-store"
import { validateSessionContext, initializeSessionBinding } from "@/lib/auth/session-binding"
import { showAlert } from "@/lib/stores/alert-store"
import { checkAnyPermission, type Permission } from "@/lib/auth/permissions"
import { resolvePostLoginRoute } from "@/lib/auth/cav4-config"

interface ProtectedRouteProps {
  children: React.ReactNode
  allowedUserTypes: Array<"internal" | "external" | "supervisor" | "auditor">
  /**
   * Permissoes granulares exigidas (modelo RBAC CAv4).
   * Basta UMA das permissoes listadas estar presente para conceder acesso.
   * Quando fornecido, e usado como criterio primario; `allowedUserTypes`
   * funciona como fallback para sessoes sem campo `permissions`.
   */
  requiredPermissions?: Permission[]
  /**
   * Rótulo legível da página protegida — exibido na mensagem de acesso negado.
   * Ex: "Painel do Gestor", "Logs e Rastreamento", "Monitor de Auditoria"
   */
  pageLabel?: string
}

export function ProtectedRoute({ children, allowedUserTypes, requiredPermissions, pageLabel }: ProtectedRouteProps) {
  const { user, isAuthenticated, _hasHydrated } = useAuthStore()
  const router = useRouter()
  const [isChecking, setIsChecking] = useState(true)
  const checkedRef = useRef(false)

  useEffect(() => {
    if (!_hasHydrated || checkedRef.current) return
    checkedRef.current = true

    initializeSessionBinding()

    const sessionValidation = validateSessionContext()
    if (!sessionValidation.valid) {
      showAlert.error(
        "Sessão Invalidada",
        "Sua sessão foi invalidada por motivos de segurança. Por favor, faça login novamente.",
      )
      router.replace("/")
      return
    }

    if (!isAuthenticated) {
      router.replace("/")
      return
    }

    if (user) {
      const hasRole = allowedUserTypes.includes(user.userType)

      const hasAccess = requiredPermissions
        ? checkAnyPermission(user.permissions, requiredPermissions) || hasRole
        : hasRole

      if (!hasAccess) {
        const label = pageLabel ?? "esta página"
        showAlert.warning(
          "Acesso não autorizado",
          `Você não possui permissão para acessar ${label}. Caso precise de acesso, entre em contato com o administrador do sistema.`,
        )
        // Redireciona direto para a área do usuário, sem passar pelo AuthGate em "/\".
        // Isso evita que o AuthGate exiba a tela "Autenticando..." enquanto valida sessão.
        const dest = resolvePostLoginRoute(user.userType)
        router.replace(dest)
        return
      }
    }

    setIsChecking(false)
  }, [_hasHydrated, isAuthenticated, user, allowedUserTypes, requiredPermissions, pageLabel, router])

  if (isChecking) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <div className="h-12 w-12 border-4 border-primary border-t-transparent rounded-full animate-spin" />
          <p className="text-muted-foreground">Verificando autenticação...</p>
        </div>
      </div>
    )
  }

  return <>{children}</>
}
