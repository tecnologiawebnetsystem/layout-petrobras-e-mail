import json as _json
import os
from typing import List
from urllib.parse import quote_plus as _quote_plus

from pydantic import field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    app_port: int = 8080
    email_provider: str = "smtp_internal"  # ses | smtp_internal
    debug: bool = False
    cors_allow_origins: str = ""

    # Remetente dos e-mails (obrigatório para ses e smtp_internal)
    mail_from: str | None = None

    # SMTP interno Petrobras (smtp_internal provider)
    # Servidor: smtp.petrobras.com.br — porta 25 — sem autenticação — TLS via STARTTLS
    # mail_route: valor do header X-Route para desvio em não-produção.
    #   Ex: TESTE_TIC → redireciona para cc-test_apps_tic@petrobras.com.br
    #   Vazio em produção → entrega normal ao destinatário real.
    # mail_protection: valor do header X-Protecao para criptografia.
    #   Ex: CONFIDENCIAL → Exchange aplica criptografia MIP automaticamente.
    mail_route: str | None = None
    mail_protection: str | None = None

    # Banco - defina por .env; fallback: SQLite local
    database_url: str | None = None

    # Credenciais BD — injetadas pelo ECS Task Definition ou definidas no .env
    # ECS: Task Definition injeta a partir das secrets do Secrets Manager
    # Local: definir todas no .env
    rds_aurora_postgres_host: str | None = None
    rds_aurora_postgres_username: str | None = None
    rds_aurora_postgres_password: str | None = None
    rds_aurora_postgres_dbname: str | None = None
    db_schema: str = "public"

    # Armazenamento: "local" (mock) ou "aws" (S3)
    storage_provider: str = "local"

    # MIP processing no upload via serviço MIP SDK dedicado
    mip_processing_enabled: bool = True
    mip_fail_closed: bool = True
    mip_processing_timeout_seconds: int = 120
    mip_sdk_base_url: str | None = None
    mip_sdk_api_token: str | None = None
    # MIP SDK TLS: False por padrão pois o ALB Petrobras usa CA corporativa
    # (self-signed chain) não reconhecida pelo httpx/Python.
    # Definir MIP_SDK_VERIFY_TLS=true apenas em ambientes com CA pública válida.
    mip_sdk_verify_tls: bool = False

    # OTP e cooldown
    otp_max_attempts: int = 5
    otp_cooldown_minutes: int = 15
    otp_validity_minutes: int = 5

    # ACCESS
    access_valid_hours: int = 24

    # Presigned TTL
    presigned_ttl_seconds_default: int = 300

    # Auth provider
    auth_mode: str = "local"  # 'local' | 'entra' | 'cav4'

    # CAv4 (OIDC + APIs de autorizacao)
    ca_client_id: str | None = None
    ca_client_secret: str | None = None
    ca_redirect_uri: str = "http://localhost:8080/api/v1/auth/cav4/callback"
    # DMZ só suporta scope "openid" — "profile" causa rejeição (INVESTIGACAO_CAV4_DMZ.md §3.1)
    ca_scopes: str = "openid"
    oidc_discovery_url: str | None = None
    ca_api_base_url: str | None = None
    ca_ssl_use_truststore: bool = False
    ca_ssl_cert_file: str | None = None
    ca_ssl_verify: bool = True
    ca_jwt_leeway_seconds: int = 120

    # Mapeamento de roles CAv4 para perfis internos do CSA
    cav4_admin_role_names: List[str] = ["admin"]
    cav4_supervisor_role_names: List[str] = ["supervisor"]
    cav4_internal_role_names: List[str] = ["internal"]

    # Cargos que concedem aprovação automática de compartilhamentos (sem necessidade de supervisor).
    # Comparação case-insensitive e sem acento. Configurável via JSON ou CSV no .env.
    # Exemplo .env: AUTO_APPROVE_JOB_TITLES=["gerente geral","diretor","presidente"]
    auto_approve_job_titles: List[str] = [
        "gerente executivo(a)",
        "ouvidor(a)-geral da petrobras",
        "secretario(a)-geral da petrobras",
        "chefe do gabinete da presidencia",
        "auditor(a)-geral da petrobras",
        "diretor(a)",
        "presidente",
        "corregedor(a)-geral da petrobras",
    ]

    # Nota: Entra ID removido em Fase 3. Usar CAv4 como provider principal.

    # ── Microsoft Graph (opcional, Fase 4) ──────────────────────────────────
    # Credenciais do App Registration com permissoes User.Read.All (e opcionalmente
    # GroupMember.Read.All) para enriquecimento de perfil no login CAv4.
    # Se ausentes, o login CAv4 continua funcionando sem dados organizacionais.
    entra_tenant_id: str | None = None
    entra_client_id: str | None = None
    entra_client_secret: str | None = None
    # App Registration separado usado para operacoes Purview (MIP)
    entra_client_id_purview: str | None = None
    entra_client_secret_purview: str | None = None

    # Client ID publico do app Microsoft "Azure Information Protection Viewer".
    # App de primeira parte, pre-aprovado em tenants AIP/MIP.
    # Configurar via MIP_AIP_VIEWER_CLIENT_ID no .env para sobrescrever sem alterar codigo.
    mip_aip_viewer_client_id: str | None = None

    # Postura de falha do Graph/Entra ID:
    #   False (padrão): Permissivo — login prossegue mesmo sem Graph
    #   True: Restritivo — login bloqueado se Graph indisponível
    graph_required: bool = False

    # Resiliencia das chamadas ao Entra ID/Graph (falhas transitorias de rede, 429 e 5xx).
    # GRAPH_MAX_RETRIES e o total de tentativas na obtencao do token (1 = sem retry).
    graph_token_timeout_seconds: float = 15.0
    graph_http_timeout_seconds: float = 10.0
    graph_max_retries: int = 3
    graph_retry_backoff_seconds: float = 1.0

    # ── Retenção de logs (purge automático) ─────────────────────────────────
    # Número de dias que os registros da tabela `audit` são mantidos.
    # Padrão: 365 dias (1 ano). Use 0 para desabilitar o purge.
    audit_log_retention_days: int = 365

    # Número de dias que os registros da tabela `email_log` são mantidos.
    # Padrão: 90 dias. Use 0 para desabilitar o purge.
    email_log_retention_days: int = 90

    # ── Limite de tamanho de upload ──────────────────────────────────────────
    # Tamanho máximo por arquivo (em bytes). Aplicado no FastAPI antes do S3.
    # 0 = sem limite imposto pelo backend (confia no proxy/S3).
    # Padrão: 500 MB  →  500 * 1024 * 1024 = 524_288_000
    # Para alterar sem re-deploy, defina MAX_UPLOAD_SIZE_BYTES no .env ou na
    # Task Definition/Parameter Store.
    # Exemplos:
    #   MAX_UPLOAD_SIZE_BYTES=104857600   →  100 MB
    #   MAX_UPLOAD_SIZE_BYTES=524288000   →  500 MB (padrão)
    #   MAX_UPLOAD_SIZE_BYTES=1073741824  →  1 GB
    #   MAX_UPLOAD_SIZE_BYTES=0           →  sem limite
    max_upload_size_bytes: int = 524_288_000  # 500 MB

    @field_validator(
        "cav4_admin_role_names",
        "cav4_supervisor_role_names",
        "cav4_internal_role_names",
        "auto_approve_job_titles",
        mode="before",
    )
    @classmethod
    def _parse_role_names(cls, v):
        """Aceita lista Python, JSON string ou CSV para nomes de roles."""
        if isinstance(v, str):
            raw = v.strip()
            if not raw:
                return []
            try:
                parsed = _json.loads(raw)
                if isinstance(parsed, list):
                    return [str(i).strip() for i in parsed if str(i).strip()]
            except _json.JSONDecodeError:
                pass
            return [i.strip() for i in raw.split(",") if i.strip()]
        return v

    @model_validator(mode="after")
    def _assemble_database_url(self) -> "Settings":
        """Monta DATABASE_URL completa em 3 cenários:

        Caso 1 – DATABASE_URL já é uma URL completa (contém "://"):
            usa diretamente; credenciais já embutidas.

        Caso 2 – DATABASE_URL é apenas o host (sem "://"):
            monta a URL com rds_aurora_postgres_username/password/dbname.
            Compatibilidade: Parameter Store costumava fornecer só o host.

        Caso 3 – DATABASE_URL ausente, mas rds_aurora_postgres_host presente:
            monta a URL a partir das 4 variáveis RDS.
            Padrão ECS atual: Task Definition injeta cada variável separadamente.
        """
        url = self.database_url or ""

        # Caso 1: URL já completa — nada a fazer
        if url and "://" in url:
            return self

        # Casos 2 e 3: determinar host
        host = url if url else (self.rds_aurora_postgres_host or "")
        user = self.rds_aurora_postgres_username or ""
        pwd = self.rds_aurora_postgres_password or ""
        dbname = self.rds_aurora_postgres_dbname or ""

        if host and user and pwd and dbname:
            assembled = (
                f"postgresql+psycopg://{_quote_plus(user)}:{_quote_plus(pwd)}"
                f"@{host}/{dbname}"
            )
            if self.db_schema:
                assembled += f"?options=-csearch_path%3D{self.db_schema}"
            self.database_url = assembled

        return self

    # Chave de assinatura dos JWTs (obrigatória; gerada automaticamente em dev)
    jwt_secret: str = "dev-secret-local-insecure-change-in-prod"

    # AWS (preparado para prod; vazio no dev por enquanto)
    aws_region: str | None = None
    aws_s3_bucket: str | None = None
    aws_access_key_id: str | None = None
    aws_secret_access_key: str | None = None
    aws_session_token: str | None = None

    # Branding/Links
    app_name: str = "Solução de Compartilhamento de Arquivos Corporativos"
    company_name: str = "Petrobras"
    support_email: str = "suporte@petrobras.com.br"
    frontend_external_portal_url: str = "http://localhost:3000"
    frontend_share_details_url: str = "http://localhost:3000/compartilhamentos/{share_id}"
    frontend_supervisor_url: str = "http://localhost:3000/supervisor"

    model_config = SettingsConfigDict(env_file=".env",
                                      extra="allow")


settings = Settings()

# Injeta credenciais AWS em os.environ para que o boto3 as encontre via
# cadeia de credenciais padrão (os.environ tem prioridade sobre ~/.aws).
# Só aplica quando os valores estão preenchidos (dev local com .env).
# Em produção (ECS), essas variáveis ficam vazias e a IAM Role é usada.

if settings.aws_access_key_id:
    os.environ.setdefault("AWS_ACCESS_KEY_ID", settings.aws_access_key_id)
if settings.aws_secret_access_key:
    os.environ.setdefault("AWS_SECRET_ACCESS_KEY", settings.aws_secret_access_key)
if settings.aws_session_token:
    os.environ.setdefault("AWS_SESSION_TOKEN", settings.aws_session_token)
if settings.aws_region:
    os.environ.setdefault("AWS_DEFAULT_REGION", settings.aws_region)

# Ajuste final do driver (psycopg3) e fallback dev local.
# O validator _assemble_database_url já montou a URL completa quando possível.
_db_url = settings.database_url or "scac.petrobras.com.br"
if _db_url.startswith("postgres://"):
    _db_url = _db_url.replace("postgres://", "postgresql+psycopg://", 1)
elif _db_url.startswith("postgresql://") and "+psycopg" not in _db_url:
    _db_url = _db_url.replace("postgresql://", "postgresql+psycopg://", 1)

settings.database_url = _db_url
