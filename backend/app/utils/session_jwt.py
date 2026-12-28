import time
import jwt
from app.core.config import settings

ALGO = "HS256"


def create_app_jwt(claims: dict, expires_minutes: int = 720) -> str:
    """Cria JWT com claims customizados."""
    payload = claims.copy()
    now = int(time.time())
    payload["exp"] = now + expires_minutes * 60
    payload["iat"] = now
    payload["iss"] = "secure-share"
    return jwt.encode(payload, settings.jwt_secret, algorithm=ALGO)


def decode_app_jwt(token: str) -> dict | None:
    """Decodifica JWT e retorna payload ou None se invalido."""
    try:
        return jwt.decode(token, settings.jwt_secret, algorithms=[ALGO])
    except jwt.PyJWTError as e:
        print(f"[ERRO JWT]: {str(e)}")
        return None


def get_session_validity(token: str) -> tuple[int, int] | None:
    """Retorna (id do sujeito, segundos restantes) de um JWT interno valido; None se invalido."""
    claims = decode_app_jwt(token)
    if not claims or claims.get("iss") != "secure-share":
        return None
    subject_id = claims.get("user_id")
    if not subject_id:
        return None
    return int(subject_id), max(0, int(claims.get("exp", 0) - time.time()))


# Alias para compatibilidade com routes_auth.py
def create_session_jwt(
    user_id: int,
    email: str,
    user_type: str,
    is_supervisor: bool = False,
    is_admin: bool = False,
    roles=None,
    permissions=None,
    expires_minutes: int = 60
) -> str:
    """
    Cria JWT de sessao para usuario autenticado.
    O campo 'type' no JWT reflete o papel lógico (supervisor | internal | externo)
    para compatibilidade com o frontend, mesmo que o DB armazene apenas INTERNAL/EXTERNAL.
    """
    type_value = (
        user_type.value
        if hasattr(user_type, "value")
        else str(user_type)
    )
    if is_admin:
        display_type = "auditor"

    elif is_supervisor:
        display_type = "supervisor"

    else:
        display_type = type_value

    claims = {
        "user_id": user_id,
        "email": email,
        "type": display_type,
        "is_supervisor": is_supervisor,
        "is_admin": is_admin,
        "roles": roles or [],
        "permissions": permissions or [],
        "sub": str(user_id),
    }
    return create_app_jwt(claims, expires_minutes)



