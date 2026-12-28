/**
 * Utilitarios de permissao baseados no modelo RBAC do CAv4.
 *
 * O backend retorna `permissions` e `allowed_modules` apos a autenticacao.
 * Este modulo expoe helpers para verificar permissoes de forma granular
 * no frontend, eliminando a dependencia exclusiva de `userType`.
 *
 * Permissoes em uso no sistema (com guard real em rota ou componente):
 *
 *   CD_PAPEL_AUDITOR    → audit:read
 *   CD_PAPEL_SUPERVISOR → shares:read, shares:create, shares:cancel, shares:delete,
 *                          shares:resend, shares:approve, shares:reject,
 *                          shares:extend, shares:file:delete, shares:download,
 *                          file:upload, file:download, report:read
 *   CD_PAPEL_USUARIO    → shares:read, shares:create, shares:cancel,
 *                          shares:delete, shares:resend, file:upload
*/

import { useAuthStore } from "@/lib/stores/auth-store"

// ─── Tipos ────────────────────────────────────────────────────────────────────

export type Permission =
  | "audit:read"
  | "file:download"
  | "file:upload"
  | "report:read"
  | "shares:approve"
  | "shares:cancel"
  | "shares:create"
  | "shares:delete"
  | "shares:download"
  | "shares:extend"
  | "shares:file:delete"
  | "shares:read"
  | "shares:reject"
  | "shares:resend"

export type Module =
  | "upload"
  | "compartilhamentos"
  | "supervisor"
  | "logs"
  | "auditoria"
  | "monitor"
  | "download"

// ─── Helpers puros (nao dependem de hook) ─────────────────────────────────────

/**
 * Verifica se a lista de permissoes contem a permissao solicitada.
 * O valor "*" concede acesso a qualquer permissao.
 */
export function checkPermission(
  permissions: string[] | undefined,
  permission: Permission,
): boolean {
  if (!permissions || permissions.length === 0) return false
  if (permissions.includes("*")) return true
  return permissions.includes(permission)
}

/**
 * Verifica se TODAS as permissoes solicitadas estao presentes.
 */
export function checkAllPermissions(
  permissions: string[] | undefined,
  required: Permission[],
): boolean {
  return required.every((p) => checkPermission(permissions, p))
}

/**
 * Verifica se pelo menos UMA das permissoes solicitadas esta presente.
 */
export function checkAnyPermission(
  permissions: string[] | undefined,
  required: Permission[],
): boolean {
  return required.some((p) => checkPermission(permissions, p))
}

/**
 * Verifica se um modulo esta habilitado para o usuario.
 */
export function checkModule(
  allowedModules: string[] | undefined,
  module: Module,
): boolean {
  if (!allowedModules) return false
  return allowedModules.includes(module)
}

// ─── Hook React ───────────────────────────────────────────────────────────────

/**
 * Hook que expoe helpers de permissao para uso em componentes.
 *
 * Exemplo de uso:
 *   const { hasPermission, hasModule } = usePermissions()
 *   if (hasPermission("shares:approve")) { ... }
 *   if (hasModule("logs")) { ... }
 */
export function usePermissions() {
  const user = useAuthStore((s) => s.user)
  const permissions = user?.permissions
  const allowedModules = user?.allowedModules

  return {
    permissions,
    allowedModules,

    /** Verifica uma permissao granular. "*" concede acesso total. */
    hasPermission: (permission: Permission) =>
      checkPermission(permissions, permission),

    /** Verifica se TODAS as permissoes estao presentes. */
    hasAllPermissions: (required: Permission[]) =>
      checkAllPermissions(permissions, required),

    /** Verifica se pelo menos UMA permissao esta presente. */
    hasAnyPermission: (required: Permission[]) =>
      checkAnyPermission(permissions, required),

    /** Verifica se um modulo esta habilitado. */
    hasModule: (module: Module) => checkModule(allowedModules, module),

    /** true se o usuario tem acesso total (auditor/admin). */
    isFullAccess: permissions?.includes("*") ?? false,
  }
}
