from typing import List
import logging

logger = logging.getLogger(__name__)

# =============================================================================
# ÁRVORE DE PAPÉIS E PERMISSÕES — SCAC
# =============================================================================
#
# Origem dos papéis (CAV4 → papel interno):
#
#   Código CAV4            │ Papel interno  │ Permissões reais (CAV4)
#   ───────────────────────┼────────────────┼────────────────────────────────
#   CD_PAPEL_AUDITOR       │ admin          │ audit:read
#                          │                │ Nota: "auditor" e "admin" são o
#                          │                │ mesmo papel — confusão de nomes.
#                          │                │ Usado para acessar o painel de
#                          │                │ monitoramento da aplicação.
#   CD_PAPEL_SUPERVISOR    │ supervisor     │ shares:*, file:upload/download,
#                          │                │ report:read
#   CD_PAPEL_USUARIO       │ internal       │ shares:*, file:upload
#   (sem papel no CAV4)    │ external_user  │ file:download (via OTP)
#
# ─────────────────────────────────────────────────────────────────────────────
# FALLBACK LOCAL: ativado apenas quando o CAV4 não retorna resources.
# Em fluxo normal as permissions vêm de GET /api/users/{login}/resources.
# =============================================================================

ROLE_PERMISSIONS = {
    # CD_PAPEL_AUDITOR
    "admin": [
        "audit:read",
    ],

    # CD_PAPEL_SUPERVISOR.
    "supervisor": [
        "shares:read",
        "shares:create",
        "shares:cancel",
        "shares:delete",
        "shares:resend",
        "shares:approve",
        "shares:reject",
        "shares:extend",
        "shares:file:delete",
        "shares:download",
        "file:upload",
        "file:download",
        "report:read",
    ],

    # CD_PAPEL_USUARIO.
    "internal": [
        "shares:cancel",
        "shares:create",
        "shares:delete",
        "shares:read",
        "shares:resend",
        "file:upload",
    ],

    # external_user -> sem papel CAV4; autentica por OTP (TokenAccess).
    "external_user": [
        "file:download",
    ],
}

# Mapeamento de módulos -> permissões que os desbloqueiam (lógica OR).
MODULE_ACTIVATION_RULES: dict[str, list[str]] = {
    "upload":            ["file:upload", "shares:create"],
    "compartilhamentos": ["shares:read"],
    "historico":         ["shares:read"],
    "supervisor":        ["shares:approve"],
    "logs":              ["report:read"],
    "auditoria":         ["audit:read"],
    "download":          ["file:download"],
    "admin":             ["audit:read"],   # módulo admin ativado por audit:read
}


def resolve_permissions(roles: List[str]) -> List:
    """
    Resolve permissões com base nas roles do usuário.

    FALLBACK => usado apenas quando o CAV4 não retorna resources.
    Em fluxo normal as permissions vêm de Cav4Client.get_user_resources().
    """
    logger.warning("FALLBACK_LOCAL_PERMISSIONS_USADO roles=%s", roles)

    if not roles:
        logger.warning("resolve_permissions chamado com roles vazias.")
        return []

    permissions = set()

    for role in roles:
        role_perms = ROLE_PERMISSIONS.get(role, [])

        if not role_perms:
            logger.warning("Role sem mapeamento local: %s", role)
            continue

        if "*" in role_perms:
            logger.debug("Role '%s' possui acesso total (*)", role)
            return ["*"]

        permissions.update(role_perms)

    result = sorted(list(permissions))
    logger.debug("resolve_permissions: roles=%s → permissions=%s", roles, result)
    return result


def get_allowed_modules(permissions: List[str]) -> List[str]:
    """
    Calcula quais módulos o usuário pode acessar com base nas permissões.

    - Se permissions contiver "*", todos os módulos são liberados.
    - Caso contrário, um módulo é liberado com pelo menos UMA permissão
      correspondente em MODULE_ACTIVATION_RULES (lógica OR).
    """
    if "*" in permissions:
        return sorted(MODULE_ACTIVATION_RULES.keys())

    allowed = []
    for module, required_perms in MODULE_ACTIVATION_RULES.items():
        if any(p in permissions for p in required_perms):
            allowed.append(module)

    return sorted(allowed)


