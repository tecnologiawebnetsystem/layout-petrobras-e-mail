"""
Rotas externas — autenticação OTP e operações de download para usuários externos.

Prefixos:
  /auth/external  — request-code, verify-code (OTP público)
  /external       — list-files, ack, logout (requer token externo válido)
"""
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Request, Form
from pydantic import BaseModel, EmailStr
from sqlmodel import Session, select
from app.db.session import get_session
from app.services.auth_service import AuthFacade
from app.services.token_service import (
    get_token_access,
    validate_token_access,
    consume_token,
    deactivate_external_if_no_active_share,
    TokenError,
)
from app.services.s3_service import generate_presigned_download
from app.services.audit_service import log_event
from app.services.share_service import list_share_files
from app.services.email_service import send_otp_email
from app.models.user import User, TypeUser
from app.models.share import ShareStatus
from app.models.share_file import ShareFile
from datetime import datetime, UTC

# ── Routers ──────────────────────────────────────────────────────────────────

router_auth = APIRouter(prefix="/auth/external", tags=["Auth / External"])
router = APIRouter(prefix="/external", tags=["External"])


# ── Schemas ───────────────────────────────────────────────────────────────────

class RequestCode(BaseModel):
    email: EmailStr
    validity_minutes: int = 10


class VerifyCode(BaseModel):
    email: EmailStr
    code: str
    max_attempts: int = 5
    cooldown_minutes: int = 15
    access_valid_hours: int = 24


# =====================================================
# Auth External — OTP público
# =====================================================

@router_auth.post("/request-code")
def request_code(
    payload: RequestCode,
    background_tasks: BackgroundTasks,
    session: Session = Depends(get_session),
    request: Request = None,
):
    """
    O externo informa apenas o e-mail. O backend localiza o share ATIVO e
    envia um código de 6 dígitos por e-mail. Não expõe share_id nem o código.
    """
    facade = AuthFacade()
    try:
        otp, code = facade.external.request_code(
            session=session,
            email=payload.email,
            validity_minutes=payload.validity_minutes,
            meta={
                "ip": request.client.host,
                "ua": request.headers.get("User-Agent"),
            },
        )
        background_tasks.add_task(send_otp_email, payload.email, code, otp.expires_at)
        # Nunca retornar o código na resposta — acesso exclusivo por e-mail
        return {"message": "Código enviado por e-mail.", "expires_at": otp.expires_at.isoformat()}
    except TokenError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router_auth.post("/verify-code")
def verify_code(
    payload: VerifyCode,
    session: Session = Depends(get_session),
    request: Request = None,
):
    """
    Verifica o código OTP informado pelo usuário externo.

    Em caso de sucesso, emite um token de acesso temporário vinculado ao share.
    Limita tentativas (max_attempts) e aplica cooldown após excesso de erros.
    """
    facade = AuthFacade()
    try:
        return facade.external.verify_code(
            session,
            payload.email,
            payload.code,
            payload.max_attempts,
            payload.cooldown_minutes,
            payload.access_valid_hours,
            {"ip": request.client.host, "ua": request.headers.get("User-Agent")},
        )
    except TokenError as e:
        raise HTTPException(status_code=400, detail=str(e))


# =====================================================
# External — operações com token válido
# =====================================================

@router.post("/logout")
def external_logout(
    token: str = Form(...),
    session: Session = Depends(get_session),
    request: Request = None,
):
    """
    Encerra a sessão de um usuário externo.

    Invalida o token de acesso temporário e registra o evento LOGOUT_EXTERNO.
    Retorna 403 se o token for inválido ou inexistente.
    """
    token_obj = get_token_access(session, token)
    if not token_obj:
        raise HTTPException(status_code=403, detail="Token inválido.")

    user_id = token_obj.user_id
    share_id = token_obj.share_id

    # marca como usado para encerrar sessão externa
    consume_token(token_obj, session)

    log_event(
        session=session,
        action="LOGOUT_EXTERNO",
        user_id=user_id,
        share_id=share_id,
        detail="external_logout",
        ip=request.client.host if request else None,
        user_agent=request.headers.get("User-Agent") if request else None,
    )

    # Desativa o usuário externo se não restar nenhum share ativo após o logout
    user = session.get(User, user_id)
    if user:
        deactivate_external_if_no_active_share(
            session,
            user,
            {"ip": request.client.host if request else None, "ua": request.headers.get("User-Agent") if request else None},
        )

    return {"message": "Sessão encerrada"}


@router.get("/list-files")
def list_files(
    token: str = Query(..., description="Token externo"),
    session: Session = Depends(get_session),
    request: Request = None,
):
    """
    Lista os arquivos disponíveis para download vinculados ao token externo.

    Valida o token, verifica que o usuário é EXTERNAL e que o share está ATIVO
    e dentro do prazo. Gera URLs pre-assinadas (300s) para cada arquivo.
    """
    token_obj = get_token_access(session, token)
    if not token_obj:
        raise HTTPException(status_code=403, detail="Token inválido.")

    user = token_obj.user
    if not user or not user.status or user.type != TypeUser.EXTERNAL:
        raise HTTPException(status_code=403, detail="Acesso não autorizado.")

    try:
        validate_token_access(token_obj)
    except TokenError as e:
        raise HTTPException(status_code=403, detail=str(e))

    share = token_obj.share
    if not share or share.status != ShareStatus.ACTIVE or share.expires_at.replace(tzinfo=UTC) <= datetime.now(UTC):
        # Share expirado ou inativo durante navegação: desativa o usuário se
        # não houver outro share ativo para o mesmo e-mail.
        deactivate_external_if_no_active_share(
            session,
            user,
            {"ip": request.client.host if request else None, "ua": request.headers.get("User-Agent") if request else None},
        )
        raise HTTPException(status_code=403, detail="Compartilhamento indisponível ou expirado.")

    log_event(
        session=session,
        action="LISTAR_ARQUIVOS",
        user_id=user.id,
        share_id=share.id,
        ip=request.client.host if request else None,
        user_agent=request.headers.get("User-Agent") if request else None,
        detail=None,
    )

    itens = list_share_files(session, share.id)
    response = []
    for sf in itens:
        url = generate_presigned_download(sf.file.key_s3, expires_in=300, filename=sf.file.name)
        response.append({
            "share_file_id": sf.id,
            "name": sf.file.name,
            "size_bytes": sf.file.size_bytes,
            "downloaded": sf.downloaded,
            "url": url,
            "url_expires_in_seconds": 300,
        })
    return {"files": response, "token_expires_at": token_obj.expires_at}


@router.post("/ack")
def confirm_down(
    token: str,
    share_file_id: int,
    session: Session = Depends(get_session),
    request: Request = None,
):
    """
    Confirma o download de um arquivo específico (acknowledge).

    Marca o ShareFile como downloaded=True. Idempotente: se já foi baixado,
    retorna {status: ok} sem duplicar registros de auditoria.
    """
    token_obj = get_token_access(session, token)
    if not token_obj:
        raise HTTPException(status_code=403, detail="Token inválido.")
    try:
        validate_token_access(token_obj)
    except TokenError as e:
        raise HTTPException(status_code=403, detail=str(e))

    sf = session.exec(
        select(ShareFile).where(
            ShareFile.id == share_file_id,
            ShareFile.share_id == token_obj.share_id,
        )
    ).first()

    if not sf:
        raise HTTPException(status_code=404, detail="Arquivo não pertence ao compartilhamento.")

    if not sf.downloaded:
        sf.downloaded = True
        sf.downloaded_at = datetime.now(UTC)
        session.add(sf)
        session.commit()

        log_event(
            session=session,
            action="ACK_DOWNLOAD",
            user_id=token_obj.user_id,
            share_id=token_obj.share_id,
            file_id=sf.file_id,
            ip=request.client.host if request else None,
            user_agent=request.headers.get("User-Agent") if request else None,
            detail=None,
        )

    return {"status": "ok"}
