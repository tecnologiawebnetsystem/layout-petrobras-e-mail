from __future__ import annotations

import hashlib
import logging
import secrets
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import RedirectResponse
from pydantic import BaseModel
from sqlmodel import Session, select

from app.core.config import settings
from app.db.session import get_session
from app.models.session_token import SessionToken, TokenType
from app.models.user import User
from app.services.audit_service import log_event
from app.services.auth_service import issue_internal_tokens, resolve_primary_role, sync_user_from_access
from app.services.cav4_auth_service import (
    exchange_code_for_tokens,
    extract_user_login,
    generate_pkce,
    get_authorization_url,
    resolve_roles_from_cav4,
    validate_cav4_id_token,
)
from app.services.graph_service import enrich_graph_profile_by_upn
from app.utils.authz import get_current_user
from app.utils.session_jwt import decode_app_jwt, get_session_validity

from app.services.authorization_service import resolve_permissions, get_allowed_modules
from app.services.cav4_client import cav4_client, Cav4ClientError
from app.services.share_service import has_auto_approve_job_title

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/auth/cav4", tags=["Auth / CAv4"])

_PENDING_AUTH: dict[str, dict[str, str | datetime]] = {}
_PENDING_TTL_MINUTES = 10


class CAv4TokenRequest(BaseModel):
    """Payload do frontend/BFF para concluir o exchange via endpoint de token."""
    code: str
    state: str


def _cleanup_pending_auth() -> None:
    """Remove registros de autenticacao pendentes expirados (state/nonce/verifier)."""
    now = datetime.now()
    expired = [k for k, v in _PENDING_AUTH.items() if v["expires_at"] < now]
    for key in expired:
        _PENDING_AUTH.pop(key, None)


def _assert_cav4_mode() -> None:
    """Bloqueia uso das rotas CAv4 quando AUTH_MODE nao estiver em cav4."""
    if settings.auth_mode != "cav4":
        raise HTTPException(
            status_code=403,
            detail="Autenticacao CAv4 desativada (AUTH_MODE != cav4).",
        )


def _resolve_email(claims: dict, user_login: str) -> str:
    """Resolve email do usuario a partir das claims; usa fallback previsivel por matricula."""
    email = (claims.get("email") or claims.get("preferred_username") or "").strip().lower()
    if email:
        return email
    
    
    fallback_email = f"{user_login}@petrobras.com.br"

    logger.warning(
        "Email não presente no token. Aplicando fallback controlado para login=%s",
        user_login
    )

    return fallback_email



def _build_manager_data(session: Session, user: User) -> dict | None:
    """Monta bloco de gestor para manter compatibilidade com contrato atual do frontend."""
    if not user.manager_id:
        return None
    manager_user = session.get(User, user.manager_id)
    if not manager_user:
        return None
    return {
        "id": manager_user.id,
        "name": manager_user.name,
        "email": manager_user.email,
        "job_title": manager_user.job_title or "",
        "department": manager_user.department or "",
    }


def _complete_cav4_exchange(
    *,
    code: str,
    state: str,
    session: Session,
    request: Request,
) -> dict:
    """Executa fluxo completo de troca de codigo, validacao e emissao de tokens internos.

    Etapas (otimizadas para DMZ, INVESTIGACAO_CAV4_DMZ.md):
    1) valida state + recupera code_verifier/nonce
    2) troca code por tokens no CAv4
    3) valida id_token e extrai user_login
    4) ├─ CAv4 roles (paralelo interno, 3 workers)
       └─ Microsoft Graph (paralelo com roles, cache LRU 1h)
    5) CAv4 resources (após roles — depende do resultado)
    6) sincroniza usuario local e emite JWT interno
    """
    _cleanup_pending_auth()
    pending = _PENDING_AUTH.pop(state, None)

    if not pending:
        raise HTTPException(status_code=401, detail="State invalido ou expirado.")

    code_verifier = str(pending["code_verifier"])
    expected_nonce = str(pending["nonce"])

    token_payload = exchange_code_for_tokens(code=code, code_verifier=code_verifier)

    id_token = token_payload.get("id_token")
    access_token = token_payload.get("access_token")
    if not id_token or not access_token:
        raise HTTPException(status_code=401, detail="Resposta de token do CAv4 incompleta.")

    claims = validate_cav4_id_token(id_token, expected_nonce=expected_nonce)

    user_login = extract_user_login(claims)
    email = _resolve_email(claims, user_login)
    name = (claims.get("name") or user_login).strip()
    if not user_login:
        raise HTTPException(status_code=401, detail="Nao foi possivel extrair user_login.")

    access_info_future: Any = None
    graph_info_future: Any = None

    with ThreadPoolExecutor(max_workers=2) as executor:
        access_info_future = executor.submit(
            resolve_roles_from_cav4, login=user_login, access_token=access_token
        )
        graph_info_future = executor.submit(
            enrich_graph_profile_by_upn, email, employee_id=user_login
        )

        # Aguarda roles primeiro (bloqueante para autorização)
        try:
            access_info = access_info_future.result(timeout=30)
        except HTTPException:
            raise
        except TimeoutError:
            logger.error("TIMEOUT em resolve_roles_from_cav4 (login=%s)", user_login)
            raise HTTPException(
                status_code=503,
                detail="Serviço de autorização CAv4 indisponível (timeout).",
            )
        except Exception as exc:
            logger.exception("Falha inesperada em resolve_roles_from_cav4: %s", exc)
            raise HTTPException(
                status_code=503,
                detail="Serviço de autorização CAv4 indisponível.",
            )

    if not access_info["authorized"]:
        logger.warning("LOGIN_NEGADO: usuario sem papel SCAC login=%s", user_login)
        raise HTTPException(
            status_code=403,
            detail="Acesso negado: usuário sem papel SCAC no CAv4.",
        )

    # Aguarda Graph (já pode ter terminado enquanto roles rodava)
    # Timeout de 20s para evitar travamento; fallback gracioso se ultrapassar
    try:
        graph_info = graph_info_future.result(timeout=20)
    except TimeoutError:
        logger.warning("TIMEOUT em enrich_graph_profile_by_upn (login=%s) — usando fallback", user_login)
        graph_info = {
            "job_title": None,
            "department": None,
            "employee_id": None,
            "login_cav4": None,
            "manager_email": None,
            "manager_name": None,
            "manager_employee_id": None,
            "photo_url": None,
            "_graph_available": False,
        }
    except Exception as exc:
        logger.exception("Falha no enrich_graph_profile_by_upn: %s", exc)
        graph_info = {
            "job_title": None,
            "department": None,
            "employee_id": None,
            "login_cav4": None,
            "manager_email": None,
            "manager_name": None,
            "manager_employee_id": None,
            "photo_url": None,
            "_graph_available": False,
        }
    # ─────────────────────────────────────────────────────────────────────────

    role = access_info["role"]
    all_roles = access_info.get("all_roles") or [role]
    permissions: list[str] = []

    max_attempts = 1
    for attempt in range(max_attempts):
        try:
            permissions = cav4_client.get_user_resources(
                token=access_token,
                user_login=user_login,
            )
            logger.info(
                "PERMISSIONS_VINDAS_CAV4 tentativa=%s role=%s permissions=%s",
                attempt + 1,
                role,
                permissions,
            )
            if not permissions:
                logger.warning(
                    "CAV4_RESOURCES_VAZIO login=%s all_roles=%s — aplicando fallback local",
                    user_login, all_roles,
                )
                permissions = resolve_permissions(all_roles)
            break
        except Cav4ClientError as e:
            logger.warning(
                "Falha ao obter resources do CAV4. Aplicando fallback local. erro=%s",
                str(e)
            )
            permissions = resolve_permissions(all_roles)
            break

    # ── Verificação de Postura de Falha do Graph ───────────────────────────
    if settings.graph_required:
        graph_available = graph_info.get("_graph_available", False)

        if not graph_available:
            # Graph está realmente indisponível (credenciais ausentes, token falhou,
            # ou erro de rede). Bloquear acesso.
            logger.warning(
                "GRAPH_REQUIRED=true mas Graph indisponível para user_login=%s; negando acesso",
                user_login,
            )
            raise HTTPException(
                status_code=503,
                detail="Serviço de enriquecimento de perfil indisponível. Tente novamente em instantes.",
            )

        # Graph disponível mas dados enriquecidos vazios → usuário não encontrado
        has_enriched_data = any([
            graph_info.get("job_title"),
            graph_info.get("department"),
            graph_info.get("manager_email"),
        ])
        if not has_enriched_data:
            logger.warning(
                "GRAPH_REQUIRED=true: Graph disponível mas usuário não localizado (user_login=%s). "
                "Prosseguindo sem dados de perfil enriquecidos — possível usuário novo ou não sincronizado no Entra ID.",
                user_login,
            )
            # Não bloqueia — o usuário pode ser novo no Entra ID.
            # O login prossegue com os dados básicos do CAv4.

    # Garante employee_id mesmo sem Graph
    if not graph_info.get("employee_id"):
        graph_info["employee_id"] = user_login

    user = sync_user_from_access(
        session=session,
        email=email,
        name=name,
        graph_info=graph_info,
        access_info=access_info,
        request_ip=request.client.host if request else None,
        request_ua=request.headers.get("User-Agent") if request else None,
        access_token=access_token,
        user_login=user_login,
    )

    if not user.status:
        raise HTTPException(status_code=403, detail="Usuario desativado.")

    # all_roles já foi resolvido antes do loop de permissions (linha ~160).
    # Mantida apenas a emissão de tokens com os valores já calculados.
    tokens = issue_internal_tokens(session, user, request, roles=all_roles, permissions=permissions)
    manager_data = _build_manager_data(session, user)

    # role vem de access_info (o que o CAv4 retornou AGORA), não do banco.
    # resolve_primary_role(user) usaria user.is_admin do banco, que pode estar
    # desatualizado se o usuário mudou de papel desde o último login.
    role = access_info["role"]

    allowed_modules = get_allowed_modules(permissions)

    log_event(
        session=session,
        action="LOGIN_CAV4",
        user_id=user.id,
        detail=f"email={email}, role={role}, login={user_login}",
        ip=request.client.host if request else None,
        user_agent=request.headers.get("User-Agent") if request else None,
    )

    # Status do Graph (diagnóstico para o frontend/usuário)
    graph_available = graph_info.get("_graph_available", False)
    graph_status = {
        "available": graph_available,
        "message": (
            "Perfil enriquecido com sucesso via Entra ID."
            if graph_available and any([user.department, user.job_title, user.manager])
            else (
                "Perfil básico carregado — dados organizacionais indisponíveis (Entra ID não respondeu)."
                if not graph_available
                else "Perfil carregado — alguns dados organizacionais podem estar incompletos."
            )
        ),
    }

    auto_approve = has_auto_approve_job_title(user)

    return {
        **tokens,
        "user": {
            "id": user.id,
            "name": user.name,
            "email": user.email,
            "role": role,
            "is_supervisor": user.is_supervisor,
            "is_admin": user.is_admin,
            "auto_approve": auto_approve,
            "department": user.department or "",
            "job_title": user.job_title or "",
            "employee_id": user.employee_id or "",
            "photo_url": user.photo_url or "",
            "manager": manager_data,
        },
        # roles exposto explicitamente para o frontend montar o auth-store
        "roles": all_roles,
        "permissions": permissions,
        "allowed_modules": allowed_modules,
        # Diagnóstico: status de enriquecimento do Graph
        "graph_status": graph_status,
    }


@router.get("/login")
def cav4_login() -> RedirectResponse:
    """Inicia login CAv4: gera state/nonce/PKCE e redireciona para authorization endpoint."""
    _assert_cav4_mode()

    _cleanup_pending_auth()

    state = secrets.token_urlsafe(32)
    nonce = secrets.token_urlsafe(32)
    code_verifier, code_challenge = generate_pkce()

    _PENDING_AUTH[state] = {
        "code_verifier": code_verifier,
        "nonce": nonce,
        "expires_at": datetime.now() + timedelta(minutes=_PENDING_TTL_MINUTES),
    }

    auth_url = get_authorization_url(state=state, nonce=nonce, code_challenge=code_challenge)
    return RedirectResponse(auth_url, status_code=302)


@router.get("/callback")
def cav4_callback(
    request: Request,
    code: str = Query(...),
    state: str = Query(...),
    session: Session = Depends(get_session),
):
    """Callback server-side do OIDC: conclui o exchange a partir de code/state recebidos."""
    _assert_cav4_mode()
    return _complete_cav4_exchange(code=code, state=state, session=session, request=request)


@router.post("/token")
def cav4_token_exchange(
    payload: CAv4TokenRequest,
    request: Request,
    session: Session = Depends(get_session),
):
    """Alternativa ao callback GET para BFF: conclui exchange recebendo code/state em JSON."""
    _assert_cav4_mode()
    return _complete_cav4_exchange(
        code=payload.code,
        state=payload.state,
        session=session,
        request=request,
    )


@router.get("/graph-me")
def cav4_graph_me(
    current_user: User = Depends(get_current_user),
):
    """Endpoint de diagnostico do enriquecimento via Graph para o usuario autenticado.

    Uso esperado:
    - suporte operacional e validacao de dados (ex.: cargo da gestora)
    - comparacao entre dados locais (user) e retorno atual do Graph (graph)

    Observacao:
    - nao participa do fluxo principal de autenticacao/sessao
    - nao persiste alteracoes no banco
    """
    _assert_cav4_mode()

    user_login = current_user.login_cav4 or current_user.employee_id or extract_user_login({
        "email": current_user.email,
        "preferred_username": current_user.email,
    })
    graph_info = enrich_graph_profile_by_upn(current_user.email, employee_id=user_login)

    return {
        "user": {
            "id": current_user.id,
            "name": current_user.name,
            "email": current_user.email,
            "login_cav4": current_user.login_cav4 or "",
            "employee_id": current_user.employee_id or "",
            "job_title": current_user.job_title or "",
            "department": current_user.department or "",
        },
        "graph": graph_info,
    }


@router.post("/refresh")
def refresh_token(
    request: Request,
    session: Session = Depends(get_session),
):
    """Renova sessao interna via refresh token e aplica refresh rotation."""
    refresh_value: str | None = request.headers.get("X-Refresh-Token", "") or None

    if not refresh_value:
        raise HTTPException(status_code=401, detail="refresh_token ausente.")

    token_hash = hashlib.sha256(refresh_value.encode()).hexdigest()
    stored = session.exec(
        select(SessionToken).where(
            SessionToken.token_hash == token_hash,
            SessionToken.token_type == TokenType.REFRESH,
        )
    ).first()

    if not stored:
        raise HTTPException(status_code=401, detail="refresh_token invalido.")

    if stored.revoked:
        raise HTTPException(status_code=401, detail="refresh_token revogado.")

    if stored.expires_at < datetime.now():
        raise HTTPException(status_code=401, detail="refresh_token expirado.")

    user = session.get(User, stored.user_id)
    if not user or not user.status:
        raise HTTPException(status_code=403, detail="Usuario inativo.")

    stored.revoked = True
    stored.used = True
    session.add(stored)

    # ── CORREÇÃO: reemitir com roles e permissions ──────────────────────
    role = resolve_primary_role(user)
    roles_list = [role]
    permissions = resolve_permissions(roles_list)
    tokens = issue_internal_tokens(
        session, user, request,
        roles=roles_list,
        permissions=permissions,
    )
    # ───────────────────────────────────────────────────────────────────

    log_event(
        session=session,
        action="REFRESH_CAV4",
        user_id=user.id,
        detail=f"email={user.email}",
        ip=request.client.host if request else None,
        user_agent=request.headers.get("User-Agent") if request else None,
    )

    display_type = role  # já resolvido acima, não precisa recalcular

    return {
        **tokens,
        "user": {
            "id": user.id,
            "name": user.name,
            "email": user.email,
            "role": display_type,
            "is_supervisor": user.is_supervisor,
            "is_admin": user.is_admin,
        },
    }



@router.post("/logout")
def logout(
    request: Request,
    session: Session = Depends(get_session),
):
    """Encerra sessao local revogando refresh tokens ativos do usuario autenticado."""
    auth_header = request.headers.get("Authorization", "")
    if not auth_header.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Token ausente.")

    token = auth_header.split(" ", 1)[1]
    data = decode_app_jwt(token)
    if not data:
        raise HTTPException(status_code=401, detail="Token invalido.")

    user_id = data.get("user_id")
    if not user_id:
        raise HTTPException(status_code=401, detail="Token sem user_id.")

    active_tokens = session.exec(
        select(SessionToken).where(
            SessionToken.user_id == user_id,
            SessionToken.token_type == TokenType.REFRESH,
            SessionToken.revoked == False,
        )
    ).all()
    for item in active_tokens:
        item.revoked = True
        session.add(item)
    session.commit()

    log_event(
        session=session,
        action="LOGOUT_CAV4",
        user_id=user_id,
        detail=f"revoked_tokens={len(active_tokens)}",
        ip=request.client.host if request else None,
        user_agent=request.headers.get("User-Agent") if request else None,
    )

    return {
        "message": "Sessao encerrada com sucesso.",
        "revoked_tokens": len(active_tokens),
    }


@router.get("/session-check")
def session_check(
    request: Request,
    session: Session = Depends(get_session),
):
    """Valida JWT interno vigente e retorna estado de sessao para o frontend."""
    auth_header = request.headers.get("Authorization", "")
    if not auth_header.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Token ausente.")

    validity = get_session_validity(auth_header.split(" ", 1)[1])
    if not validity:
        raise HTTPException(status_code=401, detail="Sessao invalida ou expirada.")

    subject_id, expires_in = validity
    # Consulta apenas o flag de ativo, sem carregar a entidade com dados pessoais.
    is_active = session.exec(select(User.status).where(User.id == subject_id)).first()
    if not is_active:
        raise HTTPException(status_code=401, detail="Usuario invalido ou inativo.")

    return {
        "valid": True,
        "expires_in": expires_in,
    }
