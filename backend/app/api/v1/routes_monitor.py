"""
routes_monitor.py - Monitor (auditoria global e manutencao pontual).

Exige o papel de auditor (permissao audit:read). Inclui tambem as acoes
pontuais de manutencao (cleanup, cache OIDC, diagnostico MIP),
antes em routes_admin.py.

Endpoints:
- GET /monitor/dashboard              - Metricas globais completas
- GET /monitor/users                  - Lista TODOS os usuarios com filtros
- GET /monitor/shares                 - Lista TODOS os compartilhamentos
- GET /monitor/logs                   - Lista TODOS os logs de auditoria
- GET /monitor/emails                 - Lista TODOS os e-mails (email_log), inclusive falhas
- GET /monitor/emails/{id}            - Mensagem completa + resumo do compartilhamento
- GET /monitor/export/{users|shares|logs|emails}.csv - Exportacoes CSV
- GET /monitor/tracking/by-email      - Rastreamento completo por email
- GET /monitor/tracking/{id}          - Rastreamento completo por ID
- GET /monitor/actions                - Tipos de acao distintos nos logs
- GET /monitor/log-users              - Usuarios distintos presentes nos logs
- GET /monitor/mip-diagnostico        - Diagnostico da integracao MIP SDK
- POST /monitor/run-cleanup           - Executa o job de ciclo de vida
- POST /monitor/cache/clear-oidc      - Invalida o cache OIDC/JWKS
"""

import json
import logging
import sys
from datetime import datetime, timedelta

logger = logging.getLogger(__name__)
from pathlib import Path
from typing import Optional

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel
from sqlmodel import Session, select, func, or_

from app.core.config import settings
from app.db.session import get_session
from app.models.user import User, TypeUser
from app.models.share import Share, ShareStatus
from app.models.share_file import ShareFile
from app.models.restricted_file import RestrictedFile
from app.models.audit import Audit as AuditLog
from app.models.email_log import EmailLog, EmailStatus, EmailType
from app.utils.authz import require_auditor
from app.utils.csv_export import build_csv_response, parse_columns, EXPORT_MAX_ROWS
from app.services.audit_service import log_event
from app.services.cav4_auth_service import clear_oidc_cache
from app.services.task_service import run_cleanup_job

router = APIRouter(prefix="/monitor", tags=["Monitor"])

# ---------------------------------------------------------------------------
# GET /monitor/dashboard - Metricas globais completas
# ---------------------------------------------------------------------------

@router.get("/dashboard")
def monitor_dashboard(
    session: Session = Depends(get_session),
    user: User = Depends(require_auditor),
    request: Request = None,
):
    """
    Retorna metricas globais do sistema inteiro.
    Inclui: total de usuarios, shares, arquivos, downloads, storage usado.
    """
    total_users = session.exec(select(func.count()).select_from(User)).one()
    internal_users = session.exec(
        select(func.count()).select_from(User).where(User.type == TypeUser.INTERNAL)
    ).one()
    external_users = session.exec(
        select(func.count()).select_from(User).where(User.type == TypeUser.EXTERNAL)
    ).one()
    supervisors = session.exec(
        select(func.count()).select_from(User).where(User.is_supervisor == True)
    ).one()
    admins = session.exec(
        select(func.count()).select_from(User).where(User.is_admin == True)
    ).one()
    active_users = session.exec(
        select(func.count()).select_from(User).where(User.status == True)
    ).one()

    total_shares = session.exec(select(func.count()).select_from(Share)).one()
    pending_shares = session.exec(
        select(func.count()).select_from(Share).where(Share.status == ShareStatus.PENDING)
    ).one()
    approved_shares = session.exec(
        select(func.count()).select_from(Share).where(Share.status == ShareStatus.APPROVED)
    ).one()
    active_shares = session.exec(
        select(func.count()).select_from(Share).where(Share.status == ShareStatus.ACTIVE)
    ).one()
    rejected_shares = session.exec(
        select(func.count()).select_from(Share).where(Share.status == ShareStatus.REJECTED)
    ).one()
    expired_shares = session.exec(
        select(func.count()).select_from(Share).where(Share.status == ShareStatus.EXPIRED)
    ).one()

    total_files = session.exec(select(func.count()).select_from(RestrictedFile)).one()
    total_storage_bytes = session.exec(
        select(func.sum(RestrictedFile.size_bytes)).select_from(RestrictedFile)
    ).one() or 0

    total_logs = session.exec(select(func.count()).select_from(AuditLog)).one()
    week_ago = datetime.now() - timedelta(days=7)
    logs_last_week = session.exec(
        select(func.count()).select_from(AuditLog).where(AuditLog.created_at >= week_ago)
    ).one()

    total_emails = session.exec(select(func.count()).select_from(EmailLog)).one()

    log_event(
        session=session,
        action="ADMIN_VIEW_DASHBOARD",
        user_id=user.id,
        detail="Visualizou dashboard global",
        ip=request.client.host if request else None,
        user_agent=request.headers.get("User-Agent") if request else None,
    )

    return {
        "users": {
            "total": total_users,
            "internal": internal_users,
            "external": external_users,
            "supervisors": supervisors,
            "admins": admins,
            "active": active_users,
        },
        "shares": {
            "total": total_shares,
            "pending": pending_shares,
            "approved": approved_shares,
            "active": active_shares,
            "rejected": rejected_shares,
            "expired": expired_shares,
        },
        "files": {
            "total": total_files,
            "storage_bytes": total_storage_bytes,
            "storage_mb": round(total_storage_bytes / (1024 * 1024), 2),
        },
        "audit": {
            "total_logs": total_logs,
            "logs_last_7_days": logs_last_week,
        },
        "emails": {
            "total_sent": total_emails,
        },
    }


# ---------------------------------------------------------------------------
# GET /monitor/users - Lista TODOS os usuarios com filtros
# ---------------------------------------------------------------------------

@router.get("/users")
def monitor_list_users(
    search: Optional[str] = Query(None, description="Busca por nome ou email"),
    user_type: Optional[str] = Query(None, description="Filtro: internal, external"),
    status: Optional[bool] = Query(None, description="Filtro por status ativo/inativo"),
    is_supervisor: Optional[bool] = Query(None),
    is_admin: Optional[bool] = Query(None),
    page: int = Query(1, ge=1),
    limit: int = Query(50, ge=1, le=200),
    session: Session = Depends(get_session),
    user: User = Depends(require_auditor),
    request: Request = None,
):
    """Lista TODOS os usuarios do sistema com filtros e paginacao."""
    query = select(User)

    if search:
        query = query.where(
            or_(
                User.name.ilike(f"%{search}%"),
                User.email.ilike(f"%{search}%"),
                User.login_cav4.ilike(f"%{search}%"),
                User.employee_id.ilike(f"%{search}%"),
            )
        )
    if user_type:
        if user_type.lower() == "internal":
            query = query.where(User.type == TypeUser.INTERNAL)
        elif user_type.lower() == "external":
            query = query.where(User.type == TypeUser.EXTERNAL)
    if status is not None:
        query = query.where(User.status == status)
    if is_supervisor is not None:
        query = query.where(User.is_supervisor == is_supervisor)
    if is_admin is not None:
        query = query.where(User.is_admin == is_admin)

    count_query = select(func.count()).select_from(query.subquery())
    total_items = session.exec(count_query).one()
    total_pages = (total_items + limit - 1) // limit if total_items > 0 else 1

    offset = (page - 1) * limit
    query = query.order_by(User.created_at.desc()).offset(offset).limit(limit)
    users = session.exec(query).all()

    log_event(
        session=session,
        action="ADMIN_LIST_USERS",
        user_id=user.id,
        detail=f"page={page}, limit={limit}, total={total_items}",
        ip=request.client.host if request else None,
        user_agent=request.headers.get("User-Agent") if request else None,
    )

    return {
        "users": [
            {
                "id": u.id,
                "name": u.name,
                "email": u.email,
                "type": u.type.value if hasattr(u.type, "value") else str(u.type),
                "department": u.department,
                "job_title": u.job_title,
                "employee_id": u.employee_id,
                "login_cav4": u.login_cav4,
                "manager_id": u.manager_id,
                "is_supervisor": u.is_supervisor,
                "is_admin": u.is_admin,
                "status": u.status,
                "created_at": u.created_at.isoformat() if u.created_at else None,
                "last_login": u.last_login.isoformat() if u.last_login else None,
            }
            for u in users
        ],
        "pagination": {
            "current_page": page,
            "total_pages": total_pages,
            "total_items": total_items,
            "limit": limit,
        },
    }


# ---------------------------------------------------------------------------
# GET /monitor/shares - Lista TODOS os compartilhamentos
# ---------------------------------------------------------------------------

@router.get("/shares")
def monitor_list_shares(
    search: Optional[str] = Query(None, description="Busca por nome ou email destinatario"),
    status: Optional[str] = Query(None, description="Filtro: pending, approved, active, rejected, expired"),
    start_date: Optional[str] = Query(None, description="Data inicio (ISO 8601)"),
    end_date: Optional[str] = Query(None, description="Data fim (ISO 8601)"),
    page: int = Query(1, ge=1),
    limit: int = Query(50, ge=1, le=200),
    session: Session = Depends(get_session),
    user: User = Depends(require_auditor),
    request: Request = None,
):
    """Lista TODOS os compartilhamentos do sistema com filtros e paginacao."""
    query = select(Share)

    if search:
        query = query.where(
            or_(
                Share.name.ilike(f"%{search}%"),
                Share.external_email.ilike(f"%{search}%"),
            )
        )

    status_map = {
        "pending": ShareStatus.PENDING,
        "approved": ShareStatus.APPROVED,
        "active": ShareStatus.ACTIVE,
        "rejected": ShareStatus.REJECTED,
        "expired": ShareStatus.EXPIRED,
        "canceled": ShareStatus.CANCELED,
        "completed": ShareStatus.COMPLETED,
    }
    if status and status.lower() in status_map:
        query = query.where(Share.status == status_map[status.lower()])

    if start_date:
        try:
            sd = datetime.fromisoformat(start_date)
            query = query.where(Share.created_at >= sd)
        except ValueError:
            pass
    if end_date:
        try:
            ed = datetime.fromisoformat(end_date).replace(hour=23, minute=59, second=59)
            query = query.where(Share.created_at <= ed)
        except ValueError:
            pass

    count_query = select(func.count()).select_from(query.subquery())
    total_items = session.exec(count_query).one()
    total_pages = (total_items + limit - 1) // limit if total_items > 0 else 1

    offset = (page - 1) * limit
    query = query.order_by(Share.created_at.desc()).offset(offset).limit(limit)
    shares = session.exec(query).all()

    result = []
    for s in shares:
        creator = session.get(User, s.created_by_id) if s.created_by_id else None
        approver = session.get(User, s.approver_id) if s.approver_id else None
        files_count = session.exec(
            select(func.count()).select_from(ShareFile).where(ShareFile.share_id == s.id)
        ).one()

        result.append({
            "id": s.id,
            "name": s.name,
            "description": s.description,
            "external_email": s.external_email,
            "status": s.status.value if hasattr(s.status, "value") else str(s.status),
            "created_at": s.created_at.isoformat() if s.created_at else None,
            "expires_at": s.expires_at.isoformat() if s.expires_at else None,
            "approved_at": s.approved_at.isoformat() if s.approved_at else None,
            "files_count": files_count,
            "creator": {
                "id": creator.id,
                "name": creator.name,
                "email": creator.email,
            } if creator else None,
            "approver": {
                "id": approver.id,
                "name": approver.name,
                "email": approver.email,
            } if approver else None,
        })

    log_event(
        session=session,
        action="ADMIN_LIST_SHARES",
        user_id=user.id,
        detail=f"page={page}, limit={limit}, total={total_items}",
        ip=request.client.host if request else None,
        user_agent=request.headers.get("User-Agent") if request else None,
    )

    return {
        "shares": result,
        "pagination": {
            "current_page": page,
            "total_pages": total_pages,
            "total_items": total_items,
            "limit": limit,
        },
    }


# ---------------------------------------------------------------------------
# GET /monitor/logs - Lista TODOS os logs de auditoria
# ---------------------------------------------------------------------------

def _parse_log_datetime(value: str, *, end_of_range: bool) -> datetime:
    """Converte um limite ISO 8601 de filtro de logs em datetime naive (horario do servidor).

    Aceita somente data ("2025-01-31"), data/hora local ("2025-01-31T14:30") e
    ISO com fuso ou sufixo Z. Quando ha hora, o limite final fecha o minuto
    inteiro; quando ha somente data, o limite final vai ate o fim do dia.
    """
    text = value.strip().replace("Z", "+00:00")
    try:
        parsed = datetime.fromisoformat(text)
    except ValueError as exc:
        raise HTTPException(
            status_code=422,
            detail="Data/hora invalida. Use o formato ISO 8601 (ex.: 2025-01-31T14:30).",
        ) from exc

    if parsed.tzinfo is not None:
        parsed = parsed.astimezone().replace(tzinfo=None)

    if end_of_range:
        has_time = "T" in text or " " in text
        if has_time:
            parsed = parsed.replace(second=59, microsecond=999999)
        else:
            parsed = parsed.replace(hour=23, minute=59, second=59, microsecond=999999)

    return parsed


def _filter_audit_logs(
    query,
    search: Optional[str],
    action: Optional[str],
    user_id: Optional[int],
    user_term: Optional[str],
    start_date: Optional[str],
    end_date: Optional[str],
):
    """Aplica os filtros de logs; compartilhado entre listagem e exportacao."""
    if search:
        pattern = f"%{search}%"
        query = query.where(
            or_(
                AuditLog.action.ilike(pattern),
                AuditLog.detail.ilike(pattern),
                AuditLog.user_id.in_(
                    select(User.id).where(
                        or_(User.name.ilike(pattern), User.email.ilike(pattern))
                    )
                ),
            )
        )
    if action:
        query = query.where(AuditLog.action == action.upper())
    if user_id:
        query = query.where(AuditLog.user_id == user_id)
    if user_term:
        pattern = f"%{user_term}%"
        query = query.where(
            AuditLog.user_id.in_(
                select(User.id).where(
                    or_(User.name.ilike(pattern), User.email.ilike(pattern))
                )
            )
        )
    if start_date:
        query = query.where(
            AuditLog.created_at >= _parse_log_datetime(start_date, end_of_range=False)
        )
    if end_date:
        query = query.where(
            AuditLog.created_at <= _parse_log_datetime(end_date, end_of_range=True)
        )
    return query


@router.get("/logs")
def monitor_list_logs(
    search: Optional[str] = Query(None, description="Busca por acao, detalhe ou usuario"),
    action: Optional[str] = Query(None, description="Filtro por tipo de acao"),
    user_id: Optional[int] = Query(None, description="Filtro por usuario"),
    user_term: Optional[str] = Query(
        None, alias="user", description="Busca por nome ou email do usuario"
    ),
    start_date: Optional[str] = Query(None, description="Data/hora inicial (ISO 8601)"),
    end_date: Optional[str] = Query(None, description="Data/hora final (ISO 8601)"),
    page: int = Query(1, ge=1),
    limit: int = Query(100, ge=1, le=500),
    session: Session = Depends(get_session),
    user: User = Depends(require_auditor),
    request: Request = None,
):
    """Lista TODOS os logs de auditoria do sistema com filtros e paginacao."""
    query = _filter_audit_logs(
        select(AuditLog), search, action, user_id, user_term, start_date, end_date
    )

    count_query = select(func.count()).select_from(query.subquery())
    total_items = session.exec(count_query).one()
    total_pages = (total_items + limit - 1) // limit if total_items > 0 else 1

    offset = (page - 1) * limit
    query = query.order_by(AuditLog.created_at.desc()).offset(offset).limit(limit)
    logs = session.exec(query).all()

    result = []
    for log in logs:
        log_user = session.get(User, log.user_id) if log.user_id else None
        result.append({
            "id": log.id,
            "action": log.action,
            "detail": log.detail,
            "ip": log.ip_address,  # campo correto: ip_address
            "user_agent": log.user_agent,
            "created_at": log.created_at.isoformat() if log.created_at else None,
            "share_id": log.share_id,
            "user": {
                "id": log_user.id,
                "name": log_user.name,
                "email": log_user.email,
            } if log_user else None,
        })

    log_event(
        session=session,
        action="ADMIN_LIST_LOGS",
        user_id=user.id,
        detail=f"page={page}, limit={limit}, total={total_items}",
        ip=request.client.host if request else None,
        user_agent=request.headers.get("User-Agent") if request else None,
    )

    return {
        "logs": result,
        "pagination": {
            "current_page": page,
            "total_pages": total_pages,
            "total_items": total_items,
            "limit": limit,
        },
    }


# ---------------------------------------------------------------------------
# GET /monitor/export/users.csv - Exporta usuarios em CSV
# ---------------------------------------------------------------------------

# Colunas disponiveis para exportacao de usuarios (chave, rotulo)
USERS_EXPORT_COLUMNS = [
    ("id", "ID"),
    ("name", "Nome"),
    ("email", "Email"),
    ("type", "Tipo"),
    ("department", "Departamento"),
    ("job_title", "Cargo"),
    ("is_supervisor", "Gestor"),
    ("is_admin", "Monitor"),
    ("status", "Ativo"),
    ("created_at", "Criado em"),
    ("last_login", "Ultimo login"),
]


@router.get("/export/users.csv")
def monitor_export_users_csv(
    search: Optional[str] = Query(None),
    user_type: Optional[str] = Query(None),
    status: Optional[bool] = Query(None),
    is_supervisor: Optional[bool] = Query(None),
    is_admin: Optional[bool] = Query(None),
    columns: Optional[str] = Query(None, description="Colunas separadas por virgula"),
    session: Session = Depends(get_session),
    user: User = Depends(require_auditor),
    request: Request = None,
):
    """Exporta TODOS os usuarios (respeitando filtros) como CSV."""
    query = select(User)

    if search:
        query = query.where(
            or_(
                User.name.ilike(f"%{search}%"),
                User.email.ilike(f"%{search}%"),
            )
        )
    if user_type:
        if user_type.lower() == "internal":
            query = query.where(User.type == TypeUser.INTERNAL)
        elif user_type.lower() == "external":
            query = query.where(User.type == TypeUser.EXTERNAL)
    if status is not None:
        query = query.where(User.status == status)
    if is_supervisor is not None:
        query = query.where(User.is_supervisor == is_supervisor)
    if is_admin is not None:
        query = query.where(User.is_admin == is_admin)

    query = query.order_by(User.created_at.desc()).limit(EXPORT_MAX_ROWS)
    users = session.exec(query).all()

    rows = [
        {
            "id": u.id,
            "name": u.name,
            "email": u.email,
            "type": "Interno" if (u.type == TypeUser.INTERNAL) else "Externo",
            "department": u.department,
            "job_title": u.job_title,
            "is_supervisor": u.is_supervisor,
            "is_admin": u.is_admin,
            "status": u.status,
            "created_at": u.created_at,
            "last_login": u.last_login,
        }
        for u in users
    ]

    log_event(
        session=session,
        action="ADMIN_EXPORT_USERS_CSV",
        user_id=user.id,
        detail=f"total={len(rows)}",
        ip=request.client.host if request else None,
        user_agent=request.headers.get("User-Agent") if request else None,
    )

    return build_csv_response(
        rows, USERS_EXPORT_COLUMNS, "usuarios.csv", parse_columns(columns)
    )


# ---------------------------------------------------------------------------
# GET /monitor/export/shares.csv - Exporta compartilhamentos em CSV
# ---------------------------------------------------------------------------

SHARES_EXPORT_COLUMNS = [
    ("id", "ID"),
    ("name", "Nome"),
    ("description", "Descricao"),
    ("external_email", "Destinatario"),
    ("status", "Status"),
    ("files_count", "Qtd. Arquivos"),
    ("creator_name", "Criado por"),
    ("creator_email", "Email do criador"),
    ("approver_name", "Aprovado por"),
    ("approver_email", "Email do aprovador"),
    ("created_at", "Criado em"),
    ("approved_at", "Aprovado em"),
    ("expires_at", "Expira em"),
]


@router.get("/export/shares.csv")
def monitor_export_shares_csv(
    search: Optional[str] = Query(None),
    status: Optional[str] = Query(None),
    start_date: Optional[str] = Query(None),
    end_date: Optional[str] = Query(None),
    columns: Optional[str] = Query(None, description="Colunas separadas por virgula"),
    session: Session = Depends(get_session),
    user: User = Depends(require_auditor),
    request: Request = None,
):
    """Exporta TODOS os compartilhamentos (respeitando filtros) como CSV."""
    query = select(Share)

    if search:
        query = query.where(
            or_(
                Share.name.ilike(f"%{search}%"),
                Share.external_email.ilike(f"%{search}%"),
            )
        )

    status_map = {
        "pending": ShareStatus.PENDING,
        "approved": ShareStatus.APPROVED,
        "active": ShareStatus.ACTIVE,
        "rejected": ShareStatus.REJECTED,
        "expired": ShareStatus.EXPIRED,
        "canceled": ShareStatus.CANCELED,
        "completed": ShareStatus.COMPLETED,
    }
    if status and status.lower() in status_map:
        query = query.where(Share.status == status_map[status.lower()])

    if start_date:
        try:
            sd = datetime.fromisoformat(start_date)
            query = query.where(Share.created_at >= sd)
        except ValueError:
            pass
    if end_date:
        try:
            ed = datetime.fromisoformat(end_date).replace(hour=23, minute=59, second=59)
            query = query.where(Share.created_at <= ed)
        except ValueError:
            pass

    query = query.order_by(Share.created_at.desc()).limit(EXPORT_MAX_ROWS)
    shares = session.exec(query).all()

    rows = []
    for s in shares:
        creator = session.get(User, s.created_by_id) if s.created_by_id else None
        approver = session.get(User, s.approver_id) if s.approver_id else None
        files_count = session.exec(
            select(func.count()).select_from(ShareFile).where(ShareFile.share_id == s.id)
        ).one()
        rows.append({
            "id": s.id,
            "name": s.name,
            "description": s.description,
            "external_email": s.external_email,
            "status": s.status.value if hasattr(s.status, "value") else str(s.status),
            "files_count": files_count,
            "creator_name": creator.name if creator else None,
            "creator_email": creator.email if creator else None,
            "approver_name": approver.name if approver else None,
            "approver_email": approver.email if approver else None,
            "created_at": s.created_at,
            "approved_at": s.approved_at,
            "expires_at": s.expires_at,
        })

    log_event(
        session=session,
        action="ADMIN_EXPORT_SHARES_CSV",
        user_id=user.id,
        detail=f"total={len(rows)}",
        ip=request.client.host if request else None,
        user_agent=request.headers.get("User-Agent") if request else None,
    )

    return build_csv_response(
        rows, SHARES_EXPORT_COLUMNS, "compartilhamentos.csv", parse_columns(columns)
    )


# ---------------------------------------------------------------------------
# GET /monitor/export/logs.csv - Exporta logs de auditoria em CSV
# ---------------------------------------------------------------------------

LOGS_EXPORT_COLUMNS = [
    ("id", "ID"),
    ("action", "Acao"),
    ("detail", "Detalhe"),
    ("user_name", "Usuario"),
    ("user_email", "Email"),
    ("ip", "IP"),
    ("user_agent", "User-Agent"),
    ("share_id", "Share ID"),
    ("created_at", "Data/Hora"),
]


@router.get("/export/logs.csv")
def monitor_export_logs_csv(
    search: Optional[str] = Query(None, description="Busca por acao, detalhe ou usuario"),
    action: Optional[str] = Query(None, description="Filtro por tipo de acao"),
    user_id: Optional[int] = Query(None, description="Filtro por usuario"),
    user_term: Optional[str] = Query(
        None, alias="user", description="Busca por nome ou email do usuario"
    ),
    start_date: Optional[str] = Query(None, description="Data/hora inicial (ISO 8601)"),
    end_date: Optional[str] = Query(None, description="Data/hora final (ISO 8601)"),
    columns: Optional[str] = Query(None, description="Colunas separadas por virgula"),
    session: Session = Depends(get_session),
    user: User = Depends(require_auditor),
    request: Request = None,
):
    """Exporta os logs de auditoria que atendem aos filtros informados como CSV."""
    query = _filter_audit_logs(
        select(AuditLog), search, action, user_id, user_term, start_date, end_date
    )

    query = query.order_by(AuditLog.created_at.desc()).limit(EXPORT_MAX_ROWS)
    logs = session.exec(query).all()

    rows = []
    for log in logs:
        log_user = session.get(User, log.user_id) if log.user_id else None
        rows.append({
            "id": log.id,
            "action": log.action,
            "detail": log.detail,
            "user_name": log_user.name if log_user else None,
            "user_email": log_user.email if log_user else None,
            "ip": log.ip_address,
            "user_agent": log.user_agent,
            "share_id": log.share_id,
            "created_at": log.created_at,
        })

    log_event(
        session=session,
        action="ADMIN_EXPORT_LOGS_CSV",
        user_id=user.id,
        detail=f"total={len(rows)}",
        ip=request.client.host if request else None,
        user_agent=request.headers.get("User-Agent") if request else None,
    )

    return build_csv_response(
        rows, LOGS_EXPORT_COLUMNS, "logs_auditoria.csv", parse_columns(columns)
    )


# ---------------------------------------------------------------------------
# GET /monitor/emails - Lista TODOS os e-mails registrados (email_log)
# ---------------------------------------------------------------------------

def _filter_email_logs(
    query,
    search: Optional[str],
    status: Optional[EmailStatus],
    email_type: Optional[EmailType],
    start_date: Optional[str],
    end_date: Optional[str],
):
    if search:
        query = query.where(
            or_(
                EmailLog.to_email.ilike(f"%{search}%"),
                EmailLog.subject.ilike(f"%{search}%"),
                EmailLog.error_message.ilike(f"%{search}%"),
            )
        )
    if status:
        query = query.where(EmailLog.status == status)
    if email_type:
        query = query.where(EmailLog.email_type == email_type)
    if start_date:
        try:
            query = query.where(EmailLog.created_at >= datetime.fromisoformat(start_date))
        except ValueError as exc:
            raise HTTPException(
                status_code=422, detail="Data inicial invalida. Use o formato ISO 8601."
            ) from exc
    if end_date:
        try:
            ed = datetime.fromisoformat(end_date).replace(
                hour=23, minute=59, second=59, microsecond=999999
            )
            query = query.where(EmailLog.created_at <= ed)
        except ValueError as exc:
            raise HTTPException(
                status_code=422, detail="Data final invalida. Use o formato ISO 8601."
            ) from exc
    return query


@router.get("/emails")
def monitor_list_emails(
    search: Optional[str] = Query(None, description="Busca por destinatario, assunto ou erro"),
    status: Optional[EmailStatus] = Query(None, description="Filtro por status (ex.: failed)"),
    email_type: Optional[EmailType] = Query(None, description="Filtro por tipo de e-mail"),
    start_date: Optional[str] = Query(None),
    end_date: Optional[str] = Query(None),
    page: int = Query(1, ge=1),
    limit: int = Query(50, ge=1, le=500),
    session: Session = Depends(get_session),
    user: User = Depends(require_auditor),
    request: Request = None,
):
    """Lista TODOS os e-mails registrados em email_log com filtros e paginacao."""
    query = _filter_email_logs(
        select(EmailLog), search, status, email_type, start_date, end_date
    )

    count_query = select(func.count()).select_from(query.subquery())
    total_items = session.exec(count_query).one()
    total_pages = (total_items + limit - 1) // limit if total_items > 0 else 1

    offset = (page - 1) * limit
    query = query.order_by(EmailLog.created_at.desc()).offset(offset).limit(limit)
    emails = session.exec(query).all()

    result = []
    for email in emails:
        email_user = session.get(User, email.user_id) if email.user_id else None
        result.append({
            "id": email.id,
            "email_type": email.email_type,
            "status": email.status,
            "from_email": email.from_email,
            "to_email": email.to_email,
            "subject": email.subject,
            "error_message": email.error_message,
            "error_code": email.error_code,
            "share_id": email.share_id,
            "created_at": email.created_at.isoformat() if email.created_at else None,
            "sent_at": email.sent_at.isoformat() if email.sent_at else None,
            "user": {
                "id": email_user.id,
                "name": email_user.name,
                "email": email_user.email,
            } if email_user else None,
        })

    log_event(
        session=session,
        action="MONITOR_LIST_EMAILS",
        user_id=user.id,
        detail=f"page={page}, limit={limit}, status={status.value if status else None}, total={total_items}",
        ip=request.client.host if request else None,
        user_agent=request.headers.get("User-Agent") if request else None,
    )

    return {
        "emails": result,
        "pagination": {
            "current_page": page,
            "total_pages": total_pages,
            "total_items": total_items,
            "limit": limit,
        },
    }


# ---------------------------------------------------------------------------
# GET /monitor/emails/{email_id} - Detalhe completo de um e-mail
# ---------------------------------------------------------------------------

APPROVED_SHARE_STATUSES = {
    ShareStatus.ACTIVE,
    ShareStatus.APPROVED,
    ShareStatus.COMPLETED,
    ShareStatus.EXPIRED,
}


def _parse_email_metadata(raw: Optional[str]) -> dict:
    if not raw:
        return {}
    try:
        data = json.loads(raw)
    except (TypeError, ValueError):
        return {}
    return data if isinstance(data, dict) else {}


def _user_summary(user: Optional[User]) -> Optional[dict]:
    if not user:
        return None
    return {"id": user.id, "name": user.name, "email": user.email}


def _build_email_share_summary(session: Session, share_id: int) -> Optional[dict]:
    """
    Resumo atual do compartilhamento ligado ao e-mail.
    Arquivos removidos pelo supervisor na revisao apagam o ShareFile, mas geram
    o evento REMOVER_ARQUIVO_SHARE; por isso solicitados = vinculados + removidos.
    """
    share = session.get(Share, share_id)
    if not share:
        return None

    files_linked = session.exec(
        select(func.count()).select_from(ShareFile).where(ShareFile.share_id == share_id)
    ).one()
    files_downloaded = session.exec(
        select(func.count()).select_from(ShareFile).where(
            ShareFile.share_id == share_id, ShareFile.downloaded == True  # noqa: E712
        )
    ).one()
    files_removed = session.exec(
        select(func.count()).select_from(AuditLog).where(
            AuditLog.share_id == share_id,
            AuditLog.action == "REMOVER_ARQUIVO_SHARE",
        )
    ).one()
    files_requested = files_linked + files_removed

    if share.status == ShareStatus.REJECTED:
        files_approved: Optional[int] = 0
        files_rejected = files_requested
    elif share.status in APPROVED_SHARE_STATUSES:
        files_approved = files_linked
        files_rejected = files_removed
    else:
        files_approved = None
        files_rejected = files_removed

    return {
        "id": share.id,
        "name": share.name,
        "status": share.status,
        "external_email": share.external_email,
        "created_at": share.created_at.isoformat() if share.created_at else None,
        "approved_at": share.approved_at.isoformat() if share.approved_at else None,
        "rejected_at": share.rejected_at.isoformat() if share.rejected_at else None,
        "expires_at": share.expires_at.isoformat() if share.expires_at else None,
        "rejection_reason": share.rejection_reason,
        "created_by": _user_summary(session.get(User, share.created_by_id)),
        "approver": _user_summary(
            session.get(User, share.approver_id) if share.approver_id else None
        ),
        "files_requested": files_requested,
        "files_approved": files_approved,
        "files_rejected": files_rejected,
        "files_downloaded": files_downloaded,
    }


@router.get("/emails/{email_id}")
def monitor_get_email(
    email_id: int,
    session: Session = Depends(get_session),
    user: User = Depends(require_auditor),
    request: Request = None,
):
    """Retorna o e-mail completo (HTML enviado, metadados e resumo do compartilhamento)."""
    email = session.get(EmailLog, email_id)
    if not email:
        raise HTTPException(status_code=404, detail="E-mail nao encontrado.")

    metadata = _parse_email_metadata(email.extra_metadata)
    body_html = metadata.pop("body_html", None)

    log_event(
        session=session,
        action="MONITOR_VIEW_EMAIL",
        user_id=user.id,
        share_id=email.share_id,
        detail=f"email_id={email.id}",
        ip=request.client.host if request else None,
        user_agent=request.headers.get("User-Agent") if request else None,
    )

    return {
        "id": email.id,
        "message_id": email.message_id,
        "email_type": email.email_type,
        "status": email.status,
        "from_email": email.from_email,
        "to_email": email.to_email,
        "subject": email.subject,
        "body_html": body_html,
        "body_preview": email.body_preview,
        "error_message": email.error_message,
        "error_code": email.error_code,
        "created_at": email.created_at.isoformat() if email.created_at else None,
        "sent_at": email.sent_at.isoformat() if email.sent_at else None,
        "delivered_at": email.delivered_at.isoformat() if email.delivered_at else None,
        "opened_at": email.opened_at.isoformat() if email.opened_at else None,
        "bounced_at": email.bounced_at.isoformat() if email.bounced_at else None,
        "metadata": metadata,
        "user": _user_summary(session.get(User, email.user_id) if email.user_id else None),
        "share": _build_email_share_summary(session, email.share_id) if email.share_id else None,
    }


# ---------------------------------------------------------------------------
# GET /monitor/export/emails.csv - Exporta e-mails em CSV
# ---------------------------------------------------------------------------

EMAILS_EXPORT_COLUMNS = [
    ("id", "ID"),
    ("email_type", "Tipo"),
    ("status", "Status"),
    ("to_email", "Destinatario"),
    ("subject", "Assunto"),
    ("error_code", "Codigo do erro"),
    ("error_message", "Erro"),
    ("user_name", "Usuario"),
    ("user_email", "Email do usuario"),
    ("share_id", "Share ID"),
    ("created_at", "Data/Hora"),
    ("sent_at", "Enviado em"),
]


@router.get("/export/emails.csv")
def monitor_export_emails_csv(
    search: Optional[str] = Query(None),
    status: Optional[EmailStatus] = Query(None),
    email_type: Optional[EmailType] = Query(None),
    start_date: Optional[str] = Query(None),
    end_date: Optional[str] = Query(None),
    columns: Optional[str] = Query(None, description="Colunas separadas por virgula"),
    session: Session = Depends(get_session),
    user: User = Depends(require_auditor),
    request: Request = None,
):
    """Exporta TODOS os e-mails de email_log (respeitando filtros) como CSV."""
    query = _filter_email_logs(
        select(EmailLog), search, status, email_type, start_date, end_date
    )
    query = query.order_by(EmailLog.created_at.desc()).limit(EXPORT_MAX_ROWS)
    emails = session.exec(query).all()

    rows = []
    for email in emails:
        email_user = session.get(User, email.user_id) if email.user_id else None
        rows.append({
            "id": email.id,
            "email_type": email.email_type.value if email.email_type else None,
            "status": email.status.value if email.status else None,
            "to_email": email.to_email,
            "subject": email.subject,
            "error_code": email.error_code,
            "error_message": email.error_message,
            "user_name": email_user.name if email_user else None,
            "user_email": email_user.email if email_user else None,
            "share_id": email.share_id,
            "created_at": email.created_at,
            "sent_at": email.sent_at,
        })

    log_event(
        session=session,
        action="MONITOR_EXPORT_EMAILS_CSV",
        user_id=user.id,
        detail=f"total={len(rows)}",
        ip=request.client.host if request else None,
        user_agent=request.headers.get("User-Agent") if request else None,
    )

    return build_csv_response(
        rows, EMAILS_EXPORT_COLUMNS, "emails.csv", parse_columns(columns)
    )


# ---------------------------------------------------------------------------
# GET /monitor/tracking/by-email - Rastreamento completo por email
# ---------------------------------------------------------------------------

@router.get("/tracking/by-email")
def monitor_tracking_user_by_email(
    email: str = Query(..., description="Email do usuario para rastrear"),
    session: Session = Depends(get_session),
    user: User = Depends(require_auditor),
    request: Request = None,
):
    """Retorna rastreamento completo de um usuario especifico por email."""
    target = session.exec(select(User).where(User.email == email)).first()
    if not target:
        raise HTTPException(status_code=404, detail="Usuario nao encontrado com este email.")
    return _build_tracking_response(session, target, user, request)


# ---------------------------------------------------------------------------
# GET /monitor/tracking/{user_id} - Rastreamento completo por ID
# ---------------------------------------------------------------------------

@router.get("/tracking/{target_user_id}")
def monitor_tracking_user(
    target_user_id: int,
    session: Session = Depends(get_session),
    user: User = Depends(require_auditor),
    request: Request = None,
):
    """Retorna rastreamento completo de um usuario especifico por ID."""
    target = session.get(User, target_user_id)
    if not target:
        raise HTTPException(status_code=404, detail="Usuario nao encontrado.")
    return _build_tracking_response(session, target, user, request)


def _build_tracking_response(
    session: Session,
    target: User,
    requesting_admin: User,
    request: Request,
) -> dict:
    """Monta o payload de rastreamento completo de um usuario."""
    shares_created = session.exec(
        select(Share).where(Share.created_by_id == target.id).order_by(Share.created_at.desc())
    ).all()

    shares_approved = session.exec(
        select(Share).where(Share.approver_id == target.id).order_by(Share.approved_at.desc())
    ).all()

    logs = session.exec(
        select(AuditLog)
        .where(AuditLog.user_id == target.id)
        .order_by(AuditLog.created_at.desc())
        .limit(100)
    ).all()

    files_uploaded = session.exec(
        select(RestrictedFile)
        .where(RestrictedFile.upload_id == target.id)
        .order_by(RestrictedFile.created_at.desc())
    ).all()

    log_event(
        session=session,
        action="ADMIN_TRACKING_USER",
        user_id=requesting_admin.id,
        detail=f"Rastreou usuario email={target.email}",
        ip=request.client.host if request else None,
        user_agent=request.headers.get("User-Agent") if request else None,
    )

    return {
        "user": {
            "id": target.id,
            "name": target.name,
            "email": target.email,
            "type": target.type.value if hasattr(target.type, "value") else str(target.type),
            "department": target.department,
            "job_title": target.job_title,
            "is_supervisor": target.is_supervisor,
            "is_admin": target.is_admin,
            "status": target.status,
            "created_at": target.created_at.isoformat() if target.created_at else None,
            "last_login": target.last_login.isoformat() if target.last_login else None,
            "manager_id": target.manager_id,
        },
        "shares_created": [
            {
                "id": s.id,
                "name": s.name,
                "external_email": s.external_email,
                "status": s.status.value if hasattr(s.status, "value") else str(s.status),
                "created_at": s.created_at.isoformat() if s.created_at else None,
            }
            for s in shares_created
        ],
        "shares_approved": [
            {
                "id": s.id,
                "name": s.name,
                "external_email": s.external_email,
                "status": s.status.value if hasattr(s.status, "value") else str(s.status),
                "approved_at": s.approved_at.isoformat() if s.approved_at else None,
            }
            for s in shares_approved
        ],
        "files_uploaded": [
            {
                "id": f.id,
                "name": f.name,
                "size_bytes": f.size_bytes,
                "mime_type": f.mime_type,
                "created_at": f.created_at.isoformat() if f.created_at else None,
            }
            for f in files_uploaded
        ],
        "recent_logs": [
            {
                "id": log.id,
                "action": log.action,
                "detail": log.detail,
                "created_at": log.created_at.isoformat() if log.created_at else None,
            }
            for log in logs[:50]
        ],
        "stats": {
            "total_shares_created": len(shares_created),
            "total_shares_approved": len(shares_approved),
            "total_files_uploaded": len(files_uploaded),
            "total_logs": len(logs),
        },
    }


# ---------------------------------------------------------------------------
# GET /monitor/actions - Lista de tipos de acao distintos nos logs
# ---------------------------------------------------------------------------

@router.get("/actions")
def monitor_list_actions(
    session: Session = Depends(get_session),
    user: User = Depends(require_auditor),
):
    """Retorna todos os tipos de acao distintos registrados na tabela de auditoria."""
    actions = session.exec(
        select(AuditLog.action).distinct().order_by(AuditLog.action)
    ).all()
    return {"actions": list(actions)}


# ---------------------------------------------------------------------------
# GET /monitor/log-users - Usuarios distintos que possuem logs de auditoria
# ---------------------------------------------------------------------------

@router.get("/log-users")
def monitor_log_users(
    session: Session = Depends(get_session),
    user: User = Depends(require_auditor),
):
    """Retorna os usuarios presentes nos logs de auditoria (opcoes do filtro de usuario)."""
    log_user_ids = select(AuditLog.user_id).where(AuditLog.user_id.is_not(None))
    users = session.exec(
        select(User).where(User.id.in_(log_user_ids)).order_by(User.name)
    ).all()
    return {
        "users": [
            {"id": u.id, "name": u.name, "email": u.email}
            for u in users
        ]
    }


# ---------------------------------------------------------------------------
# GET /monitor/mip-diagnostico - Diagnóstico da integração MIP SDK
# ---------------------------------------------------------------------------

@router.get("/mip-diagnostico")
def monitor_mip_diagnostico(
    user: User = Depends(require_auditor),
):
    """
    Executa uma série de verificações da integração MIP SDK e retorna
    um relatório JSON com o resultado de cada etapa.
    """
    checks: list[dict] = []

    mip_enabled = settings.mip_processing_enabled
    mip_fail_closed = settings.mip_fail_closed
    sdk_base_url = settings.mip_sdk_base_url
    sdk_verify_tls = settings.mip_sdk_verify_tls
    has_sdk_token = bool(settings.mip_sdk_api_token)
    timeout_s = settings.mip_processing_timeout_seconds

    checks.append(
        {
            "check": "settings",
            "ok": True,
            "detail": {
                "mip_processing_enabled": mip_enabled,
                "mip_fail_closed": mip_fail_closed,
                "mip_sdk_base_url": sdk_base_url,
                "mip_sdk_verify_tls": sdk_verify_tls,
                "mip_sdk_api_token_set": has_sdk_token,
                "mip_processing_timeout_seconds": timeout_s,
            },
        }
    )

    if not mip_enabled:
        return {
            "timestamp": datetime.now().isoformat(),
            "summary": "MIP desabilitado (MIP_PROCESSING_ENABLED=false). Nenhuma verificacao adicional necessaria.",
            "checks": checks,
        }

    sdk_config_ok = bool(sdk_base_url)
    checks.append(
        {
            "check": "sdk_configurado",
            "ok": sdk_config_ok,
            "detail": {"mip_sdk_base_url": sdk_base_url},
            "hint": (
                "Defina MIP_SDK_BASE_URL com o endpoint do servico MIP SDK."
                if not sdk_config_ok
                else None
            ),
        }
    )

    if sdk_config_ok:
        health_url = f"{sdk_base_url.rstrip('/')}/health"
        headers = {}
        if settings.mip_sdk_api_token:
            headers["Authorization"] = f"Bearer {settings.mip_sdk_api_token}"
        try:
            health_response = httpx.get(
                health_url,
                headers=headers,
                timeout=10,
                verify=sdk_verify_tls,
            )
            checks.append(
                {
                    "check": "sdk_health",
                    "ok": health_response.status_code < 400,
                    "detail": {
                        "url": health_url,
                        "status_code": health_response.status_code,
                        "body": (health_response.text or "")[:300],
                    },
                    "hint": (
                        "Verifique conectividade de rede e autenticacao entre backend e servico MIP SDK."
                        if health_response.status_code >= 400
                        else None
                    ),
                }
            )
        except httpx.HTTPError as exc:
            checks.append(
                {
                    "check": "sdk_health",
                    "ok": False,
                    "detail": f"Falha ao acessar health do servico MIP SDK: {exc}",
                    "hint": "Verifique DNS, rota de rede, TLS e token do servico MIP SDK.",
                }
            )
    else:
        checks.append(
            {
                "check": "sdk_health",
                "ok": None,
                "detail": "Pulado: MIP_SDK_BASE_URL nao configurado.",
            }
        )

    all_ok = all(c["ok"] is True for c in checks if c.get("ok") is not None)
    failed = [c["check"] for c in checks if c.get("ok") is False]

    return {
        "timestamp": datetime.now().isoformat(),
        "python": sys.version,
        "cwd": str(Path.cwd()),
        "summary": "Tudo OK" if all_ok else f"Falhou em: {failed}",
        "checks": checks,
    }

# ---------------------------------------------------------------------------
# POST /monitor/run-cleanup - Trigger manual do job de ciclo de vida
# ---------------------------------------------------------------------------

@router.post("/run-cleanup")
def trigger_cleanup(
    session: Session = Depends(get_session),
    user: User = Depends(require_auditor),
    request: Request = None,
):
    """
    Executa manualmente as rotinas automáticas de ciclo de vida:
    - Expira shares vencidos e remove arquivos S3
    - Desativa usuários externos/internos/supervisores sem atividade pendente
    - Envia e-mails de notificação de expiração
    - Purga registros antigos de `audit` (retenção: AUDIT_LOG_RETENTION_DAYS, padrão 365 dias)
    - Purga registros antigos de `email_log` (retenção: EMAIL_LOG_RETENTION_DAYS, padrão 90 dias)

    Equivale ao job automático que deve ser configurado externamente (cron/APScheduler).
    """
    result = run_cleanup_job(session)

    log_event(
        session=session,
        action="RUN_CLEANUP_JOB",
        user_id=user.id,
        detail=str(result),
        ip=request.client.host if request else None,
        user_agent=request.headers.get("User-Agent") if request else None,
    )

    return {
        "timestamp": datetime.now().isoformat(),
        "triggered_by": user.email,
        "result": result,
    }

# ---------------------------------------------------------------------------
# POST /monitor/cache/clear-oidc - Invalida o cache OIDC/JWKS
# ---------------------------------------------------------------------------

@router.post("/cache/clear-oidc")
def monitor_clear_oidc_cache(
    user: User = Depends(require_auditor),
    request: Request = None,
    session: Session = Depends(get_session),
):
    """
    Invalida o cache OIDC/JWKS em memória do processo.

    Necessário quando variáveis de ambiente do CAv4 são rotacionadas
    (ex: troca RIC → DMZ) sem restart do processo/container.
    Após a chamada, a próxima requisição de login buscará o discovery
    e as chaves JWKS novamente a partir das variáveis atuais.
    """
    clear_oidc_cache()

    log_event(
        session=session,
        action="CLEAR_OIDC_CACHE",
        user_id=user.id,
        detail="Cache OIDC/JWKS invalidado manualmente via painel monitor",
        ip=request.client.host if request else None,
        user_agent=request.headers.get("User-Agent") if request else None,
    )

    return {
        "timestamp": datetime.now().isoformat(),
        "triggered_by": user.email,
        "detail": "Cache OIDC/JWKS invalidado com sucesso.",
    }


# ---------------------------------------------------------------------------
# POST /monitor/users/{user_id}/force-lookup-manager
# ---------------------------------------------------------------------------

class ForceLookupManagerResponse(BaseModel):
    success: bool
    target_user_id: int
    target_email: str
    graph_available: bool
    manager_linked: Optional[dict] = None
    diagnostic: str


@router.post("/users/{user_id}/force-lookup-manager", response_model=ForceLookupManagerResponse)
def monitor_force_lookup_manager(
    user_id: int,
    user: User = Depends(require_auditor),
    request: Request = None,
    session: Session = Depends(get_session),
):
    """
    Forca a identificacao/vinculacao do gestor de um usuario via Microsoft Graph.

    Uso exclusivo por auditores/monitores para resolver usuarios que estao
    sem manager_id vinculado na base e nao conseguem criar compartilhamentos.
    """
    target_user = session.get(User, user_id)
    if not target_user:
        raise HTTPException(status_code=404, detail="Usuario nao encontrado.")

    from app.services.auth_service import force_lookup_manager

    try:
        result = force_lookup_manager(
            session=session,
            target_user=target_user,
            request_ip=request.client.host if request else None,
            request_ua=request.headers.get("User-Agent") if request else None,
            triggered_by=user,
        )
        return result
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        logger.exception("force_lookup_manager falhou para user_id=%s", user_id)
        raise HTTPException(status_code=500, detail=f"Erro interno: {exc}")
