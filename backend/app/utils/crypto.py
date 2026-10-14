"""
Módulo centralizado de criptografia e hash.

Funções para:
- Hash de tokens opaque (SHA-256)
- Hash de segredos críticos (PBKDF2-SHA256)
- Verificação segura de hashes
"""

import hashlib
import secrets
from passlib.context import CryptContext

# Contexto PBKDF2-SHA256 para secrets críticos (OTP, senhas)
_pwd_context = CryptContext(
    schemes=["pbkdf2_sha256"],
    deprecated="auto",
    pbkdf2_sha256__default_rounds=260000,  # Padrão OWASP
)


def hash_token(token: str) -> str:
    """
    Gera SHA-256 do token para armazenamento seguro.
    
    Usado para:
    - Tokens opaque (refresh tokens)
    - Tokens de sessão (short-lived)
    
    Não requer salt (tokens já contêm aleatoriedade).
    """
    return hashlib.sha256(token.encode()).hexdigest()


def hash_secret(secret: str) -> str:
    """
    Gera PBKDF2-SHA256 do segredo para armazenamento seguro.
    
    Usado para:
    - Códigos OTP
    - Senhas locais
    - Qualquer credencial crítica
    
    Retorna hash com salt incorporado (formato passlib).
    """
    return _pwd_context.hash(secret)


def verify_secret(secret: str, secret_hash: str) -> bool:
    """
    Verifica segredo contra hash PBKDF2-SHA256.
    
    Usa `secrets.compare_digest` internamente para prevenir timing attacks.
    
    Args:
        secret: Segredo em plaintext (OTP, senha, etc.)
        secret_hash: Hash armazenado (formato passlib)
    
    Returns:
        True se o segredo é válido, False caso contrário
    """
    try:
        return _pwd_context.verify(secret, secret_hash)
    except Exception:
        return False


def hash_password_with_salt(password: str, salt: str) -> str:
    """
    Gera SHA-256 de senha com salt pré-definido.
    
    ⚠️ LEGACY: Usado apenas para compatibilidade com CredentialLocal.
    Novos secrets devem usar `hash_secret()` (PBKDF2).
    
    Args:
        password: Senha em plaintext
        salt: Salt pré-existente
    
    Returns:
        SHA-256 da concatenação salt+password
    """
    return hashlib.sha256(f"{salt}{password}".encode("utf-8")).hexdigest()


def verify_password_with_salt(password: str, salt: str, password_hash: str) -> bool:
    """
    Verifica senha SHA-256+salt contra hash armazenado.
    
    ⚠️ LEGACY: Usado apenas para compatibilidade com CredentialLocal.
    
    Args:
        password: Senha em plaintext
        salt: Salt armazenado
        password_hash: Hash armazenado
    
    Returns:
        True se a senha é válida, False caso contrário
    """
    expected = hash_password_with_salt(password, salt)
    return secrets.compare_digest(expected, password_hash)
