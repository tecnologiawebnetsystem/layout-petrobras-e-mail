"use client";

import { useState } from "react";
import { apiFetch } from "@/lib/services/api-fetch";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Search, Link, AlertTriangle, CheckCircle, Loader2 } from "lucide-react";

interface ForceLookupResult {
  success: boolean;
  target_user_id: number;
  target_email: string;
  graph_available: boolean;
  manager_linked: { id: number; name: string; email: string } | null;
  diagnostic: string;
}

/**
 * Componente para auditores forcarem a identificacao/vinculacao do gestor
 * de um usuario via Microsoft Graph.
 *
 * Uso: digitar a chave (login_cav4) ou email do usuario e clicar em "Forcar Lookup".
 * O backend consulta o Graph e vincula o manager_id.
 */
export function ForceLookupCard() {
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<ForceLookupResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleForceLookup = async () => {
    if (!search.trim()) return;

    setLoading(true);
    setResult(null);
    setError(null);

    try {
      // Primeiro busca o usuario pelo email ou login_cav4
      const usersData = await apiFetch<{
        users: Array<{
          id: number;
          email: string;
          name: string;
          login_cav4?: string | null;
          employee_id?: string | null;
          manager_id?: number | null;
          is_supervisor: boolean;
          status: boolean;
        }>;
      }>(`/monitor/users?search=${encodeURIComponent(search.trim())}&limit=5`);

      if (!usersData.users || usersData.users.length === 0) {
        setError("Usuario nao encontrado. Verifique o email ou chave informada.");
        return;
      }

      const targetUser = usersData.users[0];

      // Chama o endpoint de force-lookup
      const lookupResult = await apiFetch<ForceLookupResult>(
        `/monitor/users/${targetUser.id}/force-lookup-manager`,
        { method: "POST" },
      );

      setResult(lookupResult);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Erro ao realizar pesquisa forçada. Tente novamente.",
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <Card className="border-orange-500/30 bg-orange-500/5">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-orange-700 dark:text-orange-400">
          <Link className="h-5 w-5" />
          Pesquisa Forçada de Gestor
        </CardTitle>
        <CardDescription>
          Digite o email ou chave (login) de um usuario para forcar a identificacao
          do gestor via Microsoft Graph. Use quando o usuario nao tem supervisor
          vinculado e nao consegue criar compartilhamentos.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex gap-2">
          <Input
            placeholder="Email ou chave do usuario (ex: usuario@petrobras.com.br ou US69)"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleForceLookup()}
            className="flex-1"
            disabled={loading}
          />
          <Button
            onClick={handleForceLookup}
            disabled={loading || !search.trim()}
            variant="default"
            className="gap-2"
          >
            {loading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Search className="h-4 w-4" />
            )}
            Forcar Lookup
          </Button>
        </div>

        {error && (
          <div className="flex items-start gap-2 rounded-md bg-destructive/10 p-3 text-sm text-destructive">
            <AlertTriangle className="h-4 w-4 mt-0.5 flex-shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {result && (
          <div className="space-y-3 rounded-md bg-muted/30 p-4">
            <div className="flex items-center gap-2">
              {result.success ? (
                <Badge variant="default" className="bg-green-600 gap-1">
                  <CheckCircle className="h-3 w-3" />
                  Sucesso
                </Badge>
              ) : (
                <Badge variant="secondary" className="gap-1">
                  <AlertTriangle className="h-3 w-3" />
                  Sem sucesso
                </Badge>
              )}
              <span className="text-sm text-muted-foreground">
                Graph: {result.graph_available ? "Disponivel" : "Indisponivel"}
              </span>
            </div>

            <p className="text-sm">{result.diagnostic}</p>

            {result.manager_linked && (
              <div className="rounded-md bg-green-500/10 p-3 text-sm">
                <p className="font-medium">Gestor vinculado:</p>
                <p>{result.manager_linked.name}</p>
                <p className="text-muted-foreground">{result.manager_linked.email}</p>
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
