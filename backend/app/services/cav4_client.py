"""
CAV4 Client - integração com FWCA

Responsável por buscar permissões do usuário no CAV4.
"""

import ssl
from typing import List, Optional
from urllib.parse import quote

import httpx
import truststore

from app.core.config import settings
from app.services.authorization_service import get_allowed_modules
from app.utils.logger import logger


class Cav4ClientError(Exception):
    """Erro de integração com CAV4."""
    pass


class Cav4Client:
    """Cliente para comunicação com API CAV4 (FWCA)."""

    def __init__(
        self,
        base_url: Optional[str] = None,
        timeout: float = 10.0,
        ssl_verify: Optional[bool] = None,
    ) -> None:
        self.base_url = base_url or settings.ca_api_base_url
        self.timeout = timeout
        self.ssl_verify = ssl_verify if ssl_verify is not None else settings.ca_ssl_verify

    def get_user_resources(self, token: str, user_login: str) -> List[str]:
        """
        Busca resources (permissões reais) do usuário no CAV4.

        :param token: JWT/Bearer token do usuário.
        :paramrio no CAV4.
        :return: Lista de códigos de resources (ex: ["shares:create", "shares:approve"])
        """

        url = f"{self.base_url}/api/users/{user_login}/resources"

        headers = {
            "Authorization": f"Bearer {token}",
            "Accept": "application/json",
        }

        # SSL corporativo
        if getattr(settings, "ca_ssl_use_truststore", False):
            ssl_context = truststore.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
            transport = httpx.HTTPTransport(verify=ssl_context)
        else:
            transport = httpx.HTTPTransport(verify=self.ssl_verify)

        with httpx.Client(
            transport=transport,
            timeout=self.timeout,
        ) as client:
            try:
                response = client.get(url, headers=headers)

                if response.status_code != 200:
                    raise Cav4ClientError(
                        f"Erro ao buscar resources no CAV4: {response.status_code} - {response.text}"
                    )

                data = response.json()
                
                """ logger.debug(
                    "CAV4_RAW_RESPONSE=%s",
                    data
                ) """

                # Tratamento FLEXÍVEL (FWCA varia formato)
                resources = []

                if isinstance(data, list):
                    resources = data

                elif isinstance(data, dict):

                    embedded = data.get("_embedded", {})

                    if "resources" in embedded:
                        resources = embedded["resources"]

                    elif "resources" in data:
                        resources = data["resources"]

                    elif "content" in data:
                        resources = data["content"]

                # Extrair apenas os códigos
                codes = []

                for item in resources:
                    if isinstance(item, dict):
                        code = item.get("code") or item.get("resourceCode")
                        if code:
                            codes.append(code)

                    elif isinstance(item, str):
                        codes.append(item)

                # ✅ Normalização (evita erro de permission)
                normalized_codes = [
                    c.strip().lower()
                    for c in codes
                    if isinstance(c, str) and c.strip()
                ]
                
                resource_codes = [
                    code
                    for code in normalized_codes
                    if ":" not in code
                ]
                permission_codes = [
                    code
                    for code in normalized_codes
                    if ":" in code
                ]

                # ✅ Log observável
                logger.info(
                    "CAV4 resources carregados",
                    user_login=user_login,
                    resources=len(resource_codes),
                    permissions=len(permission_codes),
                    total=len(normalized_codes),
                    sample=resource_codes[:15],  # evita log gigante
                )
                
                permissions_only = [
                    code
                    for code in normalized_codes
                    if ":" in code
                ]

                active_modules = get_allowed_modules(permissions_only)

                logger.info(
                    "CAV4_PERMISSIONS=%s",
                    permissions_only,
                    total=len(permissions_only)
                )

                logger.info(
                    "MÓDULOS_ATIVOS=%s",
                    active_modules,
                    total=len(active_modules)
                )

                return permissions_only

            except httpx.RequestError as e:
                raise Cav4ClientError(
                    f"Erro de conexão com CAV4: {str(e)}"
                ) from e

    def check_user_has_role(self, token: str, user_login: str, role_code: str) -> bool:
        """
        Verifica se o usuário possui determinado papel no CAV4.

        Consulta GET /api/users/{userLogin}/roles/{roleCode}.
        O CAV4 resolve internamente se o papel veio de grupo corporativo
        ou foi atribuído diretamente — a aplicação não precisa saber a origem.

        :param token: Bearer token do usuário autenticado.
        :param user_login: Matrícula/login do usuário (onPremisesSamAccountName).
        :param role_code: Código do papel (ex: "CD_PAPEL_SUPERVISOR").
        :return: True se o usuário possui o papel, False caso contrário.
        :raises Cav4ClientError: apenas em falhas de infraestrutura (timeout, 5xx).
        """
        url = (
            f"{self.base_url}/api/users/{quote(user_login, safe='')}"
            f"/roles/{quote(role_code, safe='')}"
        )

        headers = {
            "Authorization": f"Bearer {token}",
            "Accept": "application/json",
        }

        if getattr(settings, "ca_ssl_use_truststore", False):
            ssl_context = truststore.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
            transport = httpx.HTTPTransport(verify=ssl_context)
        else:
            transport = httpx.HTTPTransport(verify=self.ssl_verify)

        try:
            with httpx.Client(transport=transport, timeout=self.timeout) as client:
                response = client.get(url, headers=headers)

            logger.info(
                "CAV4_CHECK_ROLE login=%s role=%s status=%s",
                user_login, role_code, response.status_code,
            )

            # 404 → usuário não tem o papel (normal, não é erro)
            if response.status_code == 404:
                return False

            # 4xx inesperado → logar e tratar como false (fail-open para 401/403,
            # pois o usuário pode simplesmente não ter o papel)
            if response.status_code in (401, 403):
                logger.warning(
                    "CAV4_CHECK_ROLE: acesso negado login=%s role=%s — interpretando como false",
                    user_login, role_code,
                )
                return False

            # 5xx → problema de infra, lança para o chamador decidir
            if response.status_code >= 500:
                raise Cav4ClientError(
                    f"CAV4 indisponivel ao verificar papel {role_code} "
                    f"para {user_login}: HTTP {response.status_code}"
                )

            if response.status_code != 200:
                logger.warning(
                    "CAV4_CHECK_ROLE: status inesperado %s login=%s role=%s — interpretando como false",
                    response.status_code, user_login, role_code,
                )
                return False

            # Formato do retorno pode variar — suporta: true/false, {"hasRole": bool},
            # {"active": bool}, {"authorized": bool} ou 200 vazio (presença = true)
            body = response.text.strip()
            if not body:
                return True  # 200 sem body = tem o papel

            try:
                data = response.json()
            except Exception:
                # Corpo não é JSON — trata texto "true"/"false"
                return body.lower() == "true"

            if isinstance(data, bool):
                return data

            if isinstance(data, dict):
                for key in ("hasRole", "active", "authorized", "result", "value"):
                    if key in data:
                        return bool(data[key])
                # dict sem chave conhecida → 200 = tem o papel
                return True

            # Qualquer outro tipo (número, string) — converte
            return bool(data)

        except Cav4ClientError:
            raise
        except httpx.TimeoutException:
            raise Cav4ClientError(
                f"Timeout ao verificar papel {role_code} para {user_login} no CAV4"
            )
        except httpx.RequestError as exc:
            raise Cav4ClientError(
                f"Erro de conexão ao verificar papel {role_code}: {exc}"
            ) from exc


# Singleton simples
cav4_client = Cav4Client()