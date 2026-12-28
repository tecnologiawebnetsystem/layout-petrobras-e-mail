"""
routes_audit.py - Trilha de auditoria consultada pela tela /logs (gestor e monitor).

Endpoints:
- GET /audit/logs - Lista logs de auditoria com filtros e paginacao
"""

from datetime import datetime

from fastapi import APIRouter, Depends, Query, Request
from sqlmodel import Session, select, func

from app.db.session import get_session
from app.models.audit import Audit
from app.models.user import User
from app.utils.authz import get_current_user

router = APIRouter(prefix="/audit", tags=["Audit"])


@router.get("/logs")
def get_audit_logs(
    user_id: int | None = Query(None, alias="user_id"),
    action: str | None = Query(None),
    file_id: int | None = Query(None, alias="file_id"),
    start_date: str | None = Query(None, alias="start_date"),
    end_date: str | None = Query(None, alias="end_date"),
    level: str | None = Query(None),
    page: int = Query(1, ge=1),
    limit: int = Query(50, ge=1, le=1000),
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
    request: Request = None,
):
    """
    Lista logs de auditoria com filtros.
    Disponivel para usuarios internos e supervisores.
    """
    query = select(Audit)
    
    if user_id:
        query = query.where(Audit.user_id == user_id)
    if action:
        query = query.where(Audit.action.ilike(f"%{action}%"))
    if file_id:
        query = query.where(Audit.file_id == file_id)
    if level:
        query = query.where(Audit.level == level)
    if start_date:
        try:
            start_dt = datetime.fromisoformat(start_date.replace('Z', '+00:00'))
            query = query.where(Audit.created_at >= start_dt)
        except ValueError:
            pass
    if end_date:
        try:
            end_dt = datetime.fromisoformat(end_date.replace('Z', '+00:00'))
            query = query.where(Audit.created_at <= end_dt)
        except ValueError:
            pass
    
    # Conta total
    count_query = select(func.count()).select_from(Audit)
    if user_id:
        count_query = count_query.where(Audit.user_id == user_id)
    if action:
        count_query = count_query.where(Audit.action.ilike(f"%{action}%"))
    if file_id:
        count_query = count_query.where(Audit.file_id == file_id)
    if level:
        count_query = count_query.where(Audit.level == level)
    
    total_items = session.exec(count_query).one()
    total_pages = (total_items + limit - 1) // limit if total_items > 0 else 1
    
    # Aplica paginacao
    offset = (page - 1) * limit
    query = query.order_by(Audit.created_at.desc()).offset(offset).limit(limit)
    logs = session.exec(query).all()
    
    result_logs = []
    for log in logs:
        # Busca dados do usuario se existir
        user_data = None
        if log.user_id:
            user = session.get(User, log.user_id)
            if user:
                user_data = {
                    "id": user.id,
                    "name": user.name,
                    "email": user.email,
                    "type": user.type,
                    "employee_id": user.employee_id,
                }
        
        result_logs.append({
            "id": log.id,
            "timestamp": log.created_at.isoformat(),
            "action": log.action,
            "level": log.level,
            "user": user_data,
            "details": {
                "target_id": log.share_id or log.file_id,
                "target_name": None,
                "description": log.detail,
                "ip_address": log.ip_address,
                "metadata": None,
            }
        })
    
    return {
        "logs": result_logs,
        "pagination": {
            "current_page": page,
            "total_pages": total_pages,
            "total_items": total_items,
            "items_per_page": limit,
        }
    }
