from __future__ import annotations

from types import SimpleNamespace

import pytest

from app.core.config import settings
from app.services import cav4_auth_service as svc


def test_generate_pkce_returns_verifier_and_challenge() -> None:
    verifier, challenge = svc.generate_pkce()
    assert verifier
    assert challenge
    assert len(verifier) > 40
    assert len(challenge) > 20


def test_extract_user_login_prefers_user_login_claim() -> None:
    claims = {
        "user_login": "GFZ3",
        "preferred_username": "usuario@petrobras.com.br",
    }
    assert svc.extract_user_login(claims) == "GFZ3"


def test_extract_user_login_fallbacks_to_email_prefix() -> None:
    claims = {"email": "matricula.teste@petrobras.com.br"}
    assert svc.extract_user_login(claims) == "matricula.teste"


def test_get_authorization_url_builds_expected_query(monkeypatch) -> None:
    monkeypatch.setattr(settings, "ca_client_id", "client-123")
    monkeypatch.setattr(settings, "ca_redirect_uri", "http://localhost:8080/api/v1/auth/cav4/callback")
    monkeypatch.setattr(settings, "ca_scopes", "openid profile")
    monkeypatch.setattr(
        svc,
        "get_oidc_config",
        lambda: {"authorization_endpoint": "https://ca.example.com/oauth2/authorize"},
    )

    url = svc.get_authorization_url(
        state="estado",
        nonce="nonce123",
        code_challenge="challenge123",
    )

    assert url.startswith("https://ca.example.com/oauth2/authorize?")
    assert "client_id=client-123" in url
    assert "response_type=code" in url
    assert "scope=openid" in url
    assert "state=estado" in url
    assert "nonce=nonce123" in url
    assert "code_challenge=challenge123" in url


def test_validate_cav4_id_token_success(monkeypatch) -> None:
    monkeypatch.setattr(settings, "ca_client_id", "client-abc")
    monkeypatch.setattr(settings, "ca_jwt_leeway_seconds", 120)
    monkeypatch.setattr(
        svc,
        "get_oidc_config",
        lambda: {"issuer": "https://issuer.example.com"},
    )

    fake_jwks_client = SimpleNamespace(
        get_signing_key_from_jwt=lambda _: SimpleNamespace(key="fake-public-key")
    )
    monkeypatch.setattr(svc, "_get_jwks_client", lambda: fake_jwks_client)

    def _fake_decode(token, key, algorithms, audience, issuer, leeway):
        assert token == "token-valido"
        assert key == "fake-public-key"
        assert algorithms == ["RS256"]
        assert audience == "client-abc"
        assert issuer == "https://issuer.example.com"
        assert leeway == 120
        return {"sub": "123", "aud": audience}

    monkeypatch.setattr(svc.jwt, "decode", _fake_decode)

    claims = svc.validate_cav4_id_token("token-valido")
    assert claims["sub"] == "123"


def test_validate_cav4_id_token_invalid_audience(monkeypatch) -> None:
    monkeypatch.setattr(settings, "ca_client_id", "client-abc")
    monkeypatch.setattr(
        svc,
        "get_oidc_config",
        lambda: {"issuer": "https://issuer.example.com"},
    )

    fake_jwks_client = SimpleNamespace(
        get_signing_key_from_jwt=lambda _: SimpleNamespace(key="fake-public-key")
    )
    monkeypatch.setattr(svc, "_get_jwks_client", lambda: fake_jwks_client)

    def _fake_decode(*_args, **_kwargs):
        raise svc.jwt.InvalidAudienceError("aud invalida")

    monkeypatch.setattr(svc.jwt, "decode", _fake_decode)

    with pytest.raises(Exception) as exc:
        svc.validate_cav4_id_token("token-invalido")

    assert "audience invalida" in str(exc.value).lower()


def test_resolve_roles_from_cav4_retorna_todos_os_papeis(monkeypatch) -> None:
    """Usuário com todos os papéis → all_roles acumulativo, role principal = admin."""
    monkeypatch.setattr(settings, "cav4_admin_role_names",      ["CD_PAPEL_AUDITOR"])
    monkeypatch.setattr(settings, "cav4_supervisor_role_names", ["CD_PAPEL_SUPERVISOR"])
    monkeypatch.setattr(settings, "cav4_internal_role_names",   ["CD_PAPEL_USUARIO"])

    def _fake_check(token, user_login, role_code):
        return True  # todos os papéis ativos

    from app.services import cav4_client as cc
    monkeypatch.setattr(cc.cav4_client, "check_user_has_role", _fake_check)

    result = svc.resolve_roles_from_cav4(login="GCTL", access_token="tok")

    assert result["authorized"] is True
    assert result["role"] == "auditor"
    assert set(result["all_roles"]) == {"auditor", "supervisor", "internal"}
    assert result["is_admin"] is True
    assert result["is_supervisor"] is True
    assert result["source"] == "cav4_direct_check"


def test_resolve_roles_from_cav4_apenas_internal(monkeypatch) -> None:
    """Usuário só com CD_PAPEL_USUARIO → role=internal."""
    monkeypatch.setattr(settings, "cav4_admin_role_names",      ["CD_PAPEL_AUDITOR"])
    monkeypatch.setattr(settings, "cav4_supervisor_role_names", ["CD_PAPEL_SUPERVISOR"])
    monkeypatch.setattr(settings, "cav4_internal_role_names",   ["CD_PAPEL_USUARIO"])

    def _fake_check(token, user_login, role_code):
        return role_code == "CD_PAPEL_USUARIO"

    from app.services import cav4_client as cc
    monkeypatch.setattr(cc.cav4_client, "check_user_has_role", _fake_check)

    result = svc.resolve_roles_from_cav4(login="GCTL", access_token="tok")

    assert result["authorized"] is True
    assert result["role"] == "internal"
    assert result["all_roles"] == ["internal"]
    assert result["is_admin"] is False
    assert result["is_supervisor"] is False


def test_resolve_roles_from_cav4_sem_papel_retorna_nao_autorizado(monkeypatch) -> None:
    """Usuário sem nenhum papel → authorized=False."""
    monkeypatch.setattr(settings, "cav4_admin_role_names",      ["CD_PAPEL_AUDITOR"])
    monkeypatch.setattr(settings, "cav4_supervisor_role_names", ["CD_PAPEL_SUPERVISOR"])
    monkeypatch.setattr(settings, "cav4_internal_role_names",   ["CD_PAPEL_USUARIO"])

    from app.services import cav4_client as cc
    monkeypatch.setattr(cc.cav4_client, "check_user_has_role", lambda **kw: False)

    result = svc.resolve_roles_from_cav4(login="GCTL", access_token="tok")

    assert result["authorized"] is False
    assert result["role"] is None
    assert result["all_roles"] == []


def test_resolve_roles_from_cav4_falha_parcial_segue_com_confirmados(monkeypatch) -> None:
    """Falha de infra em CD_PAPEL_AUDITOR não impede confirmação dos outros papéis."""
    from app.services.cav4_client import Cav4ClientError
    monkeypatch.setattr(settings, "cav4_admin_role_names",      ["CD_PAPEL_AUDITOR"])
    monkeypatch.setattr(settings, "cav4_supervisor_role_names", ["CD_PAPEL_SUPERVISOR"])
    monkeypatch.setattr(settings, "cav4_internal_role_names",   ["CD_PAPEL_USUARIO"])

    def _fake_check(token, user_login, role_code):
        if role_code == "CD_PAPEL_AUDITOR":
            raise Cav4ClientError("timeout")
        return True

    from app.services import cav4_client as cc
    monkeypatch.setattr(cc.cav4_client, "check_user_has_role", _fake_check)

    result = svc.resolve_roles_from_cav4(login="GCTL", access_token="tok")

    assert result["authorized"] is True
    assert "auditor" not in result["all_roles"]
    assert "supervisor" in result["all_roles"]
    assert "internal" in result["all_roles"]


def test_resolve_roles_from_cav4_todas_falhas_levanta_503(monkeypatch) -> None:
    """Todas as verificações falham por infra → HTTPException 503."""
    import pytest
    from fastapi import HTTPException
    from app.services.cav4_client import Cav4ClientError
    monkeypatch.setattr(settings, "cav4_admin_role_names",      ["CD_PAPEL_AUDITOR"])
    monkeypatch.setattr(settings, "cav4_supervisor_role_names", ["CD_PAPEL_SUPERVISOR"])
    monkeypatch.setattr(settings, "cav4_internal_role_names",   ["CD_PAPEL_USUARIO"])

    from app.services import cav4_client as cc
    monkeypatch.setattr(
        cc.cav4_client,
        "check_user_has_role",
        lambda **kw: (_ for _ in ()).throw(Cav4ClientError("timeout")),
    )

    with pytest.raises(HTTPException) as exc_info:
        svc.resolve_roles_from_cav4(login="GCTL", access_token="tok")

    assert exc_info.value.status_code == 503