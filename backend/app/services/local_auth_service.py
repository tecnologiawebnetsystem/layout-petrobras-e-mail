# Serviço de Auth Local
from app.utils.crypto import verify_password_with_salt
from datetime import datetime, timedelta, UTC
from sqlmodel import Session, select
from app.models.user import User, TypeUser
from app.models.credencial_local import CredentialLocal


class LocalAuthError(Exception):
    pass


def _get_user_by_email(session: Session, email: str) -> User | None:
    return session.exec(select(User).where(User.email == email)).first()


def dev_signup(session: Session, email: str, name: str, type: TypeUser, password: str) -> User:
    user = _get_user_by_email(session, email)
    if user:
        raise LocalAuthError("Email já cadastrado.")
    user = User(name=name, email=email, type=type, status=True)
    session.add(user)
    session.commit()
    session.refresh(user)
    cred = CredentialLocal(user_id=user.id)
    cred.set_password(password)
    session.add(cred)
    session.commit()
    return user


def dev_set_password(session: Session, email: str, new_password: str) -> None:
    user = _get_user_by_email(session, email)
    if not user:
        raise LocalAuthError("Usuário não encontrado.")
    cred = session.exec(select(CredentialLocal).where(CredentialLocal.user_id == user.id)).first()
    if not cred:
        cred = CredentialLocal(user_id=user.id)
        cred.set_password(new_password)
    else:
        cred.set_password(new_password)
        cred.failed_attempts = 0
        cred.blocked_until = None
    session.add(cred)
    session.commit()


def login(session: Session, email: str, password: str, max_attempts: int = 5, cooldown_minutes: int = 15) -> User:
    user = _get_user_by_email(session, email)
    if not user or user.type != TypeUser.INTERNAL or not user.status:
        raise LocalAuthError("Credenciais inválidas.")
    
    cred = session.exec(select(CredentialLocal).where(CredentialLocal.user_id == user.id)).first()
    if not cred:
        raise LocalAuthError("Credenciais não configuradas.")
    
    if cred.blocked_until and cred.blocked_until.replace(tzinfo=UTC) > datetime.now(UTC):
        raise LocalAuthError(f"Acesso bloqueado até {cred.blocked_until.isoformat()}.")
    
    if not verify_password_with_salt(password, cred.salt, cred.password_hash):
        cred.failed_attempts += 1
        if cred.failed_attempts >= max_attempts:
            cred.blocked_until = datetime.now(UTC) + timedelta(minutes=cooldown_minutes)
        session.add(cred)
        session.commit()
        if cred.blocked_until:
            raise LocalAuthError(f"Tentativas excedidas. Tente após {cred.blocked_until.isoformat()}.")
        else:
            raise LocalAuthError("Credencial inválida.")
    
    # Sucesso: reset de tentativas
    cred.failed_attempts = 0
    cred.blocked_until = None
    user.last_login = datetime.now(UTC)
    session.add(cred)
    session.add(user)
    session.commit()
    return user
