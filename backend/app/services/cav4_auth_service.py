from __future__ import annotations

import base64
import hashlib
import logging
import secrets
import ssl
from concurrent.futures import ThreadPoolExecutor, as_completed
from typing import Any
from urllib.parse import quote

import httpx
import jwt
from fastapi import HTTPException

from app.core.config import settings
from app.services.cav4_client import Cav4ClientError, cav4_client

logger = logging.getLogger(__name__)

_OIDC_CACHE: dict[str, Any] = {}
_JWKS_CLIENT: jwt.PyJWKClient | None = None


def generate_pkce() -> tuple[str, str]:
    """Gera par PKCE (code_verifier/code_challenge) para Authorization Code Flow."""
    code_verifier = secrets.token_urlsafe(96)
    digest = hashlib.sha256(code_verifier.encode()).digest()
    code_challenge = base64.urlsafe_b64encode(digest).rstrip(b"=").decode()
    return code_verifier, code_challenge


def _get_ssl_verify() -> bool | str | ssl.SSLContext:
    """Resolve politica de verificacao TLS para chamadas ao CAv4.

    Prioridade:
    1) verify=False apenas em debug
    2) cert_file customizado
    3) truststore do SO
    4) verify=True padrao
    """
    if not settings.ca_ssl_verify:
        # Fail-safe: nunca aceitar verify=False fora de debug.
        if not settings.debug:
            raise HTTPException(
                status_code=500,
                detail="CA_SSL_VERIFY=false so e permitido em ambiente debug.",
            )
        return False

    if settings.ca_ssl_cert_file:
        return settings.ca_ssl_cert_file

    if settings.ca_ssl_use_truststore:
        try:
            import truststore

            return truststore.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
        except Exception:
            # Fallback seguro para verify=True caso truststore nao esteja instalado.
            return True

    return True


def _require_env(name: str, value: str | None) -> str:
    """Garante configuracao obrigatoria; falha com erro 500 explicito."""
    if value:
        return value
    raise HTTPException(
        status_code=500, detail=f"Configuracao ausente: {name}")


def get_oidc_config() -> dict[str, Any]:
    """Busca (e cacheia em memoria) o documento discovery do OIDC."""
    discovery_url = _require_env(
        "OIDC_DISCOVERY_URL", settings.oidc_discovery_url)

    cached = _OIDC_CACHE.get("cfg")
    if cached:
        return cached

    with httpx.Client(timeout=15.0, verify=_get_ssl_verify()) as client:
        resp = client.get(discovery_url)
    if resp.status_code != 200:
        raise HTTPException(
            status_code=502,
            detail=f"Falha ao obter discovery OIDC do CAv4: {resp.status_code}",
        )

    cfg = resp.json()
    _OIDC_CACHE["cfg"] = cfg
    return cfg


def get_authorization_url(state: str, nonce: str, code_challenge: str) -> str:
    """Monta URL de autorizacao OIDC com parametros de seguranca (state/nonce/PKCE)."""
    cfg = get_oidc_config()
    auth_ep = cfg.get("authorization_endpoint")
    if not auth_ep:
        raise HTTPException(
            status_code=500, detail="OIDC sem authorization_endpoint")

    client_id = _require_env("CA_CLIENT_ID", settings.ca_client_id)
    redirect_uri = _require_env("CA_REDIRECT_URI", settings.ca_redirect_uri)
    scopes = settings.ca_scopes or "openid"

    return (
        f"{auth_ep}?client_id={quote(client_id, safe='')}"
        f"&redirect_uri={quote(redirect_uri, safe='')}"
        f"&response_type=code"
        f"&scope={quote(scopes, safe='')}"
        f"&state={quote(state, safe='')}"
        f"&nonce={quote(nonce, safe='')}"
        f"&code_challenge={quote(code_challenge, safe='')}"
        f"&code_challenge_method=S256"
    )


def exchange_code_for_tokens(code: str, code_verifier: str) -> dict[str, Any]:
    """Troca o authorization code por tokens no endpoint token do provedor OIDC."""
    cfg = get_oidc_config()
    token_ep = cfg.get("token_endpoint")
    if not token_ep:
        raise HTTPException(status_code=500, detail="OIDC sem token_endpoint")

    client_id = _require_env("CA_CLIENT_ID", settings.ca_client_id)
    client_secret = _require_env("CA_CLIENT_SECRET", settings.ca_client_secret)
    redirect_uri = _require_env("CA_REDIRECT_URI", settings.ca_redirect_uri)

    payload = {
        "grant_type": "authorization_code",
        "code": code,
        "redirect_uri": redirect_uri,
        "client_id": client_id,
        "client_secret": client_secret,
        "code_verifier": code_verifier,
    }

    with httpx.Client(timeout=20.0, verify=_get_ssl_verify()) as client:
        resp = client.post(token_ep, data=payload)

    if resp.status_code >= 400:
        raise HTTPException(
            status_code=401,
            detail=f"Falha no code exchange CAv4: {resp.status_code}",
        )

    return resp.json()


def _get_jwks_client() -> jwt.PyJWKClient:
    """Inicializa cliente JWKS com cache para validacao de assinatura dos JWTs."""
    global _JWKS_CLIENT
    if _JWKS_CLIENT is not None:
        return _JWKS_CLIENT

    cfg = get_oidc_config()
    jwks_uri = cfg.get("jwks_uri")
    if not jwks_uri:
        raise HTTPException(status_code=500, detail="OIDC sem jwks_uri")

    _JWKS_CLIENT = jwt.PyJWKClient(jwks_uri, cache_jwk_set=True, lifespan=3600)
    return _JWKS_CLIENT


def validate_cav4_id_token(id_token: str, expected_nonce: str | None = None) -> dict[str, Any]:
    """Valida id_token CAv4 (assinatura, issuer, audience, expiracao e nonce).

    Args:
        id_token: JWT recebido do endpoint token do CAv4.
        expected_nonce: Se fornecido, verifica que o nonce das claims coincide
            com o valor original gerado em get_authorization_url().
            Previne ataques de replay de token (INVESTIGACAO_CAV4_DMZ.md §3.4).
    """
    cfg = get_oidc_config()
    issuer = cfg.get("issuer")
    if not issuer:
        raise HTTPException(status_code=500, detail="OIDC sem issuer")

    client_id = _require_env("CA_CLIENT_ID", settings.ca_client_id)

    try:
        signing_key = _get_jwks_client().get_signing_key_from_jwt(id_token)
    except Exception as exc:
        raise HTTPException(
            status_code=401, detail=f"Falha ao obter chave JWKS: {exc}")

    try:
        claims = jwt.decode(
            id_token,
            signing_key.key,
            algorithms=["RS256"],
            audience=client_id,
            issuer=issuer,
            leeway=settings.ca_jwt_leeway_seconds,
        )
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=401, detail="id_token CAv4 expirado")
    except jwt.InvalidAudienceError:
        raise HTTPException(
            status_code=401, detail="id_token CAv4 com audience invalida")
    except jwt.InvalidIssuerError:
        raise HTTPException(
            status_code=401, detail="id_token CAv4 com issuer invalido")
    except Exception as exc:
        raise HTTPException(
            status_code=401, detail=f"id_token CAv4 invalido: {exc}")

    # Valida nonce para prevenir replay attacks (§3.4 da investigacao DMZ)
    if expected_nonce:
        token_nonce = claims.get("nonce") or ""
        if token_nonce != expected_nonce:
            logger.warning(
                "validate_cav4_id_token: nonce invalido esperado=%s recebido=%s",
                expected_nonce[:8] + "...",
                token_nonce[:8] + "..." if token_nonce else "(ausente)",
            )
            raise HTTPException(
                status_code=401,
                detail="id_token com nonce invalido",
            )

    return claims


def extract_user_login(claims: dict[str, Any]) -> str | None:
    """Extrai matricula/login do usuario a partir das claims conhecidas do CAv4."""
    for key in ("user_login", "login", "samaccountname", "onpremisesamaccountname"):
        value = claims.get(key)
        if value:
            return str(value)

    for key in ("preferred_username", "upn", "email", "sub"):
        value = claims.get(key)
        if value:
            return str(value).split("@")[0]

    return None


def get_cav4_user_details(login: str, access_token: str) -> dict[str, Any]:
    """
    Consulta dados cadastrais do usuário na CAv4 Admin API.
    Endpoint: GET /api/admin/users/{login}

    Retorna dict padronizado compatível com graph_info em sync_user_from_access():
      {
        "email":        str | None,   — e-mail corporativo do usuário
        "job_title":    str | None,   — cargo/função
        "department":   str | None,   — lotação / departamento
        "employee_id":  str | None,   — matrícula (fallback se não vier do token)
        "manager_login": str | None,  — matrícula do gestor (para busca no banco)
        "manager_email": str | None,  — e-mail do gestor (para vinculação)
        "manager_name":  str | None,  — nome do gestor
      }

    Em caso de falha (404, timeout, CA indisponível), retorna dict com valores None
    sem lançar exceção — o login continua funcionando sem esses dados.
    """
    empty: dict[str, Any] = {
        "email": None,
        "job_title": None,
        "department": None,
        "employee_id": None,
        "manager_login": None,
        "manager_email": None,
        "manager_name": None,
    }

    base_url = settings.ca_api_base_url
    if not base_url:
        return empty

    base_url = base_url.rstrip("/")
    encoded_login = quote(login, safe="")
    url = f"{base_url}/api/admin/users/{encoded_login}"

    headers = {
        "Authorization": f"Bearer {access_token}",
        "Accept": "application/json",
    }

    try:
        with httpx.Client(timeout=15.0, verify=_get_ssl_verify()) as client:
            resp = client.get(url, headers=headers)

        if resp.status_code == 404:
            return empty

        if resp.status_code >= 400:
            logger.warning(
                "get_cav4_user_details: HTTP %s para login=%s", resp.status_code, login
            )
            return empty

        data = resp.json()

    except Exception as exc:
        logger.warning(
            "get_cav4_user_details: excecao para login=%s: %s", login, exc
        )
        return empty

    # Extrai e-mail — CAv4 pode retornar em campos variados
    for key in ("email", "mail", "userPrincipalName", "upn"):
        value = data.get(key)
        if value and "@" in str(value):
            empty["email"] = str(value).lower()
            break

    # Helper: extrai string legível de um valor que pode ser str, int ou dict aninhado.
    # O CAv4 retorna objetos como {'uid': 60075563, 'code': 60075563, 'acronym': 'TIC/CORP/...'}
    # para campos como lotação, cargo e gestor.
    def _str_val(v: Any, preferred_keys: tuple = ("name", "nome", "acronym", "description", "descricao", "value")) -> str | None:
        if v is None:
            return None
        if isinstance(v, (str, int, float)):
            s = str(v).strip()
            return s if s else None
        if isinstance(v, dict):
            # Tenta extrair string preferida do objeto aninhado
            for k in preferred_keys:
                candidate = v.get(k)
                if candidate and str(candidate).strip():
                    return str(candidate).strip()
            # Fallback: primeiro valor string não-vazio do dict
            for candidate in v.values():
                if isinstance(candidate, str) and candidate.strip():
                    return candidate.strip()
        return None

    # Cargo e lotação — podem vir como objetos aninhados
    empty["job_title"] = (
        _str_val(data.get("cargo"))
        or _str_val(data.get("jobTitle"))
        or _str_val(data.get("funcao"))
    )
    empty["department"] = (
        _str_val(data.get("lotacao"), preferred_keys=(
            "acronym", "name", "nome", "description"))
        or _str_val(data.get("department"))
        or _str_val(data.get("departamento"))
        or _str_val(data.get("orgao"))
    )

    # Matrícula
    empty["employee_id"] = (
        _str_val(data.get("matricula"))
        or _str_val(data.get("employeeId"))
        or _str_val(data.get("login"))
        or login
    )

    # Gestor — o CAv4 retorna um objeto com login/matrícula/nome ou apenas string de matrícula
    gestor_raw = data.get("gerente") or data.get(
        "manager") or data.get("gestorImediato") or {}
    if isinstance(gestor_raw, dict):
        empty["manager_login"] = _str_val(
            gestor_raw.get("login") or gestor_raw.get("matricula"))
        empty["manager_name"] = (
            _str_val(gestor_raw.get("nome"))
            or _str_val(gestor_raw.get("name"))
            or _str_val(gestor_raw.get("displayName"))
        )
        for key in ("email", "mail"):
            value = gestor_raw.get(key)
            if value and "@" in str(value):
                empty["manager_email"] = str(value).lower()
                break
    elif isinstance(gestor_raw, str) and gestor_raw.strip():
        empty["manager_login"] = gestor_raw.strip()

    return empty


def resolve_roles_from_cav4(login: str, access_token: str) -> dict[str, Any]:
    """
    Resolve os papéis do usuário consultando diretamente o endpoint
    GET /api/users/{login}/roles/{roleCode} para cada papel relevante.

    O CAv4 resolve internamente se o papel veio de grupo corporativo ou
    atribuição direta — a aplicação não precisa saber a origem.

    Papéis verificados (em ordem de prioridade):
      CD_PAPEL_AUDITOR    → "auditor"
      CD_PAPEL_SUPERVISOR → "supervisor"
      CD_PAPEL_USUARIO    → "internal"

    Retorna dict compatível com resolve_access_from_cav4_roles():
      {
        "authorized": bool,
        "role": str | None,      — papel principal (auditor > supervisor > internal)
        "all_roles": list[str],  — todos os papéis encontrados (acumulativo)
        "is_admin": bool,
        "is_supervisor": bool,
        "source": str,
      }
    """
    # Mapeamento: lista de códigos CAv4 → papel interno
    role_checks: list[tuple[list[str], str]] = [
        (settings.cav4_admin_role_names,      "auditor"),
        (settings.cav4_supervisor_role_names, "supervisor"),
        (settings.cav4_internal_role_names,   "internal"),
    ]

    all_roles: list[str] = []
    errors: list[str] = []


    def _check_role_group(role_codes: list[str], internal_role: str) -> tuple[str | None, list[str]]:
        """Verifica um grupo de role_codes; retorna (internal_role | None, errors)."""
        local_errors: list[str] = []
        for role_code in role_codes:
            try:
                has_role = cav4_client.check_user_has_role(
                    token=access_token,
                    user_login=login,
                    role_code=role_code,
                )
                logger.info(
                    "CAV4_ROLE_CHECK login=%s role_code=%s result=%s",
                    login, role_code, has_role,
                )
                if has_role:
                    return (internal_role, local_errors)
            except Cav4ClientError as exc:
                logger.warning(
                    "CAV4_ROLE_CHECK_FAILED login=%s role_code=%s erro=%s",
                    login, role_code, exc,
                )
                local_errors.append(role_code)
        return (None, local_errors)

    with ThreadPoolExecutor(max_workers=3) as executor:
        future_to_role = {
            executor.submit(_check_role_group, role_codes, internal_role): internal_role
            for role_codes, internal_role in role_checks
        }
        for future in as_completed(future_to_role):
            try:
                granted_role, group_errors = future.result()
                if granted_role:
                    all_roles.append(granted_role)
                errors.extend(group_errors)
            except Exception as exc:
                internal = future_to_role[future]
                logger.error(
                    "CAV4_ROLE_CHECK_THREAD_FAILED role=%s erro=%s", internal, exc
                )
                errors.append(internal)
    # ─────────────────────────────────────────────────────────────────────

    if not all_roles and errors:
        # Todas as chamadas falharam por infra — não é 403, é indisponibilidade
        logger.error(
            "CAV4_ROLE_CHECK: todas as verificacoes falharam login=%s erros=%s",
            login, errors,
        )
        raise HTTPException(
            status_code=503,
            detail="Serviço de autorização CAv4 indisponível. Tente novamente em instantes.",
        )

    if not all_roles:
        logger.info("CAV4_ROLE_CHECK: nenhum papel encontrado login=%s", login)
        return {
            "authorized": False,
            "role": None,
            "all_roles": [],
            "is_admin": False,
            "is_supervisor": False,
            "source": "cav4_direct_check",
        }

    # Papel principal segue prioridade: auditor > supervisor > internal
    priority = ["auditor", "supervisor", "internal"]
    primary_role = next((r for r in priority if r in all_roles), all_roles[0])

    logger.info(
        "CAV4_ROLE_CHECK: login=%s all_roles=%s role_principal=%s",
        login, all_roles, primary_role,
    )

    return {
        "authorized": True,
        "role": primary_role,
        "all_roles": all_roles,
        "is_admin": "auditor" in all_roles,
        "is_supervisor": "supervisor" in all_roles,
        "source": "cav4_direct_check",
    }

def clear_oidc_cache() -> None:
    """Invalida cache OIDC e JWKS em memória.

    Chamar ao detectar troca de ambiente (ex: rotação de variáveis sem restart).
    Após a chamada, a próxima requisição buscará o discovery e JWKS novamente.
    """
    global _JWKS_CLIENT
    _OIDC_CACHE.clear()
    _JWKS_CLIENT = None
    logger.info("Cache OIDC/JWKS invalidado via clear_oidc_cache()")

