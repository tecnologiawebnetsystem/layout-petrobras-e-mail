# ── Fix IPv6 Happy Eyeballs (deve vir antes de qualquer import de msal/httpx/requests) ──
# Em ambientes AWS/RIC sem rota IPv6, a tentativa de conexão via AAAA trava por ~240-360 s
# antes de cair para IPv4. Forçamos urllib3 e o getaddrinfo (httpx/asyncio) a preferir apenas IPv4.
import socket
import urllib3.util.connection as _urllib3_conn


def _force_urllib3_ipv4() -> None:
    """Força urllib3 a usar apenas IPv4, substituindo getaddrinfo por gethostbyname."""
    if getattr(_urllib3_conn, "_ipv4_forced_scac", False):
        return
    _orig_create_connection = _urllib3_conn.create_connection

    def _create_connection_ipv4(address, *args, **kwargs):
        host, port = address
        return _orig_create_connection((socket.gethostbyname(host), port), *args, **kwargs)

    _urllib3_conn.create_connection = _create_connection_ipv4
    _urllib3_conn._ipv4_forced_scac = True


def _prefer_ipv4_getaddrinfo() -> None:
    """Cobre o que urllib3 não cobre (httpx, asyncio, smtplib): descarta AAAA, exceto se o host só tiver IPv6."""
    if getattr(socket, "_ipv4_preferred_scac", False):
        return
    _orig_getaddrinfo = socket.getaddrinfo

    def _getaddrinfo_ipv4(host, port, family=0, type=0, proto=0, flags=0):
        results = _orig_getaddrinfo(host, port, family, type, proto, flags)
        if family not in (0, socket.AF_UNSPEC):
            return results
        ipv4 = [r for r in results if r[0] == socket.AF_INET]
        return ipv4 or results

    socket.getaddrinfo = _getaddrinfo_ipv4
    socket._ipv4_preferred_scac = True


_force_urllib3_ipv4()
_prefer_ipv4_getaddrinfo()

# ponto de entrada da aplicacao
from contextlib import asynccontextmanager
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from app.core.config import settings
# init_db desabilitado: criação de tabelas gerenciada por repositório externo (deploydb).
# from app.db.init_db import init_db

from fastapi.responses import FileResponse
from pathlib import Path
import re

# Whitelist de segmentos de chave/arquivo aceitos no download local (sem "/", "\" ou "..").
_SAFE_KEY_SEGMENT = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,254}")
# Limites para impedir DoS via range nao validado (loop sobre segmentos da key).
_MAX_KEY_LENGTH = 1024
_MAX_KEY_SEGMENTS = 32

# Rotas existentes
from app.api.v1 import (
    routes_cav4_auth,
    routes_external,
    routes_files,
    routes_internal_auth,
    routes_users,
    routes_areas,
    routes_shares,
    routes_supervisor,
    routes_audit,
    routes_notifications,
    routes_download,
    routes_emails,
    routes_monitor,
    routes_mip_auth,
)

# ── Documentação OpenAPI ─────────────────────────────────────────────────────
# Em produção, /docs e /redoc devem ser desabilitados (docs_url=None).
# Controlado pela variável DEBUG: True = docs habilitado, False = desabilitado.
_docs_url    = "/docs"    if settings.debug else None
_redoc_url   = "/redoc"   if settings.debug else None
_openapi_url = "/openapi.json" if settings.debug else None

@asynccontextmanager
async def lifespan(app: FastAPI):
    """Inicializa recursos na subida e libera na descida do servidor."""
    # init_db() desabilitado: criação de tabelas gerenciada por repositório externo (deploydb).
    # init_db()
    yield

app = FastAPI(
    title="Solução de Compartilhamento Seguro de Arquivos Corporativos - Petrobras",
    description="""
## Solução de Compartilhamento Seguro de Arquivos Corporativos (CSAC)

API RESTful para compartilhamento seguro de arquivos da Petrobras com usuários externos.

### Funcionalidades Principais

- **Autenticação**: Login via CAv4 (OIDC/PKCE) ou credenciais locais (dev)
- **Upload de Arquivos**: Upload seguro com processamento MIP e armazenamento no S3
- **Compartilhamento**: Envio de arquivos para usuários externos com aprovação por supervisor
- **OTP**: Verificação por código único enviado por e-mail
- **Auditoria**: Log completo de todas as ações do sistema

### Fluxo de Compartilhamento

1. Usuário interno autentica via CAv4 (OIDC Authorization Code + PKCE)
2. Faz upload dos arquivos (processamento MIP automático)
3. Cria um compartilhamento com e-mail do destinatário externo
4. Supervisor recebe notificação e aprova ou rejeita a solicitação
5. Destinatário recebe e-mail com link e código OTP
6. Destinatário acessa o portal, valida OTP e baixa os arquivos

### Autenticação

- **CAv4 (OIDC)**: Fluxo corporativo padrão — Authorization Code + PKCE
- **Bearer Token (JWT)**: Emitido internamente após autenticação; válido para todas as rotas internas
- **Cookie de Sessão**: Alternativa ao Bearer token para aplicações web
- **OTP Externo**: Para usuários externos; válido apenas para o share aprovado
    """,
    version="2.0.0",
    contact={
        "name": "Suporte Petrobras",
        "email": "suporte@petrobras.com.br",
    },
    license_info={
        "name": "Proprietary",
    },
    openapi_tags=[
        {"name": "Auth", "description": "Autenticação unificada (login, logout, refresh)"},
        {"name": "Auth / CAv4", "description": "Autenticação corporativa via CAv4 (OIDC + PKCE)"},
        {"name": "Auth Internal", "description": "Autenticação local para desenvolvimento (email+senha)"},
        {"name": "Auth / External", "description": "Autenticação para usuários externos (OTP)"},
        {"name": "Users", "description": "Gerenciamento de usuários e perfil"},
        {"name": "Files", "description": "Upload e gerenciamento de arquivos"},
        {"name": "Shares", "description": "Compartilhamentos de arquivos"},
        {"name": "Supervisor", "description": "Aprovação e gestão de compartilhamentos"},
        {"name": "Notifications", "description": "Notificações do sistema"},
        {"name": "Audit", "description": "Logs de auditoria e métricas"},
        {"name": "Emails", "description": "Envio e histórico de e-mails"},
        {"name": "Download", "description": "Portal de download para usuários externos"},
        {"name": "Areas", "description": "Gerenciamento de áreas/departamentos"},
        {"name": "External", "description": "Endpoints para acesso externo"},
        {"name": "Monitor", "description": "Auditoria global e ações de manutenção (requer audit:read)"},
    ],
    docs_url=_docs_url,
    redoc_url=_redoc_url,
    openapi_url=_openapi_url,
    lifespan=lifespan,
)

# ── CORS ─────────────────────────────────────────────────────────────────────
# ATENÇÃO: allow_origins=["*"] com allow_credentials=True é proibido pelo padrão
# CORS (browsers rejeitam). CORS_ALLOW_ORIGINS aceita origens extras em CSV, sem paths.
_raw_origins = settings.cors_allow_origins
_allow_origins = [o.strip() for o in _raw_origins.split(",") if o.strip()]

# Em desenvolvimento, mantém localhost permitido mesmo com origens extras configuradas.
if settings.debug:
    _allow_origins.extend([
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:8080",
        "http://127.0.0.1:8080",
    ])
elif not _allow_origins:
    import logging as _logging
    _logging.getLogger(__name__).warning(
        "CORS_ALLOW_ORIGINS não configurado. Apenas origens oficiais SCAC serão permitidas."
    )

# Origens confiáveis autorizadas a chamar a API pelo browser.
# CORS_ALLOW_ORIGINS permite acrescentar origens específicas.
_petrobras_origins = [
    "https://scac-dsv.petrobras.com.br",   # Desenvolvimento
    "https://scac-hmg.petrobras.com.br",   # Homologação
    "https://scac-internal-hmg.petrobras.com.br",
    "https://scac-tst.petrobras.com.br",   # Teste
    "https://scac.petrobras.com.br",       # Produção
    "https://fwca-apps.petrobras.com.br",  # Aplicações FWCA
    "https://authz.petrobras.com.br",      # Host do discovery OIDC
]
for _o in _petrobras_origins:
    if _o not in _allow_origins:
        _allow_origins.append(_o)

app.add_middleware(
    CORSMiddleware,
    allow_origins=_allow_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-Forwarded-For", "User-Agent"],
)


# Middleware simples de logging
@app.middleware("http")
async def log_requests(request: Request, call_next):
    print(f"[REQ] {request.method} {request.url.path} from {request.client.host}")
    response = await call_next(request)
    print(f"[RES] {response.status_code} {request.url.path}")
    return response


# Rotas de versionamento (podemos mudar a abordagem de acordo com o projeto)
prefix_v1 = "/api/v1"

# Rotas principais
app.include_router(routes_users.router, prefix=prefix_v1, tags=["Users"])
app.include_router(routes_areas.router, prefix=prefix_v1, tags=["Areas"])
app.include_router(routes_files.router, prefix=prefix_v1, tags=["Files"])
app.include_router(routes_shares.router, prefix=prefix_v1, tags=["Shares"])
app.include_router(routes_supervisor.router, prefix=prefix_v1, tags=["Supervisor"])
app.include_router(routes_audit.router, prefix=prefix_v1, tags=["Audit"])
app.include_router(routes_notifications.router, prefix=prefix_v1, tags=["Notifications"])
app.include_router(routes_download.router, prefix=prefix_v1, tags=["Download"])

# Rotas de autenticacao externa
app.include_router(routes_external.router_auth, prefix=prefix_v1, tags=["Auth / External"])
app.include_router(routes_external.router, prefix=prefix_v1, tags=["External"])

# Rotas de emails
app.include_router(routes_emails.router, prefix=prefix_v1, tags=["Emails"])

# Rotas de Login local (dev) + refresh de token
app.include_router(routes_internal_auth.router_local, prefix=prefix_v1, tags=["Auth / Local"])
app.include_router(routes_internal_auth.router, prefix=prefix_v1, tags=["Auth / Internal"])

# Auth CAv4 (OIDC)
app.include_router(routes_cav4_auth.router, prefix=prefix_v1, tags=["Auth / CAv4"])

# Monitor — auditoria global e ações pontuais de manutenção
app.include_router(routes_monitor.router, prefix=prefix_v1, tags=["Monitor"])

# MIP Auth — Device Code Flow para tokens de usuario (arquivos Confidencial)
app.include_router(routes_mip_auth.router, prefix=prefix_v1, tags=["MIP Auth"])

# Rotas MOCK (sem AWS): integradas com core/aws_utils.py
@app.get("/mock/upload/{key}")
def mock_upload(key: str, expires_in: int = 3600):
    # Aqui você pode simular um upload (ex.: gravar metadados, copiar arquivo local)
    return {"status": "ok", "action": "upload", "key": key, "expires_in": expires_in}


@app.get("/mock/download/{key:path}")
def mock_download(key: str, filename: str = ""):
    """Serve arquivo do disco local (apenas quando STORAGE_PROVIDER=local)."""
    import urllib.parse
    from fastapi import HTTPException

    if settings.storage_provider != "local":
        raise HTTPException(status_code=404, detail="Endpoint disponivel apenas em modo local.")

    # Limita o tamanho da entrada antes de qualquer iteracao (evita DoS por range nao validado).
    if len(key) > _MAX_KEY_LENGTH:
        raise HTTPException(status_code=400, detail="Chave de arquivo invalida.")

    # key pode vir URL-encoded
    decoded_key = urllib.parse.unquote(key)
    # Normaliza separadores (Windows pode gravar \ em chaves antigas)
    decoded_key = decoded_key.replace("\\", "/")

    # Whitelist: apenas segmentos alfanumericos simples, sem caminhos absolutos nem "..".
    segments = [s for s in decoded_key.split("/") if s not in ("", ".")]
    if not segments or len(segments) > _MAX_KEY_SEGMENTS or not all(
        _SAFE_KEY_SEGMENT.fullmatch(s) for s in segments
    ):
        raise HTTPException(status_code=400, detail="Chave de arquivo invalida.")

    base_dir = Path("./storage").resolve()
    file_path = base_dir.joinpath(*segments).resolve()

    # Canonicalizacao: garante que o caminho final permanece dentro de ./storage
    if not file_path.is_relative_to(base_dir):
        raise HTTPException(status_code=400, detail="Chave de arquivo invalida.")

    if not file_path.is_file():
        raise HTTPException(status_code=404, detail="Arquivo nao encontrado.")

    # filename (entrada do usuario) so e aceito se casar com a whitelist; nunca
    # e usado para montar caminhos - serve apenas o Content-Disposition da resposta.
    download_name = file_path.name
    if filename and _SAFE_KEY_SEGMENT.fullmatch(filename):
        download_name = filename

    return FileResponse(path=str(file_path), filename=download_name)

@app.get(prefix_v1)
def version():
    return {"version": "001", "sytem": "active"}

@app.get(f"{prefix_v1}/status")
def version():
    return {"version": "001", "sytem": "active"}


@app.get("/api")
def health():
    return {"status": "ok", "storage": settings.storage_provider}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(
        "app.main:app",
        port=8080,
        reload=True,
        lifespan="off",
    )
