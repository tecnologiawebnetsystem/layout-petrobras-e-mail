"""
Rotas de autenticacao interna — modo local (dev/test) e refresh de token.

Endpoints exclusivos para quando AUTH_MODE=local:
  POST /auth/internal/signup  — cadastro manual de usuario (apenas local)
  POST /auth/internal/login   — login por email+senha (apenas local)
  POST /auth/internal/logout  — logout

Endpoints compartilhados (dev + producao via interceptor do api-fetch):
  POST /auth/refresh           — renova access token via refresh token (body JSON)

Em producao (AUTH_MODE=cav4) use o fluxo em /auth/cav4/* (OIDC/PKCE).
Todas as acoes geram log de auditoria na tabela 'audit'.
"""

from datetime import datetime, timedelta, UTC
import secrets

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, EmailStr
from sqlmodel import Session, select

from app.db.session import get_session
from app.models.credencial_local import CredentialLocal
from app.models.session_token import SessionToken, TokenType
from app.models.user import User, TypeUser
from app.services.audit_service import log_event
from app.services.auth_service import AuthFacade
from app.services.authorization_service import get_allowed_modules, resolve_permissions
from app.utils.crypto import hash_token
from app.utils.session_jwt import create_session_jwt, decode_app_jwt

# Router principal: endpoints exclusivos do modo local (/auth/internal/*)
router = APIRouter(prefix="/auth/internal", tags=["Auth / Internal"])

# Router auxiliar: endpoint de refresh compartilhado (/auth/refresh)
# Usado pelo interceptor automático de api-fetch.ts ao receber 401.
router_local = APIRouter(prefix="/auth", tags=["Auth / Local"])


# ── Schemas ───────────────────────────────────────────────────────────────────

class LocalSignup(BaseModel):
    email: EmailStr
    name: str
    type: TypeUser
    password: str


class LocalLogin(BaseModel):
    email: EmailStr
    password: str


class RefreshRequest(BaseModel):
    refresh_token: str


# =====================================================
# Auth / Internal — modo local
# =====================================================

@router.post("/signup")
def dev_signup(payload: LocalSignup, session: Session = Depends(get_session), request: Request = None):
    """
    Cadastra um novo usuário interno via modo local (apenas quando AUTH_MODE=local).
    Retorna 403 em produção (AUTH_MODE != local).
    """
    facade = AuthFacade()
    provider = facade.internal_provider()
    if facade.mode != "local":
        raise HTTPException(status_code=403, detail="Signup local indisponivel quando AUTH_MODE != local.")
    user = provider.signup(session, payload.email, payload.name, payload.type, payload.password)
    log_event(
        session=session,
        action="SIGNUP_LOCAL",
        user_id=user.id,
        detail=f"email={payload.email}, type={payload.type}",
        ip=request.client.host if request else None,
        user_agent=request.headers.get("User-Agent") if request else None,
    )
    return {"usuario_id": user.id, "tipo": user.type}


@router.post("/login")
def login(request: Request, session: Session = Depends(get_session), payload: LocalLogin | None = None):
    """
    Autentica um usuário interno (AUTH_MODE=local).
    Retorna JWT com permissions, allowed_modules e dados do manager.
    """
    facade = AuthFacade()
    provider = facade.internal_provider()
    if facade.mode == "local":
        response = provider.login(session, payload.email, payload.password, request=request)
        user = session.exec(select(User).where(User.email == payload.email)).first()
        log_event(
            session=session,
            action="LOGIN_INTERNAL_LOCAL",
            user_id=user.id if user else None,
            detail=f"email={payload.email}, mode=local",
            ip=request.client.host if request else None,
            user_agent=request.headers.get("User-Agent") if request else None,
        )
        return response
    else:
        raise HTTPException(
            status_code=404,
            detail="Login por email/senha indisponivel no modo cav4. Use GET /auth/cav4/login.",
        )


@router.post("/logout")
def logout(request: Request = None, session: Session = Depends(get_session)):
    """Encerra a sessão do usuário interno (modo local)."""
    facade = AuthFacade()
    provider = facade.internal_provider()
    log_event(
        session=session,
        action="LOGOUT_INTERNAL",
        detail=f"mode={facade.mode}",
        ip=request.client.host if request else None,
        user_agent=request.headers.get("User-Agent") if request else None,
    )
    return provider.logout()


# =====================================================
# Auth / Local — refresh de token (interceptor api-fetch)
# =====================================================

@router_local.post("/refresh")
def refresh_token(
    payload: RefreshRequest,
    session: Session = Depends(get_session),
    request: Request = None,
):
    """
    Renova o access token a partir de um refresh token válido (body JSON).

    Usado pelo interceptor automático de api-fetch.ts quando qualquer chamada
    retorna 401, em modo dev/local. Aplica refresh rotation: invalida o token
    antigo e emite um novo par access + refresh.
    """
    token_hash = hash_token(payload.refresh_token)

    token_record = session.exec(
        select(SessionToken).where(
            SessionToken.token_hash == token_hash,
            SessionToken.token_type == TokenType.REFRESH,
            SessionToken.used == False,
            SessionToken.revoked == False,
        )
    ).first()

    if not token_record:
        raise HTTPException(status_code=401, detail="Refresh token invalido")

    expires_at = token_record.expires_at
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=UTC)
    if datetime.now(UTC) > expires_at:
        token_record.used = True
        session.add(token_record)
        session.commit()
        raise HTTPException(status_code=401, detail="Refresh token expirado")

    user = session.get(User, token_record.user_id)
    if not user:
        raise HTTPException(status_code=401, detail="Usuario nao encontrado")
    if not user.status:
        raise HTTPException(status_code=401, detail="Usuario desativado")

    # Rotation: marca token antigo como usado
    token_record.used = True
    session.add(token_record)

    # Novo access token
    access_token = create_session_jwt(
        user_id=user.id,
        email=user.email,
        user_type=user.type,
        is_supervisor=user.is_supervisor,
        expires_minutes=60,
    )

    # Novo refresh token persistido no banco
    new_refresh_token = secrets.token_urlsafe(32)
    session.add(SessionToken(
        user_id=user.id,
        token_hash=hash_token(new_refresh_token),
        token_type=TokenType.REFRESH,
        expires_at=datetime.now(UTC) + timedelta(days=7),
        ip_address=request.client.host if request else None,
        user_agent=(request.headers.get("User-Agent") or "")[:500] if request else None,
        email=user.email,
    ))
    session.commit()

    log_event(
        session=session,
        action="REFRESH_TOKEN",
        user_id=user.id,
        detail=f"email={user.email}",
        ip=request.client.host if request else None,
        user_agent=request.headers.get("User-Agent") if request else None,
    )

    return {
        "access_token": access_token,
        "refresh_token": new_refresh_token,
        "token_type": "bearer",
        "expires_in": 3600,
    }


@router_local.post("/login")
def login_local(
    payload: LocalLogin,
    session: Session = Depends(get_session),
    request: Request = None,
):
    """
    Login por email+senha — alias de /auth/internal/login para compatibilidade
    com testes e interceptores. Acessa CredentialLocal diretamente.
    Retorna JWT com permissions e allowed_modules.
    """
    user = session.exec(select(User).where(User.email == payload.email)).first()
    if not user or not user.status:
        raise HTTPException(status_code=401, detail="Credenciais invalidas")

    credential = session.exec(
        select(CredentialLocal).where(CredentialLocal.user_id == user.id)
    ).first()
    if not credential:
        raise HTTPException(status_code=401, detail="Credenciais invalidas")

    password_ok = credential.verify_password(payload.password)
    session.add(credential)
    session.commit()
    if not password_ok:
        raise HTTPException(status_code=401, detail="Credenciais invalidas")

    user.last_login = datetime.now(UTC)
    session.add(user)
    session.commit()

    display_type = "admin" if user.is_admin else ("supervisor" if user.is_supervisor else str(user.type))
    permissions = resolve_permissions([display_type])
    allowed_modules = get_allowed_modules(permissions)

    access_token = create_session_jwt(
        user_id=user.id,
        email=user.email,
        user_type=user.type,
        is_supervisor=user.is_supervisor,
        is_admin=user.is_admin,
        # Sem permissions no JWT — compatível com routes_auth.py legado.
        # require_permission() lerá permissions=[] e aplicará controle por papel.
        expires_minutes=60,
    )

    refresh_token_value = secrets.token_urlsafe(32)
    session.add(SessionToken(
        user_id=user.id,
        token_hash=hash_token(refresh_token_value),
        token_type=TokenType.REFRESH,
        expires_at=datetime.now(UTC) + timedelta(days=7),
        ip_address=request.client.host if request else None,
        user_agent=(request.headers.get("User-Agent") or "")[:500] if request else None,
        email=user.email,
    ))
    session.commit()

    manager_data = None
    if user.manager_id:
        manager = session.get(User, user.manager_id)
        if manager:
            manager_data = {"id": manager.id, "name": manager.name, "email": manager.email}

    log_event(
        session=session,
        action="LOGIN_LOCAL",
        user_id=user.id,
        detail=f"email={user.email}",
        ip=request.client.host if request else None,
        user_agent=request.headers.get("User-Agent") if request else None,
    )

    return {
        "access_token": access_token,
        "refresh_token": refresh_token_value,
        "token_type": "bearer",
        "expires_in": 3600,
        "permissions": permissions,
        "allowed_modules": allowed_modules,
        "user_id": user.id,
        "email": user.email,
        "name": user.name,
        "is_supervisor": user.is_supervisor,
        "is_admin": user.is_admin,
        "manager": manager_data,
    }


@router_local.post("/logout")
def logout_local(
    session: Session = Depends(get_session),
    request: Request = None,
):
    """
    Logout em modo local — revoga refresh tokens ativos do usuário autenticado.
    Alias de /auth/internal/logout para compatibilidade com testes.
    """
    auth_header = request.headers.get("Authorization") if request else None
    user_id = None

    if auth_header and auth_header.startswith("Bearer "):
        token = auth_header.split(" ")[1]
        try:
            payload_data = decode_app_jwt(token)
            user_id = payload_data.get("user_id")
        except Exception:
            pass

    if user_id:
        active_tokens = session.exec(
            select(SessionToken).where(
                SessionToken.user_id == user_id,
                SessionToken.token_type == TokenType.REFRESH,
                SessionToken.used == False,
                SessionToken.revoked == False,
            )
        ).all()
        for t in active_tokens:
            t.revoked = True
            session.add(t)
        session.commit()

        log_event(
            session=session,
            action="LOGOUT",
            user_id=user_id,
            detail=f"revoked_tokens={len(active_tokens)}",
            ip=request.client.host if request else None,
            user_agent=request.headers.get("User-Agent") if request else None,
        )

    return {"success": True, "message": "Logout realizado com sucesso"}
