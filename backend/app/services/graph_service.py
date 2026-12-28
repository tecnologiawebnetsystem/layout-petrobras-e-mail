"""
graph_service.py – Enriquecimento de perfil organizacional via Microsoft Graph API.

Responsabilidade: buscar cargo, departamento, gestor e foto do usuário
após autenticação CAv4, para enriquecer o registro local (User).

Ponto de entrada: enrich_graph_profile_by_upn(upn, employee_id)
  Chamado em routes_cav4_auth._complete_cav4_exchange() após resolução dos roles.

Lookup para usuários Petrobras:
  A matrícula do CAv4 (ex: "GCTL") corresponde ao onPremisesSamAccountName do AD.
  O lookup por onPremisesSamAccountName é a estratégia confiável e testada.
Configuração necessária (opcionais — fallback gracioso se ausentes):
  ENTRA_TENANT_ID, ENTRA_CLIENT_ID, ENTRA_CLIENT_SECRET

Permissões no App Registration (Application, Admin Consent obrigatório):
  - User.Read.All → perfil + gestor + foto
"""

from __future__ import annotations

import base64
import logging
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from typing import Any

import httpx

from app.core.config import settings

logger = logging.getLogger(__name__)

_GRAPH_BASE = "https://graph.microsoft.com/v1.0"
_TOKEN_URL_TEMPLATE = "https://login.microsoftonline.com/{tenant_id}/oauth2/v2.0/token"
_GRAPH_SCOPE = "https://graph.microsoft.com/.default"

# Cache em memória para o token de app.
# Invalidado automaticamente em caso de 401 (token expirado).
# Valor: (expira_em_monotonic, token). Expira por tempo para nao reutilizar token vencido.
_token_cache: dict[str, tuple[float, str]] = {}
_TOKEN_EXPIRY_MARGIN_SECONDS = 300
_TOKEN_DEFAULT_TTL_SECONDS = 3000
_RETRYABLE_STATUS = {429, 500, 502, 503, 504}

# ── Cache LRU para resultados do Graph (evita chamadas repetidas) ──────────
# Thread-safe, TTL de 1h, max 512 entradas (~2MB em memória).
# Chave: (upn, employee_id) | Valor: dict enriquecido
_graph_cache: dict[tuple[str, str | None], tuple[float, dict[str, Any]]] = {}
_graph_cache_lock = threading.Lock()
_GRAPH_CACHE_MAX = 512
_GRAPH_CACHE_TTL = 3600


def _graph_cache_get(upn: str, employee_id: str | None) -> dict[str, Any] | None:
    """Retorna resultado do cache se existir e não estiver expirado."""
    key = (upn, employee_id)
    with _graph_cache_lock:
        entry = _graph_cache.get(key)
        if entry is None:
            return None
        ts, data = entry
        if time.monotonic() - ts > _GRAPH_CACHE_TTL:
            del _graph_cache[key]
            return None
        return data


def _graph_cache_set(upn: str, employee_id: str | None, data: dict[str, Any]) -> None:
    """Armazena resultado no cache LRU."""
    key = (upn, employee_id)
    with _graph_cache_lock:
        # Evict oldest if at capacity
        while len(_graph_cache) >= _GRAPH_CACHE_MAX:
            oldest_key = min(_graph_cache, key=lambda k: _graph_cache[k][0])
            del _graph_cache[oldest_key]
        _graph_cache[key] = (time.monotonic(), data)


def clear_graph_cache() -> None:
    """Invalida todo o cache do Graph (útil após deploy ou mudança de tenant)."""
    with _graph_cache_lock:
        _graph_cache.clear()
    logger.info("Graph cache invalidado (%d entradas removidas)", len(_graph_cache))
# ─────────────────────────────────────────────────────────────────────────────


def _is_graph_configured() -> bool:
    """Verifica se as credenciais necessárias estão presentes."""
    return bool(
        settings.entra_tenant_id
        and settings.entra_client_id
        and settings.entra_client_secret
    )


def _get_app_token() -> str | None:
    """
    Obtém token de app via client credentials.
    Retorna None sem lançar exceção se as credenciais estiverem ausentes ou a chamada falhar.
    """
    if not _is_graph_configured():
        return None

    cached = _token_cache.get("app_token")
    if cached:
        expires_at, cached_token = cached
        if time.monotonic() < expires_at:
            return cached_token
        _token_cache.pop("app_token", None)

    return _fetch_token(
        settings.entra_tenant_id,
        settings.entra_client_id,
        settings.entra_client_secret,
        cache_key="app_token",
    )


def _fetch_token(tenant_id: str, client_id: str | None, client_secret: str | None, cache_key: str) -> str | None:
    """Obtém token OAuth2 via client credentials e armazena no cache.

    Repete a chamada em falhas transitórias (rede, timeout, 429 e 5xx) com backoff
    exponencial. Erros definitivos (ex.: 400/401 por credencial inválida) não são repetidos.
    """
    if not client_id or not client_secret:
        return None
    token_url = _TOKEN_URL_TEMPLATE.format(tenant_id=tenant_id)
    timeout = settings.graph_token_timeout_seconds
    attempts = max(1, settings.graph_max_retries)

    for attempt in range(1, attempts + 1):
        retryable = True
        try:
            with httpx.Client(timeout=httpx.Timeout(timeout, connect=min(5.0, timeout))) as c:
                resp = c.post(token_url, data={
                    "grant_type": "client_credentials",
                    "client_id": client_id,
                    "client_secret": client_secret,
                    "scope": _GRAPH_SCOPE,
                })
            if resp.status_code in _RETRYABLE_STATUS:
                raise httpx.HTTPStatusError(
                    f"HTTP {resp.status_code}", request=resp.request, response=resp
                )
            resp.raise_for_status()
            payload = resp.json()
            token = payload.get("access_token")
            if token:
                try:
                    ttl = int(payload.get("expires_in", 0)) - _TOKEN_EXPIRY_MARGIN_SECONDS
                except (TypeError, ValueError):
                    ttl = 0
                ttl = ttl if ttl > 0 else _TOKEN_DEFAULT_TTL_SECONDS
                _token_cache[cache_key] = (time.monotonic() + ttl, token)
            return token
        except httpx.HTTPStatusError as exc:
            retryable = exc.response.status_code in _RETRYABLE_STATUS
            error: Exception = exc
        except httpx.TransportError as exc:
            error = exc
        except Exception as exc:
            logger.warning("graph_service: falha ao obter token: %s", exc)
            return None

        logger.warning(
            "graph_service: falha ao obter token (tentativa %d/%d): %s", attempt, attempts, error
        )
        if not retryable or attempt == attempts:
            return None
        time.sleep(settings.graph_retry_backoff_seconds * (2 ** (attempt - 1)))
    return None


def _invalidate_token_cache() -> None:
    """Limpa o cache de token. Chamado automaticamente em caso de 401."""
    _token_cache.pop("app_token", None)


def _get_user(token: str, path: str, eventual: bool = False) -> dict[str, Any] | None:
    """
    Executa GET no Graph. Trata objeto único e lista paginada.
    eventual=True adiciona ConsistencyLevel: eventual (necessário para alguns $filter).
    """
    headers: dict[str, str] = {"Authorization": f"Bearer {token}"}
    if eventual:
        headers["ConsistencyLevel"] = "eventual"
    try:
        with httpx.Client(timeout=settings.graph_http_timeout_seconds) as c:
            r = c.get(f"{_GRAPH_BASE}{path}", headers=headers)
        if r.status_code == 401:
            logger.warning("graph_service: HTTP 401 em %s; invalidando cache de token", path[:100])
            _invalidate_token_cache()
            return None
        if r.status_code != 200:
            if r.status_code not in (404,):
                logger.warning("graph_service: HTTP %s em %s (response=%s)", r.status_code, path[:100], r.text[:200])
            return None
        data = r.json()
        if "value" in data:
            return data["value"][0] if data["value"] else None
        # Alguns endpoints (ex.: /manager) podem retornar objeto válido sem id.
        if isinstance(data, dict) and data:
            return data
        return None
    except Exception as exc:
        logger.warning("graph_service: excecao em %s: %s", path[:100], exc)
        return None


def _get_bytes(token: str, path: str) -> bytes | None:
    """Executa GET binário no Graph (foto de perfil)."""
    try:
        with httpx.Client(timeout=settings.graph_http_timeout_seconds) as c:
            r = c.get(
                f"{_GRAPH_BASE}{path}",
                headers={"Authorization": f"Bearer {token}", "Accept": "image/*"},
            )
        return r.content if r.status_code == 200 else None
    except Exception as exc:
        logger.warning("graph_service: excecao bytes em %s: %s", path[:80], exc)
        return None


def enrich_graph_profile_by_upn(upn: str, employee_id: str | None = None) -> dict[str, Any]:
    """
    Busca cargo, departamento, gestor e foto do usuário no Microsoft Graph.

    Parâmetros:
      upn         — email corporativo (ex: jefferson.breno.prestserv@petrobras.com.br)
      employee_id — matrícula CAv4 (ex: GCTL) = onPremisesSamAccountName no Entra

    Otimizações:
      - Cache LRU (1h TTL): evita chamadas repetidas ao mesmo usuário.
      - Gestor e foto buscados em paralelo com ThreadPoolExecutor após localizar o usuário.

    Estratégia de lookup (para em quem encontrar primeiro):
      1. UPN direto pelo email
      2. $filter mail eq email
      3. $filter onPremisesSamAccountName eq employee_id  ← estratégia principal Petrobras
      4. $filter startsWith(userPrincipalName, employee_id)  ← fallback

        Retorna dict compatível com sync_user_from_access():
            {job_title, department, employee_id, manager_email, manager_name, manager_job_title, photo_url}

    Nunca lança exceção — retorna dict com valores None em caso de falha.
    O login CAv4 continua funcionando mesmo sem dados de perfil.

    Campos de diagnóstico (não persistem no banco):
      _graph_available: bool — True se o Graph respondeu (token obtido + chamada feita),
                         False se credenciais ausentes, token falhou ou rede indisponível.
                         Permite distinguir "usuário não encontrado" de "Graph indisponível".
    """
    result: dict[str, Any] = {
        "job_title": None,
        "department": None,
        "employee_id": None,  # matrícula CAv4 (onPremicesSamAccountName)
        "login_cav4": None,
        "manager_email": None,
        "manager_name": None,
        "manager_job_title": None,
        "manager_employee_id": None,  # matrícula do gestor (para chamar CAv4)
        "photo_url": None,
        "_graph_available": False,  # será True se conseguirmos falar com o Graph
    }

    # ── Cache hit: retorna imediatamente sem chamar Graph ─────────────────
    cached = _graph_cache_get(upn, employee_id)
    if cached is not None:
        logger.debug("graph_service: cache hit para upn=%s employee_id=%s", upn, employee_id)
        # Garante que _graph_available está presente mesmo em cache hits antigos
        if "_graph_available" not in cached:
            cached["_graph_available"] = bool(cached.get("job_title") or cached.get("department") or cached.get("manager_email"))
        return cached
    # ─────────────────────────────────────────────────────────────────────

    # Resultado com Graph indisponível NUNCA é cacheado: uma falha transitória de rede
    # não pode bloquear o login do usuário pelo TTL inteiro do cache.
    if not _is_graph_configured():
        logger.info("graph_service: ENTRA_* não configurado; enriquecimento desativado")
        return result

    token = _get_app_token()
    if not token:
        logger.warning("graph_service: falha ao obter token para enriquecer perfil")
        return result

    # Token obtido com sucesso → Graph está disponível a partir daqui
    result["_graph_available"] = True

    SEL = "id,displayName,mail,userPrincipalName,jobTitle,department,employeeId,onPremisesSamAccountName"
    user_obj: dict[str, Any] | None = None

    # 1. UPN direto
    user_obj = _get_user(token, f"/users/{upn}?$select={SEL}")

    # 2. $filter mail
    if not user_obj:
        user_obj = _get_user(token, f"/users?$filter=mail eq '{upn}'&$select={SEL}")

    # 3. onPremisesSamAccountName — lookup principal para usuários Petrobras.
    if not user_obj and employee_id:
        user_obj = _get_user(
            token,
            f"/users?$filter=onPremisesSamAccountName eq '{employee_id}'&$select={SEL}&$count=true",
            eventual=True,
        )

    # 4. startsWith UPN — fallback de último recurso
    if not user_obj and employee_id:
        user_obj = _get_user(
            token,
            f"/users?$filter=startsWith(userPrincipalName,'{employee_id}')&$select={SEL}&$count=true",
            eventual=True,
        )

    if not user_obj:
        logger.info("graph_service: usuario nao localizado para upn=%s employee_id=%s", upn, employee_id)
        _graph_cache_set(upn, employee_id, result)
        return result

    user_id = user_obj.get("id")
    result["job_title"]   = user_obj.get("jobTitle")
    result["department"]  = user_obj.get("department")
    login_cav4 = user_obj.get("onPremisesSamAccountName") or user_obj.get("onPremicesSamAccountName")
    result["login_cav4"] = login_cav4
    result["employee_id"] = login_cav4 or user_obj.get("employeeId") or employee_id

    # ── Gestor + Foto em PARALELO (reduz latência em ~50%) ──────────────────
    manager_path = f"/users/{user_id}/manager?$select=id,displayName,mail,jobTitle,department,onPremisesSamAccountName,employeeId"

    def _fetch_manager():
        return _get_user(token, manager_path)

    def _fetch_photo():
        return _get_bytes(token, f"/users/{user_id}/photo/$value")

    with ThreadPoolExecutor(max_workers=2) as executor:
        future_mgr = executor.submit(_fetch_manager)
        future_photo = executor.submit(_fetch_photo)

        try:
            manager = future_mgr.result()
            if manager:
                result["manager_email"] = manager.get("mail")
                result["manager_name"]  = manager.get("displayName")
                result["manager_job_title"] = manager.get("jobTitle")
                result["manager_employee_id"] = (
                    manager.get("onPremisesSamAccountName") or
                    manager.get("onPremicesSamAccountName") or
                    manager.get("employeeId")
                )
        except Exception as exc:
            logger.warning("graph_service: erro ao buscar manager: %s", exc)

        try:
            photo = future_photo.result()
            if photo:
                result["photo_url"] = f"data:image/jpeg;base64,{base64.b64encode(photo).decode()}"
        except Exception as exc:
            logger.warning("graph_service: erro ao buscar photo: %s", exc)
    # ─────────────────────────────────────────────────────────────────────────

    _graph_cache_set(upn, employee_id, result)
    return result


def user_has_direct_reports(
    upn: str,
    employee_id: str | None = None,
) -> bool:
    """
    Retorna True quando o usuário possui subordinados.

    Utilizado para decidir automaticamente
    entre CD_PAPEL_SUPERVISOR e CD_PAPEL_USUARIO.
    """

    if not _is_graph_configured():
        return False

    token = _get_app_token()

    if not token:
        return False

    user_obj = None

    sel = "id"

    user_obj = _get_user(
        token,
        f"/users/{upn}?$select={sel}"
    )

    if not user_obj and employee_id:
        user_obj = _get_user(
            token,
            f"/users?$filter=onPremisesSamAccountName eq '{employee_id}'&$select={sel}&$count=true",
            eventual=True,
        )

    if not user_obj:
        return False

    user_id = user_obj.get("id")

    if not user_id:
        return False

    reports = _get_user(
        token,
        f"/users/{user_id}/directReports?$select=id"
    )

    if not reports:
        return False

    return bool(reports.get("value"))