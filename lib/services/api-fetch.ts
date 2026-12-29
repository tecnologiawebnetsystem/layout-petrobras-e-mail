/**
 * Helper centralizado para chamadas API ao backend Python (via proxy Next.js).
 * Adiciona Authorization header automaticamente e trata erros/refresh de token.
 */

import { useAuthStore } from "@/lib/stores/auth-store";
import { getClientEnv } from "@/lib/env";

const API_BASE = "/api";
let refreshPromise: Promise<string | null> | null = null;

interface FetchOptions extends Omit<RequestInit, "body"> {
  body?: Record<string, unknown> | FormData | string;
  skipAuth?: boolean;
}

export class ApiRequestError extends Error {
  status: number;
  detail: string;
  constructor(status: number, detail: string) {
    super(detail);
    this.name = "ApiRequestError";
    this.status = status;
    this.detail = detail;
  }
}

/**
 * Fetch wrapper que adiciona auth headers e trata erros.
 * Tenta refresh automatico ao receber 401.
 */
export async function apiFetch<T = unknown>(
  path: string,
  options: FetchOptions = {},
): Promise<T> {
  const { body, skipAuth, ...restOptions } = options;
  const { accessToken, refreshToken } = useAuthStore.getState();

  const headers: Record<string, string> = {};

  // Adiciona Authorization se autenticado
  if (!skipAuth && accessToken) {
    headers["Authorization"] = `Bearer ${accessToken}`;
  }

  // Define Content-Type (FormData eh tratado pelo browser)
  if (body && !(body instanceof FormData)) {
    headers["Content-Type"] = "application/json";
  }

  const url = path.startsWith("/")
    ? `${API_BASE}${path}`
    : `${API_BASE}/${path}`;

  let response = await fetch(url, {
    ...restOptions,
    headers: {
      ...headers,
      ...(restOptions.headers as Record<string, string>),
    },
    body:
      body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,
  });

  // Renova a sessão ao receber 401. CAv4 usa uma rota/header próprios;
  // o modo local continua usando o body JSON de /auth/refresh.
  if (response.status === 401 && !skipAuth && refreshToken) {
    const currentState = useAuthStore.getState();
    let nextAccessToken =
      currentState.accessToken && currentState.accessToken !== accessToken
        ? currentState.accessToken
        : null;

    if (!nextAccessToken) {
      if (!refreshPromise) {
        const currentRefreshToken = currentState.refreshToken;
        const authMode = getClientEnv("NEXT_PUBLIC_AUTH_MODE") || "cav4";
        const refreshRequest = async (): Promise<string | null> => {
          if (!currentRefreshToken) return null;

          try {
            const isCav4 = authMode === "cav4";
            const refreshResponse = await fetch(
              isCav4
                ? `${API_BASE}/auth/cav4/refresh`
                : `${API_BASE}/auth/refresh`,
              {
                method: "POST",
                headers: isCav4
                  ? { "X-Refresh-Token": currentRefreshToken ?? "" }
                  : { "Content-Type": "application/json" },
                ...(!isCav4 && {
                  body: JSON.stringify({ refresh_token: currentRefreshToken }),
                }),
              },
            );

            if (!refreshResponse.ok) return null;

            const refreshData = await refreshResponse.json();
            if (typeof refreshData.access_token !== "string") return null;

            const latestState = useAuthStore.getState();
            if (latestState.refreshToken !== currentRefreshToken) {
              return latestState.accessToken;
            }

            if (typeof refreshData.refresh_token === "string") {
              latestState.setTokens(
                refreshData.access_token,
                refreshData.refresh_token,
              );
            } else {
              latestState.updateAccessToken(refreshData.access_token);
            }

            return refreshData.access_token;
          } catch {
            return null;
          }
        };

        const pendingRefresh = refreshRequest();
        refreshPromise = pendingRefresh;
        void pendingRefresh.finally(() => {
          if (refreshPromise === pendingRefresh) refreshPromise = null;
        });
      }

      nextAccessToken = await refreshPromise;
    }

    if (!nextAccessToken) {
      const latestState = useAuthStore.getState();
      if (
        latestState.refreshToken === refreshToken &&
        latestState.accessToken === accessToken
      ) {
        latestState.clearAuth();
      }
      throw new ApiRequestError(401, "Sessao expirada. Faca login novamente.");
    }

    // Repete a requisição original com o token renovado, inclusive após refresh concorrente.
    headers["Authorization"] = `Bearer ${nextAccessToken}`;
    response = await fetch(url, {
      ...restOptions,
      headers: {
        ...headers,
        ...(restOptions.headers as Record<string, string>),
      },
      body:
        body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,
    });
  }

  if (!response.ok) {
    let detail = "Erro desconhecido";
    try {
      const errorData = await response.json();
      const raw =
        errorData.detail || errorData.message || errorData.error || detail;
      detail = typeof raw === "string" ? raw : raw?.message || detail;
    } catch {
      detail = response.statusText || detail;
    }
    throw new ApiRequestError(response.status, detail);
  }

  // Retorna JSON ou undefined para 204
  if (response.status === 204) {
    return undefined as T;
  }

  return response.json();
}
