"""
Testes de GET /monitor/emails, GET /monitor/emails/{id} e GET /monitor/export/emails.csv
(aba E-mails do Monitor).

Execucao:
    pytest tests/test_monitor_emails.py -v
"""

from __future__ import annotations

import asyncio
import json
import uuid
from datetime import datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from sqlmodel import select

from app.models.audit import Audit
from app.models.email_log import EmailLog, EmailStatus, EmailType
from app.models.restricted_file import RestrictedFile
from app.models.share_file import ShareFile


@pytest.fixture()
def auditor_client(db_engine, usuario_interno):
    import app.db.session as _db_module
    from app.main import app as fastapi_app
    from app.utils.authz import get_current_user

    original_engine = _db_module.engine
    _db_module.engine = db_engine
    object.__setattr__(usuario_interno, "permissions", ["audit:read"])
    fastapi_app.dependency_overrides[get_current_user] = lambda: usuario_interno

    with TestClient(fastapi_app, raise_server_exceptions=True) as c:
        yield c

    fastapi_app.dependency_overrides.clear()
    _db_module.engine = original_engine


def _add_email(session, status: EmailStatus, to_email: str, error: str | None = None) -> None:
    session.add(EmailLog(
        message_id=str(uuid.uuid4()),
        email_type=EmailType.APPROVAL_REQUEST,
        from_email="noreply@petrobras.com.br",
        to_email=to_email,
        subject="Solicitacao de aprovacao",
        status=status,
        error_message=error,
    ))
    session.commit()


def test_lista_apenas_emails_com_falha(auditor_client, session):
    _add_email(session, EmailStatus.SENT, "ok@petrobras.com.br")
    _add_email(
        session, EmailStatus.FAILED, "falha@petrobras.com.br",
        "Timed out connecting to smtp.petrobras.com.br on port 25",
    )

    response = auditor_client.get("/api/v1/monitor/emails?status=failed")

    assert response.status_code == 200
    data = response.json()
    assert data["pagination"]["total_items"] == 1
    assert data["emails"][0]["to_email"] == "falha@petrobras.com.br"
    assert "Timed out" in data["emails"][0]["error_message"]


def test_exporta_csv_de_emails_com_falha(auditor_client, session):
    _add_email(session, EmailStatus.SENT, "ok@petrobras.com.br")
    _add_email(session, EmailStatus.FAILED, "falha@petrobras.com.br", "SMTP timeout")

    response = auditor_client.get("/api/v1/monitor/export/emails.csv?status=failed")

    assert response.status_code == 200
    assert "falha@petrobras.com.br" in response.text
    assert "SMTP timeout" in response.text
    assert "ok@petrobras.com.br" not in response.text


@pytest.mark.parametrize("endpoint", ["/api/v1/monitor/emails", "/api/v1/monitor/export/emails.csv"])
@pytest.mark.parametrize("field", ["start_date", "end_date"])
def test_filtro_de_data_invalida_retorna_erro(auditor_client, endpoint, field):
    response = auditor_client.get(endpoint, params={field: "data-invalida"})

    assert response.status_code == 422


def test_filtro_de_data_final_inclui_ultimo_microssegundo(auditor_client, session):
    session.add(EmailLog(
        message_id=str(uuid.uuid4()),
        email_type=EmailType.SYSTEM,
        from_email="noreply@example.com",
        to_email="fim-do-dia@example.com",
        subject="Teste",
        status=EmailStatus.SENT,
        created_at=datetime(2026, 12, 1, 23, 59, 59, 999999),
    ))
    session.commit()

    response = auditor_client.get(
        "/api/v1/monitor/export/emails.csv", params={"end_date": "2026-12-01"}
    )

    assert response.status_code == 200
    assert "fim-do-dia@example.com" in response.text


def test_detalhe_retorna_mensagem_completa_e_contagem_de_arquivos(
    auditor_client, session, share_ativo, area, usuario_interno
):
    files = []
    for i in range(3):
        rf = RestrictedFile(
            area_id=area.id, name=f"doc{i}.pdf", key_s3=f"k/{i}", size_bytes=10,
            upload_id=usuario_interno.id, expires_at=datetime.now() + timedelta(days=1),
        )
        session.add(rf)
        files.append(rf)
    session.commit()
    session.add(ShareFile(share_id=share_ativo.id, file_id=files[0].id, downloaded=True))
    session.add(ShareFile(share_id=share_ativo.id, file_id=files[1].id))
    # Terceiro arquivo removido pelo supervisor na revisao (ShareFile apagado + auditoria)
    session.add(Audit(action="REMOVER_ARQUIVO_SHARE", user_id=usuario_interno.id, share_id=share_ativo.id))
    email = EmailLog(
        message_id=str(uuid.uuid4()),
        email_type=EmailType.FILE_SHARE,
        from_email="noreply@petrobras.com.br",
        to_email="externo@example.com",
        subject="Arquivos disponiveis para download",
        status=EmailStatus.SENT,
        share_id=share_ativo.id,
        extra_metadata=json.dumps({"body_html": "<p>Corpo completo</p>", "files_approved": 2}),
    )
    session.add(email)
    session.commit()

    response = auditor_client.get(f"/api/v1/monitor/emails/{email.id}")

    assert response.status_code == 200
    data = response.json()
    assert data["body_html"] == "<p>Corpo completo</p>"
    assert data["metadata"] == {"files_approved": 2}
    share = data["share"]
    assert share["files_requested"] == 3
    assert share["files_approved"] == 2
    assert share["files_rejected"] == 1
    assert share["files_downloaded"] == 1


def test_detalhe_email_inexistente_retorna_404(auditor_client):
    assert auditor_client.get("/api/v1/monitor/emails/999999").status_code == 404


def test_log_de_otp_nao_persiste_o_codigo(db_engine, session, monkeypatch):
    import app.db.session as _db_module
    from app.services import email_service

    async def _fake_send(subject, recipients, body):
        return None

    monkeypatch.setattr(_db_module, "engine", db_engine)
    monkeypatch.setattr(email_service, "send_email", _fake_send)

    asyncio.run(email_service.send_otp_email(
        "externo@example.com", "938271", datetime.now() + timedelta(minutes=10)
    ))

    entry = session.exec(select(EmailLog).where(EmailLog.email_type == EmailType.OTP)).one()
    body_html = json.loads(entry.extra_metadata)["body_html"]
    assert "938271" not in body_html
    assert "******" in body_html


def test_log_external_persiste_html_enviado_pelo_graph(auditor_client, session):
    response = auditor_client.post("/api/v1/emails/log-external", json={
        "email_type": "approval_request",
        "to_email": "supervisor@petrobras.com.br",
        "subject": "[Graph/supervisor] Projeto",
        "body_html": "<p>Mensagem completa do Graph</p>",
    })

    assert response.status_code == 200
    entry = session.exec(
        select(EmailLog).where(EmailLog.to_email == "supervisor@petrobras.com.br")
    ).one()
    assert json.loads(entry.extra_metadata)["body_html"] == "<p>Mensagem completa do Graph</p>"


def test_log_external_registra_falha_do_graph_sem_duplicar_retentativa(auditor_client, session):
    payload = {
        "message_id": "graph_falha_retentativa",
        "email_type": "otp",
        "to_email": "externo@example.com",
        "subject": "[Graph/OTP] Codigo",
        "status": "failed",
        "error_message": "Erro ao enviar email: 403 Forbidden",
    }

    first = auditor_client.post("/api/v1/emails/log-external", json=payload)
    retry = auditor_client.post("/api/v1/emails/log-external", json=payload)

    assert first.status_code == 200
    assert retry.status_code == 200
    entry = session.exec(
        select(EmailLog).where(EmailLog.message_id == "graph_falha_retentativa")
    ).one()
    assert entry.status == EmailStatus.FAILED
    assert entry.error_message == "Erro ao enviar email: 403 Forbidden"
    assert entry.sent_at is None
    audits = session.exec(select(Audit).where(Audit.action == "FALHA_ENVIO_EMAIL_GRAPH")).all()
    assert len(audits) == 1
