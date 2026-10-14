"use client";

/**
 * Página de redirect dedicada ao popup MIP (MSAL v5).
 *
 * Azure AD redireciona aqui com o authorization code. A função
 * broadcastResponseToMainFrame() transmite a resposta para a janela pai
 * via BroadcastChannel e fecha o popup automaticamente.
 */

import { useEffect, useState } from "react";
import { broadcastResponseToMainFrame } from "@azure/msal-browser/redirect-bridge";

export default function MipRedirectPage() {
  const [error, setError] = useState<string | null>(null);
  const [isMounted, setIsMounted] = useState(false);

  useEffect(() => {
    setIsMounted(true);
  }, []);

  useEffect(() => {
    if (!isMounted) return;

    const handle = async () => {
      try {
        await broadcastResponseToMainFrame();
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
    };

    handle();
  }, [isMounted]);

  if (!isMounted) return null;

  if (!error) return null;

  return (
    <div style={{ padding: "20px", fontFamily: "monospace", fontSize: "12px", color: "red" }}>
      <strong>Erro na autenticação MIP:</strong>
      <pre style={{ marginTop: "8px", whiteSpace: "pre-wrap", wordBreak: "break-all" }}>{error}</pre>
    </div>
  );
}
