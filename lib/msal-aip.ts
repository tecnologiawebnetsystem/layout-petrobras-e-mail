/**
 * Configuração MSAL para autenticação de segunda etapa no upload de arquivos
 * com proteção RMS (rótulo Confidencial da Petrobras).
 *
 * App: AAD-DEV-A12022 — redirect URI /auth/mip-redirect cadastrado como SPA.
 *
 * Tokens adquiridos:
 *   aadrmToken  → https://aadrm.com/user_impersonation
 *   policyToken → https://syncservice.o365syncservice.com/UnifiedPolicy.User.Read
 *
 * Regra OAuth2: cada access token pertence a um único recurso.
 * Fluxo correto:
 *   1. acquireTokenPopup([AADRM_SCOPE])    — popup interativo para o usuário
 *   2. acquireTokenSilent([POLICY_SCOPE])  — usa o refresh token do cache
 *   3. fallback → segundo popup para POLICY_SCOPE (raro, somente 1ª vez)
 */

import {
  PublicClientApplication,
  type Configuration,
  InteractionRequiredAuthError,
  BrowserAuthError,
} from "@azure/msal-browser";
import { getClientEnv } from "@/lib/env";

// ---------------------------------------------------------------------------
// Constantes
// ---------------------------------------------------------------------------

function getMipClientId(): string {
  const id = getClientEnv("NEXT_PUBLIC_MIP_CLIENT_ID");
  if (!id) throw new Error("[msal-aip] NEXT_PUBLIC_MIP_CLIENT_ID não configurado.");
  return id;
}

function getMipTenantId(): string {
  const id = getClientEnv("NEXT_PUBLIC_MIP_TENANT_ID");
  if (!id) throw new Error("[msal-aip] NEXT_PUBLIC_MIP_TENANT_ID não configurado.");
  return id;
}

const AADRM_SCOPE  = "https://aadrm.com/user_impersonation";
const POLICY_SCOPE = "https://syncservice.o365syncservice.com/.default";

// ---------------------------------------------------------------------------
// Instância MSAL — singleton com lazy init (SSR-safe)
// ---------------------------------------------------------------------------

let _msalInstance: PublicClientApplication | null = null;
let _initialized = false;
let _configuredClientId = "";

/**
 * Remove flags de interação travadas no sessionStorage.
 * Necessário quando um popup fecha sem completar o handshake (ex: React
 * StrictMode, timeout), evitando interaction_in_progress na próxima tentativa.
 */
function clearMsalInteractionState(): void {
  if (typeof sessionStorage === "undefined") return;
  const toRemove: string[] = [];
  for (let i = 0; i < sessionStorage.length; i++) {
    const key = sessionStorage.key(i);
    if (key && (
      key.includes("interaction.status") ||
      key.includes("request.params")     ||
      key.includes("nonce.idtoken")      ||
      key.includes("login.request")      ||
      key.includes("token.request")      ||
      key.includes("logout.request")
    )) {
      toRemove.push(key);
    }
  }
  toRemove.forEach((k) => sessionStorage.removeItem(k));
}

export async function getMsalInstance(): Promise<PublicClientApplication> {
  const clientId = getMipClientId();

  if (_msalInstance && _initialized && _configuredClientId === clientId) return _msalInstance;

  const config: Configuration = {
    auth: {
      clientId,
      authority: `https://login.microsoftonline.com/${getMipTenantId()}`,
      redirectUri: typeof window !== "undefined"
        ? `${window.location.origin}/auth/mip-redirect`
        : "/auth/mip-redirect",
      OIDCOptions: { responseMode: "fragment" },
    },
    cache: { cacheLocation: "sessionStorage" },
    system: {
      // false: grava o request no sessionStorage ANTES de abrir o popup,
      // garantindo que o redirect_bridge encontre o estado correto.
      navigatePopups: false,
    },
  };

  _msalInstance = new PublicClientApplication(config);
  await _msalInstance.initialize();
  _initialized = true;
  _configuredClientId = clientId;
  return _msalInstance;
}

// ---------------------------------------------------------------------------
// API pública
// ---------------------------------------------------------------------------

export interface MipTokens {
  aadrmToken: string;
  policyToken: string | null;
}

export async function acquireMipTokens(): Promise<MipTokens> {
  const msal = await getMsalInstance();
  const accounts = msal.getAllAccounts();

  if (accounts.length > 0) {
    try {
      const [aadrm, policy] = await Promise.all([
        msal.acquireTokenSilent({ scopes: [AADRM_SCOPE],  account: accounts[0] }),
        msal.acquireTokenSilent({ scopes: [POLICY_SCOPE], account: accounts[0] }).catch(() => null),
      ]);
      return {
        aadrmToken:  aadrm.accessToken,
        policyToken: policy?.accessToken ?? null,
      };
    } catch (err) {
      if (!(err instanceof InteractionRequiredAuthError)) throw err;
    }
  }

  clearMsalInteractionState();

  // Passo 1: popup para AADRM
  let aadrmToken: string;
  try {
    const aadrm = await msal.acquireTokenPopup({ scopes: [AADRM_SCOPE] });
    aadrmToken = aadrm.accessToken;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes("650053") || msg.includes("invalid_client")) {
      throw new Error(
        "O app não tem permissão para acessar o Microsoft Rights Management Services (AADRM). " +
        "Solicite ao administrador do Azure AD que adicione a permissão delegada " +
        "'user_impersonation' do recurso 'Microsoft Rights Management Services' " +
        "no app AAD-DEV-A12022 e conceda o admin consent."
      );
    }
    if (err instanceof BrowserAuthError && err.errorCode === "user_cancelled")
      throw new Error("Autenticação cancelada pelo usuário.");
    throw err;
  }

  // Passo 2: silent para Policy Sync (usa refresh token gravado pelo popup)
  let policyToken: string | null = null;
  const updatedAccounts = msal.getAllAccounts();
  if (updatedAccounts.length > 0) {
    try {
      const pr = await msal.acquireTokenSilent({
        scopes: [POLICY_SCOPE],
        account: updatedAccounts[0],
      });
      policyToken = pr.accessToken;
    } catch (err) {
      // Passo 3: fallback — segundo popup para Policy Sync (somente na 1ª vez)
      if (err instanceof InteractionRequiredAuthError) {
        try {
          const pr = await msal.acquireTokenPopup({
            scopes:  [POLICY_SCOPE],
            account: updatedAccounts[0],
          });
          policyToken = pr.accessToken;
        } catch {
          policyToken = null;
        }
      }
    }
  }

  return { aadrmToken, policyToken };
}

export async function acquireAadrmToken(): Promise<string> {
  const { aadrmToken } = await acquireMipTokens();
  return aadrmToken;
}
