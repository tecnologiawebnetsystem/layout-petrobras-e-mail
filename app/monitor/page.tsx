"use client";

import { useState, useEffect } from "react";
import useSWR from "swr";
import { useAuthStore } from "@/lib/stores/auth-store";
import { apiFetch } from "@/lib/services/api-fetch";
import { AppHeader } from "@/components/shared/app-header";
import { BreadcrumbNav } from "@/components/shared/breadcrumb-nav";
import { ScrollToTop } from "@/components/shared/scroll-to-top";
import { ProtectedRoute } from "@/components/auth/protected-route";
import { PageHeader } from "@/components/shared/page-header"
import { StatCard } from "@/components/shared/stat-card"
import { ExportCsvDialog } from "@/components/shared/export-csv-dialog"
import { EmailDetailDialog } from "@/components/monitor/email-detail-dialog"
import { ForceLookupCard } from "@/components/monitor/force-lookup-card"
import {
  MonitorFilterField,
  MonitorFilterPanel,
  MonitorSearchField,
} from "@/components/monitor/monitor-filters"
import {
  MonitorPagination,
  MonitorTable,
  MonitorTableCard,
  MonitorTableState,
} from "@/components/monitor/monitor-table"
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { FullPageLoader } from "@/components/ui/full-page-loader";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Search,
  Users,
  Share2,
  FileText,
  Activity,
  HardDrive,
  Mail,
  Shield,
  Eye,
  RefreshCw,
  BarChart3,
  Clock,
  CheckCircle,
  XCircle,
  AlertTriangle,
  User,
  Download,
} from "lucide-react";

// Tipos
interface DashboardMetrics {
  users: {
    total: number;
    internal: number;
    external: number;
    supervisors: number;
    admins: number;
    active: number;
  };
  shares: {
    total: number;
    pending: number;
    approved: number;
    active: number;
    rejected: number;
    expired: number;
  };
  files: {
    total: number;
    storage_bytes: number;
    storage_mb: number;
  };
  audit: {
    total_logs: number;
    logs_last_7_days: number;
  };
  emails: {
    total_sent: number;
  };
}

interface UserItem {
  id: number;
  name: string;
  email: string;
  type: string;
  department: string | null;
  job_title: string | null;
  is_supervisor: boolean;
  is_admin: boolean;
  status: boolean;
  created_at: string | null;
  last_login: string | null;
}

interface ShareItem {
  id: number;
  name: string;
  description: string | null;
  external_email: string;
  status: string;
  created_at: string | null;
  expires_at: string | null;
  approved_at: string | null;
  files_count: number;
  creator: { id: number; name: string; email: string } | null;
  approver: { id: number; name: string; email: string } | null;
}

interface LogItem {
  id: number;
  action: string;
  detail: string | null;
  ip: string | null;
  user_agent: string | null;
  created_at: string | null;
  share_id: number | null;
  user: { id: number; name: string; email: string } | null;
}

interface LogUserOption {
  id: number;
  name: string;
  email: string;
}

interface EmailItem {
  id: number;
  email_type: string;
  status: string;
  from_email: string;
  to_email: string;
  subject: string;
  error_message: string | null;
  error_code: string | null;
  share_id: number | null;
  created_at: string | null;
  sent_at: string | null;
  user: { id: number; name: string; email: string } | null;
}

interface TrackingData {
  user: UserItem & { manager_id: number | null };
  shares_created: Array<{
    id: number;
    name: string;
    external_email: string;
    status: string;
    created_at: string | null;
  }>;
  shares_approved: Array<{
    id: number;
    name: string;
    external_email: string;
    status: string;
    approved_at: string | null;
  }>;
  files_uploaded: Array<{
    id: number;
    name: string;
    size_bytes: number;
    mime_type: string;
    created_at: string | null;
  }>;
  recent_logs: Array<{
    id: number;
    action: string;
    detail: string | null;
    ip: string | null;
    created_at: string | null;
  }>;
  stats: {
    total_shares_created: number;
    total_shares_approved: number;
    total_files_uploaded: number;
    total_logs: number;
  };
}

interface Pagination {
  current_page: number;
  total_pages: number;
  total_items: number;
  limit: number;
}

// Colunas exportáveis (chaves devem casar com o backend)
const USERS_EXPORT_COLUMNS = [
  { key: "id", label: "ID" },
  { key: "name", label: "Nome" },
  { key: "email", label: "Email" },
  { key: "type", label: "Tipo" },
  { key: "department", label: "Departamento" },
  { key: "job_title", label: "Cargo" },
  { key: "is_supervisor", label: "Gestor" },
  { key: "is_admin", label: "Monitor" },
  { key: "status", label: "Ativo" },
  { key: "created_at", label: "Criado em" },
  { key: "last_login", label: "Último login" },
];

const SHARES_EXPORT_COLUMNS = [
  { key: "id", label: "ID" },
  { key: "name", label: "Nome" },
  { key: "description", label: "Descrição" },
  { key: "external_email", label: "Destinatário" },
  { key: "status", label: "Status" },
  { key: "files_count", label: "Qtd. Arquivos" },
  { key: "creator_name", label: "Criado por" },
  { key: "creator_email", label: "Email do criador" },
  { key: "approver_name", label: "Aprovado por" },
  { key: "approver_email", label: "Email do aprovador" },
  { key: "created_at", label: "Criado em" },
  { key: "approved_at", label: "Aprovado em" },
  { key: "expires_at", label: "Expira em" },
];

const LOGS_EXPORT_COLUMNS = [
  { key: "id", label: "ID" },
  { key: "action", label: "Ação" },
  { key: "detail", label: "Detalhe" },
  { key: "user_name", label: "Usuário" },
  { key: "user_email", label: "Email" },
  { key: "ip", label: "IP" },
  { key: "user_agent", label: "User-Agent" },
  { key: "share_id", label: "Share ID" },
  { key: "created_at", label: "Data/Hora" },
];

const EMAILS_EXPORT_COLUMNS = [
  { key: "id", label: "ID" },
  { key: "email_type", label: "Tipo" },
  { key: "status", label: "Status" },
  { key: "to_email", label: "Destinatário" },
  { key: "subject", label: "Assunto" },
  { key: "error_code", label: "Código do erro" },
  { key: "error_message", label: "Erro" },
  { key: "user_name", label: "Usuário" },
  { key: "user_email", label: "Email do usuário" },
  { key: "share_id", label: "Share ID" },
  { key: "created_at", label: "Data/Hora" },
  { key: "sent_at", label: "Enviado em" },
];

// Valores efetivamente registrados pelos fluxos atuais de envio.
const EMAIL_STATUS_OPTIONS = [
  { value: "all", label: "Todos" },
  { value: "failed", label: "Falha" },
  { value: "sent", label: "Enviado" },
];

const EMAIL_TYPE_OPTIONS = [
  { value: "all", label: "Todos" },
  { value: "approval_request", label: "Solicitação de aprovação" },
  { value: "approval_granted", label: "Aprovação concedida" },
  { value: "approval_rejected", label: "Aprovação rejeitada" },
  { value: "file_share", label: "Compartilhamento" },
  { value: "otp", label: "Código OTP" },
  { value: "system", label: "Sistema" },
];

function MonitorContent() {
  const _hasHydrated = useAuthStore((state) => state._hasHydrated);
  const [pageLoading, setPageLoading] = useState(true);
  const [activeTab, setActiveTab] = useState("dashboard");

  // Dashboard state
  const [metrics, setMetrics] = useState<DashboardMetrics | null>(null);
  const [metricsLoading, setMetricsLoading] = useState(false);

  // Users state
  const [users, setUsers] = useState<UserItem[]>([]);
  const [usersLoading, setUsersLoading] = useState(false);
  const [usersPagination, setUsersPagination] = useState<Pagination | null>(
    null,
  );
  const [usersPage, setUsersPage] = useState(1);
  const [usersSearch, setUsersSearch] = useState("");
  const [usersTypeFilter, setUsersTypeFilter] = useState("all");

  // Shares state
  const [shares, setShares] = useState<ShareItem[]>([]);
  const [sharesLoading, setSharesLoading] = useState(false);
  const [sharesPagination, setSharesPagination] = useState<Pagination | null>(
    null,
  );
  const [sharesPage, setSharesPage] = useState(1);
  const [sharesSearch, setSharesSearch] = useState("");
  const [sharesStatusFilter, setSharesStatusFilter] = useState("all");

  // Logs state
  const [logs, setLogs] = useState<LogItem[]>([]);
  const [logsLoading, setLogsLoading] = useState(false);
  const [logsPagination, setLogsPagination] = useState<Pagination | null>(null);
  const [logsPage, setLogsPage] = useState(1);
  const [logsSearch, setLogsSearch] = useState("");
  const [logsActionFilter, setLogsActionFilter] = useState("all");
  const [logsUserFilter, setLogsUserFilter] = useState("all");
  const [logsStartDate, setLogsStartDate] = useState("");
  const [logsEndDate, setLogsEndDate] = useState("");
  const [availableActions, setAvailableActions] = useState<string[]>([]);
  const [availableLogUsers, setAvailableLogUsers] = useState<LogUserOption[]>(
    [],
  );

  // Emails state (filtro inicial em falhas)
  const [emailsPage, setEmailsPage] = useState(1);
  const [emailsSearch, setEmailsSearch] = useState("");
  const [emailsStatusFilter, setEmailsStatusFilter] = useState("failed");
  const [emailsTypeFilter, setEmailsTypeFilter] = useState("all");
  const [selectedEmailId, setSelectedEmailId] = useState<number | null>(null);

  // Tracking state
  const [trackingUserEmail, setTrackingUserEmail] = useState("");
  const [trackingData, setTrackingData] = useState<TrackingData | null>(null);
  const [trackingLoading, setTrackingLoading] = useState(false);
  const [trackingError, setTrackingError] = useState("");

  const emailParams = new URLSearchParams({ page: String(emailsPage), limit: "50" });
  if (emailsSearch) emailParams.set("search", emailsSearch);
  if (emailsStatusFilter !== "all") emailParams.set("status", emailsStatusFilter);
  if (emailsTypeFilter !== "all") emailParams.set("email_type", emailsTypeFilter);

  const {
    data: emailsData,
    error: emailsError,
    isLoading: emailsLoading,
    mutate: reloadEmails,
  } = useSWR<{ emails: EmailItem[]; pagination: Pagination }, Error>(
    !pageLoading && activeTab === "emails" ? `/monitor/emails?${emailParams.toString()}` : null,
    (path: string) => apiFetch(path),
    { revalidateOnFocus: false, shouldRetryOnError: false },
  );
  const emails = emailsData?.emails ?? [];
  const emailsPagination = emailsData?.pagination ?? null;

  // Initial load
  useEffect(() => {
    if (!_hasHydrated) return;
    const timer = setTimeout(() => setPageLoading(false), 800);
    return () => clearTimeout(timer);
  }, [_hasHydrated]);

  // Load dashboard metrics
  const loadMetrics = async () => {
    setMetricsLoading(true);
    try {
      const data = await apiFetch<DashboardMetrics>("/monitor/dashboard");
      setMetrics(data);
    } catch (error) {
      console.error("[Monitor] Erro ao carregar métricas:", error);
    } finally {
      setMetricsLoading(false);
    }
  };

  // Load users
  const loadUsers = async () => {
    setUsersLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(usersPage),
        limit: "20",
      });
      if (usersSearch) params.set("search", usersSearch);
      if (usersTypeFilter !== "all") params.set("user_type", usersTypeFilter);

      const data = await apiFetch<{
        users: UserItem[];
        pagination: Pagination;
      }>(`/monitor/users?${params.toString()}`);
      setUsers(data.users);
      setUsersPagination(data.pagination);
    } catch (error) {
      console.error("[Monitor] Erro ao carregar usuários:", error);
    } finally {
      setUsersLoading(false);
    }
  };

  // Load shares
  const loadShares = async () => {
    setSharesLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(sharesPage),
        limit: "20",
      });
      if (sharesSearch) params.set("search", sharesSearch);
      if (sharesStatusFilter !== "all")
        params.set("status", sharesStatusFilter);

      const data = await apiFetch<{
        shares: ShareItem[];
        pagination: Pagination;
      }>(`/monitor/shares?${params.toString()}`);
      setShares(data.shares);
      setSharesPagination(data.pagination);
    } catch (error) {
      console.error("[Monitor] Erro ao carregar shares:", error);
    } finally {
      setSharesLoading(false);
    }
  };

  // Load logs
  const loadLogs = async () => {
    setLogsLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(logsPage),
        limit: "50",
      });
      if (logsSearch) params.set("search", logsSearch);
      if (logsActionFilter !== "all") params.set("action", logsActionFilter);
      if (logsUserFilter !== "all") params.set("user_id", logsUserFilter);
      if (logsStartDate) params.set("start_date", logsStartDate);
      if (logsEndDate) params.set("end_date", logsEndDate);

      const data = await apiFetch<{ logs: LogItem[]; pagination: Pagination }>(
        `/monitor/logs?${params.toString()}`,
      );
      setLogs(data.logs);
      setLogsPagination(data.pagination);
    } catch (error) {
      console.error("[Monitor] Erro ao carregar logs:", error);
    } finally {
      setLogsLoading(false);
    }
  };

  // Load available actions for filter
  const loadActions = async () => {
    try {
      const data = await apiFetch<{ actions: string[] }>("/monitor/actions");
      setAvailableActions(data.actions);
    } catch (error) {
      console.error("[Monitor] Erro ao carregar ações:", error);
    }
  };

  // Load users that have audit logs for the user filter
  const loadLogUsers = async () => {
    try {
      const data = await apiFetch<{ users: LogUserOption[] }>(
        "/monitor/log-users",
      );
      setAvailableLogUsers(data.users);
    } catch (error) {
      console.error("[Monitor] Erro ao carregar usuários dos logs:", error);
    }
  };

  // Load tracking data
  const loadTracking = async () => {
    if (!trackingUserEmail || !trackingUserEmail.includes("@")) {
      setTrackingError("Digite um email válido");
      return;
    }
    setTrackingLoading(true);
    setTrackingError("");
    setTrackingData(null);
    try {
      const data = await apiFetch<TrackingData>(
        `/monitor/tracking/by-email?email=${encodeURIComponent(trackingUserEmail)}`,
      );
      setTrackingData(data);
    } catch (error) {
      setTrackingError(
        (error instanceof Error && error.message) ||
          "Usuário não encontrado com este email",
      );
    } finally {
      setTrackingLoading(false);
    }
  };

  // Effects to load data based on active tab
  useEffect(() => {
    if (pageLoading) return;
    if (activeTab === "dashboard") loadMetrics();
  }, [activeTab, pageLoading]);

  useEffect(() => {
    if (pageLoading || activeTab !== "users") return;
    loadUsers();
  }, [activeTab, usersPage, usersSearch, usersTypeFilter, pageLoading]);

  useEffect(() => {
    if (pageLoading || activeTab !== "shares") return;
    loadShares();
  }, [activeTab, sharesPage, sharesSearch, sharesStatusFilter, pageLoading]);

  useEffect(() => {
    if (pageLoading || activeTab !== "logs") return;
    loadLogs();
    if (availableActions.length === 0) loadActions();
    if (availableLogUsers.length === 0) loadLogUsers();
  }, [
    activeTab,
    logsPage,
    logsSearch,
    logsActionFilter,
    logsUserFilter,
    logsStartDate,
    logsEndDate,
    pageLoading,
  ]);

  // Helpers
  const formatDate = (dateStr: string | null) => {
    if (!dateStr) return "-";
    return new Date(dateStr).toLocaleString("pt-BR");
  };

  const formatBytes = (bytes: number) => {
    if (bytes === 0) return "0 B";
    const k = 1024;
    const sizes = ["B", "KB", "MB", "GB"];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + " " + sizes[i];
  };

  const getStatusBadge = (status: string) => {
    const statusMap: Record<
      string,
      {
        variant: "default" | "secondary" | "destructive" | "outline";
        label: string;
      }
    > = {
      pending: { variant: "secondary", label: "Pendente" },
      approved: { variant: "default", label: "Aprovado" },
      active: { variant: "default", label: "Ativo" },
      rejected: { variant: "destructive", label: "Rejeitado" },
      expired: { variant: "outline", label: "Expirado" },
    };
    const s = statusMap[status] || {
      variant: "outline" as const,
      label: status,
    };
    return <Badge variant={s.variant}>{s.label}</Badge>;
  };

  const getEmailStatusBadge = (status: string) => {
    const label =
      EMAIL_STATUS_OPTIONS.find((o) => o.value === status)?.label ?? status;
    const variant: "default" | "secondary" | "destructive" | "outline" =
      status === "failed" || status === "bounced" || status === "complained"
        ? "destructive"
        : status === "sent" || status === "delivered"
          ? "default"
          : "secondary";
    return <Badge variant={variant}>{label}</Badge>;
  };

  const getEmailTypeLabel = (type: string) =>
    EMAIL_TYPE_OPTIONS.find((o) => o.value === type)?.label ?? type;

  const activeUserFilterCount =
    Number(usersSearch !== "") + Number(usersTypeFilter !== "all");

  const resetUserFilters = () => {
    setUsersSearch("");
    setUsersTypeFilter("all");
    setUsersPage(1);
  };

  const activeShareFilterCount =
    Number(sharesSearch !== "") + Number(sharesStatusFilter !== "all");

  const resetShareFilters = () => {
    setSharesSearch("");
    setSharesStatusFilter("all");
    setSharesPage(1);
  };

  const activeLogFilterCount = [
    logsSearch !== "",
    logsActionFilter !== "all",
    logsUserFilter !== "all",
    logsStartDate !== "",
    logsEndDate !== "",
  ].filter(Boolean).length;

  const logDateRangeInvalid =
    logsStartDate !== "" && logsEndDate !== "" && logsStartDate > logsEndDate;

  const resetLogFilters = () => {
    setLogsSearch("");
    setLogsActionFilter("all");
    setLogsUserFilter("all");
    setLogsStartDate("");
    setLogsEndDate("");
    setLogsPage(1);
  };

  const activeEmailFilterCount =
    Number(emailsSearch !== "") +
    Number(emailsStatusFilter !== "all") +
    Number(emailsTypeFilter !== "all");

  const resetEmailFilters = () => {
    setEmailsSearch("");
    setEmailsStatusFilter("all");
    setEmailsTypeFilter("all");
    setEmailsPage(1);
  };

  if (pageLoading) {
    return <FullPageLoader message="Carregando painel do monitor..." />;
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-background via-background to-muted/20">
      <AppHeader subtitle="Solução de Compartilhamento de Arquivos Corporativos" />
      <main className="container mx-auto px-4 py-6 max-w-7xl">
        <BreadcrumbNav
          dashboardLink="/monitor"
          items={[{ label: "Monitor" }]}
        />

        {/* Header com gradiente */}
        
        <PageHeader
          icon={Shield}
          title="Painel de Atividades Realizadas"
          subtitle="Visão completa de todos os usuários, compartilhamentos e logs do sistema"
        />
          
        <Tabs
          value={activeTab}
          onValueChange={setActiveTab}
          className="space-y-6"
        >
          <TabsList className="monitor-tabs grid w-full grid-cols-2 gap-1 rounded-xl bg-muted p-1.5 sm:grid-cols-3 lg:grid-cols-6">
            <TabsTrigger
              value="dashboard"
              className="min-h-10 gap-2 px-3 data-[state=active]:text-monitor-accent-strong"
            >
              <BarChart3 className="h-4 w-4" />
              Dashboard
            </TabsTrigger>
            <TabsTrigger
              value="users"
              className="min-h-10 gap-2 px-3 data-[state=active]:text-monitor-accent-strong"
            >
              <Users className="h-4 w-4" />
              Usuários
            </TabsTrigger>
            <TabsTrigger
              value="shares"
              className="min-h-10 gap-2 px-3 data-[state=active]:text-monitor-accent-strong"
            >
              <FileText className="h-4 w-4" />
              Compartilhamentos
            </TabsTrigger>
            <TabsTrigger
              value="logs"
              className="min-h-10 gap-2 px-3 data-[state=active]:text-monitor-accent-strong"
            >
              <Activity className="h-4 w-4" />
              Logs
            </TabsTrigger>
            <TabsTrigger
              value="emails"
              className="min-h-10 gap-2 px-3 data-[state=active]:text-monitor-accent-strong"
            >
              <Mail className="h-4 w-4" />
              E-mails
            </TabsTrigger>
            <TabsTrigger
              value="tracking"
              className="min-h-10 gap-2 px-3 data-[state=active]:text-monitor-accent-strong"
            >
              <Eye className="h-4 w-4" />
              Rastreamento
            </TabsTrigger>
          </TabsList>

          {/* Dashboard Tab */}
          <TabsContent value="dashboard" className="space-y-6">
            <div className="flex justify-end">
              <Button
                variant="outline"
                size="sm"
                onClick={loadMetrics}
                disabled={metricsLoading}
              >
                <RefreshCw
                  className={`h-4 w-4 mr-2 ${metricsLoading ? "animate-spin" : ""}`}
                />
                Atualizar
              </Button>
            </div>

            {metrics && (
              <>
                {/* Users Metrics */}
                <div className="metrics-grid grid gap-4 md:grid-cols-2 lg:grid-cols-6">
                  <Card>
                    <CardHeader className="pb-2">
                      <CardTitle className="text-sm font-medium text-muted-foreground">
                        Total Usuários
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="text-2xl font-bold">
                        {metrics.users.total}
                      </div>
                    </CardContent>
                  </Card>
                  <Card>
                    <CardHeader className="pb-2">
                      <CardTitle className="text-sm font-medium text-muted-foreground">
                        Internos
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="text-2xl font-bold text-blue-600">
                        {metrics.users.internal}
                      </div>
                    </CardContent>
                  </Card>
                  <Card>
                    <CardHeader className="pb-2">
                      <CardTitle className="text-sm font-medium text-muted-foreground">
                        Externos
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="text-2xl font-bold text-purple-600">
                        {metrics.users.external}
                      </div>
                    </CardContent>
                  </Card>
                  <Card>
                    <CardHeader className="pb-2">
                      <CardTitle className="text-sm font-medium text-muted-foreground">
                        Gestores
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="text-2xl font-bold text-green-600">
                        {metrics.users.supervisors}
                      </div>
                    </CardContent>
                  </Card>
                  <Card>
                    <CardHeader className="pb-2">
                      <CardTitle className="text-sm font-medium text-muted-foreground">
                        Monitor
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="text-2xl font-bold text-red-600">
                        {metrics.users.admins}
                      </div>
                    </CardContent>
                  </Card>
                  <Card>
                    <CardHeader className="pb-2">
                      <CardTitle className="text-sm font-medium text-muted-foreground">
                        Ativos
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="text-2xl font-bold text-emerald-600">
                        {metrics.users.active}
                      </div>
                    </CardContent>
                  </Card>
                </div>

                {/* Shares Metrics */}
                <div className="metrics-grid grid gap-4 md:grid-cols-2 lg:grid-cols-6">
                  <Card>
                    <CardHeader className="pb-2">
                      <CardTitle className="text-sm font-medium text-muted-foreground">
                        Total Shares
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="text-2xl font-bold">
                        {metrics.shares.total}
                      </div>
                    </CardContent>
                  </Card>
                  <Card>
                    <CardHeader className="pb-2">
                      <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-1">
                        <Clock className="h-3 w-3" /> Pendentes
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="text-2xl font-bold text-amber-600">
                        {metrics.shares.pending}
                      </div>
                    </CardContent>
                  </Card>
                  <Card>
                    <CardHeader className="pb-2">
                      <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-1">
                        <CheckCircle className="h-3 w-3" /> Aprovados
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="text-2xl font-bold text-green-600">
                        {metrics.shares.approved}
                      </div>
                    </CardContent>
                  </Card>
                  <Card>
                    <CardHeader className="pb-2">
                      <CardTitle className="text-sm font-medium text-muted-foreground">
                        Ativos
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="text-2xl font-bold text-blue-600">
                        {metrics.shares.active}
                      </div>
                    </CardContent>
                  </Card>
                  <Card>
                    <CardHeader className="pb-2">
                      <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-1">
                        <XCircle className="h-3 w-3" /> Rejeitados
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="text-2xl font-bold text-red-600">
                        {metrics.shares.rejected}
                      </div>
                    </CardContent>
                  </Card>
                  <Card>
                    <CardHeader className="pb-2">
                      <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-1">
                        <AlertTriangle className="h-3 w-3" /> Expirados
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="text-2xl font-bold text-gray-500">
                        {metrics.shares.expired}
                      </div>
                    </CardContent>
                  </Card>
                </div>

                {/* Files & Audit Metrics */}
                <div className="metrics-grid grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
                  <StatCard
                    title="Total Arquivos"
                    value={metrics.files.total}
                    icon={<FileText className="h-6 w-6 text-white" />}
                    gradient="bg-gradient-to-br from-primary to-secondary"
                  />
                  <StatCard
                    title="Storage Usado"
                    value={`${metrics.files.storage_mb.toFixed(2)} MB`}
                    icon={<HardDrive className="h-6 w-6 text-white" />}
                    gradient="bg-gradient-to-br from-blue-500 to-indigo-500"
                  />
                  <StatCard
                    title="Total Logs"
                    value={metrics.audit.total_logs}
                    hint={`${metrics.audit.logs_last_7_days} nos últimos 7 dias`}
                    icon={<Activity className="h-6 w-6 text-white" />}
                    gradient="bg-gradient-to-br from-yellow-500 to-orange-500"
                  />
                  <StatCard
                    title="Emails Enviados"
                    value={metrics.emails.total_sent}
                    icon={<Mail className="h-6 w-6 text-white" />}
                    gradient="bg-gradient-to-br from-green-500 to-emerald-500"
                  />
                </div>
              </>
            )}
          </TabsContent>

          {/* Users Tab */}
          <TabsContent value="users" className="space-y-4">
            <ForceLookupCard />

            <MonitorFilterPanel
              activeCount={activeUserFilterCount}
              onReset={resetUserFilters}
              actions={
                <ExportCsvDialog
                  endpoint="/monitor/export/users"
                  filenamePrefix="usuarios"
                  title="Exportar usuários em Relatórios"
                  columns={USERS_EXPORT_COLUMNS}
                  initialFilters={{
                    search: usersSearch,
                    user_type: usersTypeFilter,
                  }}
                  filters={[
                    {
                      type: "text",
                      key: "search",
                      label: "Busca (nome/email)",
                      placeholder: "Filtrar...",
                    },
                    {
                      type: "select",
                      key: "user_type",
                      label: "Tipo",
                      options: [
                        { value: "all", label: "Todos" },
                        { value: "internal", label: "Internos" },
                        { value: "external", label: "Externos" },
                      ],
                    },
                    {
                      type: "select",
                      key: "status",
                      label: "Situação",
                      options: [
                        { value: "all", label: "Todas" },
                        { value: "true", label: "Ativos" },
                        { value: "false", label: "Inativos" },
                      ],
                    },
                  ]}
                />
              }
            >
              <MonitorSearchField
                id="users-search"
                label="Buscar usuário"
                placeholder="Buscar por nome ou email..."
                value={usersSearch}
                onChange={(value) => {
                  setUsersSearch(value);
                  setUsersPage(1);
                }}
                className="sm:col-span-2 lg:col-span-9"
              />
              <MonitorFilterField
                label="Tipo de usuário"
                htmlFor="users-type"
                className="lg:col-span-3"
              >
                <Select
                  value={usersTypeFilter}
                  onValueChange={(v) => {
                    setUsersTypeFilter(v);
                    setUsersPage(1);
                  }}
                >
                  <SelectTrigger id="users-type" className="w-full">
                    <SelectValue placeholder="Tipo" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Todos</SelectItem>
                    <SelectItem value="internal">Internos</SelectItem>
                    <SelectItem value="external">Externos</SelectItem>
                  </SelectContent>
                </Select>
              </MonitorFilterField>
            </MonitorFilterPanel>

            <MonitorTableCard
              icon={Users}
              title="Usuários"
              description="Contas cadastradas no sistema, com perfil, vínculo e último acesso."
              count={usersPagination?.total_items ?? users.length}
              countLabel="usuários"
              footer={
                usersPagination && (
                  <MonitorPagination
                    currentPage={usersPagination.current_page}
                    totalPages={usersPagination.total_pages}
                    totalItems={usersPagination.total_items}
                    itemLabel="usuários"
                    onPrevious={() => setUsersPage((p) => p - 1)}
                    onNext={() => setUsersPage((p) => p + 1)}
                  />
                )
              }
            >
              {usersLoading ? (
                <MonitorTableState
                  variant="loading"
                  title="Carregando usuários..."
                />
              ) : users.length === 0 ? (
                <MonitorTableState
                  icon={Users}
                  title="Nenhum usuário encontrado"
                  description={
                    activeUserFilterCount > 0
                      ? "Ajuste a busca ou o filtro de tipo para ver outros resultados."
                      : "Ainda não há usuários cadastrados para exibir."
                  }
                  action={
                    activeUserFilterCount > 0 ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={resetUserFilters}
                      >
                        Limpar filtros
                      </Button>
                    ) : undefined
                  }
                />
              ) : (
                <MonitorTable>
                  <TableHeader>
                    <TableRow>
                      <TableHead>ID</TableHead>
                      <TableHead>Nome</TableHead>
                      <TableHead>Email</TableHead>
                      <TableHead>Tipo</TableHead>
                      <TableHead>Cargo</TableHead>
                      <TableHead>Gestor</TableHead>
                      <TableHead>Monitor</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Último login</TableHead>
                      <TableHead className="text-right">Ações</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {users.map((u) => (
                      <TableRow key={u.id}>
                        <TableCell className="font-mono text-xs text-muted-foreground">
                          {u.id}
                        </TableCell>
                        <TableCell
                          className="max-w-[220px] truncate font-medium"
                          title={u.name}
                        >
                          {u.name}
                        </TableCell>
                        <TableCell className="text-sm">{u.email}</TableCell>
                        <TableCell>
                          <Badge
                            variant={
                              u.type === "internal" ? "default" : "secondary"
                            }
                          >
                            {u.type === "internal" ? "Interno" : "Externo"}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-sm text-muted-foreground">
                          {u.job_title || "-"}
                        </TableCell>
                        <TableCell>
                          {u.is_supervisor ? (
                            <Badge variant="outline">Sim</Badge>
                          ) : (
                            <span className="text-sm text-muted-foreground">
                              -
                            </span>
                          )}
                        </TableCell>
                        <TableCell>
                          {u.is_admin ? (
                            <Badge variant="secondary">Sim</Badge>
                          ) : (
                            <span className="text-sm text-muted-foreground">
                              -
                            </span>
                          )}
                        </TableCell>
                        <TableCell>
                          <Badge variant={u.status ? "default" : "secondary"}>
                            {u.status ? "Ativo" : "Inativo"}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-sm text-muted-foreground">
                          {formatDate(u.last_login)}
                        </TableCell>
                        <TableCell className="text-right">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            className="text-muted-foreground hover:bg-monitor-surface hover:text-monitor-accent-strong"
                            onClick={() => {
                              setTrackingUserEmail(u.email);
                              setActiveTab("tracking");
                            }}
                            aria-label={`Ver rastreamento de ${u.name}`}
                            title="Ver rastreamento"
                          >
                            <Eye className="h-4 w-4" aria-hidden="true" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </MonitorTable>
              )}
            </MonitorTableCard>
          </TabsContent>

          {/* Shares Tab */}
          <TabsContent value="shares" className="space-y-4">
            <MonitorFilterPanel
              activeCount={activeShareFilterCount}
              onReset={resetShareFilters}
              actions={
                <ExportCsvDialog
                  endpoint="/monitor/export/shares"
                  filenamePrefix="compartilhamentos"
                  title="Exportar compartilhamentos em Relatórios"
                  columns={SHARES_EXPORT_COLUMNS}
                  initialFilters={{
                    search: sharesSearch,
                    status: sharesStatusFilter,
                  }}
                  filters={[
                    {
                      type: "text",
                      key: "search",
                      label: "Busca (nome/destinatário)",
                      placeholder: "Filtrar...",
                    },
                    {
                      type: "select",
                      key: "status",
                      label: "Status",
                      options: [
                        { value: "all", label: "Todos" },
                        { value: "pending", label: "Pendente" },
                        { value: "approved", label: "Aprovado" },
                        { value: "active", label: "Ativo" },
                        { value: "rejected", label: "Rejeitado" },
                        { value: "expired", label: "Expirado" },
                      ],
                    },
                    { type: "date", key: "start_date", label: "Data inicial" },
                    { type: "date", key: "end_date", label: "Data final" },
                  ]}
                />
              }
            >
              <MonitorSearchField
                id="shares-search"
                label="Buscar compartilhamento"
                placeholder="Buscar por nome ou email destinatário..."
                value={sharesSearch}
                onChange={(value) => {
                  setSharesSearch(value);
                  setSharesPage(1);
                }}
                className="sm:col-span-2 lg:col-span-9"
              />
              <MonitorFilterField
                label="Status"
                htmlFor="shares-status"
                className="lg:col-span-3"
              >
                <Select
                  value={sharesStatusFilter}
                  onValueChange={(v) => {
                    setSharesStatusFilter(v);
                    setSharesPage(1);
                  }}
                >
                  <SelectTrigger id="shares-status" className="w-full">
                    <SelectValue placeholder="Status" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Todos</SelectItem>
                    <SelectItem value="pending">Pendente</SelectItem>
                    <SelectItem value="approved">Aprovado</SelectItem>
                    <SelectItem value="active">Ativo</SelectItem>
                    <SelectItem value="rejected">Rejeitado</SelectItem>
                    <SelectItem value="expired">Expirado</SelectItem>
                  </SelectContent>
                </Select>
              </MonitorFilterField>
            </MonitorFilterPanel>

            <MonitorTableCard
              icon={Share2}
              title="Compartilhamentos"
              description="Envios de arquivos criados, aprovados e o prazo de expiração de cada um."
              count={sharesPagination?.total_items ?? shares.length}
              countLabel="compartilhamentos"
              footer={
                sharesPagination && (
                  <MonitorPagination
                    currentPage={sharesPagination.current_page}
                    totalPages={sharesPagination.total_pages}
                    totalItems={sharesPagination.total_items}
                    itemLabel="compartilhamentos"
                    onPrevious={() => setSharesPage((p) => p - 1)}
                    onNext={() => setSharesPage((p) => p + 1)}
                  />
                )
              }
            >
              {sharesLoading ? (
                <MonitorTableState
                  variant="loading"
                  title="Carregando compartilhamentos..."
                />
              ) : shares.length === 0 ? (
                <MonitorTableState
                  icon={Share2}
                  title="Nenhum compartilhamento encontrado"
                  description={
                    activeShareFilterCount > 0
                      ? "Ajuste a busca ou o filtro de status para ver outros resultados."
                      : "Ainda não há compartilhamentos registrados para exibir."
                  }
                  action={
                    activeShareFilterCount > 0 ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={resetShareFilters}
                      >
                        Limpar filtros
                      </Button>
                    ) : undefined
                  }
                />
              ) : (
                <MonitorTable>
                  <TableHeader>
                    <TableRow>
                      <TableHead>ID</TableHead>
                      <TableHead>Nome</TableHead>
                      <TableHead>Destinatário</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Arquivos</TableHead>
                      <TableHead>Criado por</TableHead>
                      <TableHead>Aprovado por</TableHead>
                      <TableHead>Criado em</TableHead>
                      <TableHead>Expira em</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {shares.map((s) => (
                      <TableRow key={s.id}>
                        <TableCell className="font-mono text-xs text-muted-foreground">
                          {s.id}
                        </TableCell>
                        <TableCell
                          className="max-w-[220px] truncate font-medium"
                          title={s.name || undefined}
                        >
                          {s.name || "-"}
                        </TableCell>
                        <TableCell
                          className="max-w-[240px] truncate text-sm"
                          title={s.external_email}
                        >
                          {s.external_email}
                        </TableCell>
                        <TableCell>{getStatusBadge(s.status)}</TableCell>
                        <TableCell>
                          <span className="inline-flex min-w-8 justify-center rounded-md bg-monitor-surface px-2 py-0.5 text-xs font-semibold text-monitor-accent-strong tabular-nums">
                            {s.files_count}
                          </span>
                        </TableCell>
                        <TableCell className="text-sm">
                          {s.creator?.name || "-"}
                        </TableCell>
                        <TableCell className="text-sm">
                          {s.approver?.name || "-"}
                        </TableCell>
                        <TableCell className="text-sm text-muted-foreground">
                          {formatDate(s.created_at)}
                        </TableCell>
                        <TableCell className="text-sm text-muted-foreground">
                          {formatDate(s.expires_at)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </MonitorTable>
              )}
            </MonitorTableCard>
          </TabsContent>

          {/* Logs Tab */}
          <TabsContent value="logs" className="space-y-4">
            <MonitorFilterPanel
              activeCount={activeLogFilterCount}
              onReset={resetLogFilters}
              actions={
                <>
                  {logsPagination && (
                    <span className="px-1 text-xs whitespace-nowrap text-muted-foreground">
                      {logsPagination.total_items} registro
                      {logsPagination.total_items === 1 ? "" : "s"}
                    </span>
                  )}
                  <ExportCsvDialog
                    endpoint="/monitor/export/logs"
                    filenamePrefix="logs_auditoria"
                    title="Exportar logs filtrados"
                    columns={LOGS_EXPORT_COLUMNS}
                    initialFilters={{
                      search: logsSearch,
                      action: logsActionFilter,
                      user_id: logsUserFilter,
                      start_date: logsStartDate,
                      end_date: logsEndDate,
                    }}
                    filters={[
                      {
                        type: "text",
                        key: "search",
                        label: "Busca (ação, detalhe ou usuário)",
                        placeholder: "Filtrar...",
                      },
                      {
                        type: "select",
                        key: "action",
                        label: "Ação",
                        options: [
                          { value: "all", label: "Todas as ações" },
                          ...availableActions.map((a) => ({
                            value: a,
                            label: a,
                          })),
                        ],
                      },
                      {
                        type: "select",
                        key: "user_id",
                        label: "Usuário",
                        options: [
                          { value: "all", label: "Todos os usuários" },
                          ...availableLogUsers.map((logUser) => ({
                            value: String(logUser.id),
                            label: logUser.name,
                          })),
                        ],
                      },
                      {
                        type: "datetime",
                        key: "start_date",
                        label: "Data e hora inicial",
                      },
                      {
                        type: "datetime",
                        key: "end_date",
                        label: "Data e hora final",
                      },
                    ]}
                  />
                </>
              }
            >
              <MonitorSearchField
                id="logs-search"
                label="Buscar"
                placeholder="Buscar por ação, detalhe ou usuário..."
                value={logsSearch}
                onChange={(value) => {
                  setLogsSearch(value);
                  setLogsPage(1);
                }}
                className="sm:col-span-2 lg:col-span-6"
              />
              <MonitorFilterField
                label="Ação"
                htmlFor="logs-action"
                className="lg:col-span-3"
              >
                <Select
                  value={logsActionFilter}
                  onValueChange={(v) => {
                    setLogsActionFilter(v);
                    setLogsPage(1);
                  }}
                >
                  <SelectTrigger id="logs-action" className="w-full">
                    <SelectValue placeholder="Ação" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Todas as ações</SelectItem>
                    {availableActions.map((action) => (
                      <SelectItem key={action} value={action}>
                        {action}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </MonitorFilterField>
              <MonitorFilterField
                label="Usuário"
                htmlFor="logs-user"
                className="lg:col-span-3"
              >
                <Select
                  value={logsUserFilter}
                  onValueChange={(v) => {
                    setLogsUserFilter(v);
                    setLogsPage(1);
                  }}
                >
                  <SelectTrigger id="logs-user" className="w-full">
                    <SelectValue placeholder="Usuário" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Todos os usuários</SelectItem>
                    {availableLogUsers.map((logUser) => (
                      <SelectItem key={logUser.id} value={String(logUser.id)}>
                        {logUser.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </MonitorFilterField>
              <MonitorFilterField
                label="Data e hora inicial"
                htmlFor="logs-start-date"
                className="lg:col-span-3"
              >
                <Input
                  id="logs-start-date"
                  type="datetime-local"
                  value={logsStartDate}
                  max={logsEndDate || undefined}
                  onChange={(e) => {
                    setLogsStartDate(e.target.value);
                    setLogsPage(1);
                  }}
                  className="w-full"
                />
              </MonitorFilterField>
              <MonitorFilterField
                label="Data e hora final"
                htmlFor="logs-end-date"
                className="lg:col-span-3"
              >
                <Input
                  id="logs-end-date"
                  type="datetime-local"
                  value={logsEndDate}
                  min={logsStartDate || undefined}
                  onChange={(e) => {
                    setLogsEndDate(e.target.value);
                    setLogsPage(1);
                  }}
                  className="w-full"
                />
              </MonitorFilterField>

              {logDateRangeInvalid && (
                <p
                  role="alert"
                  className="text-xs font-medium text-destructive sm:col-span-2 lg:col-span-6 lg:self-center"
                >
                  A data/hora inicial deve ser anterior à data/hora final.
                </p>
              )}
            </MonitorFilterPanel>

            <MonitorTableCard
              icon={Activity}
              title="Logs de auditoria"
              description="Registro cronológico das ações realizadas pelos usuários no sistema."
              count={logsPagination?.total_items ?? logs.length}
              countLabel="registros"
              footer={
                logsPagination && (
                  <MonitorPagination
                    currentPage={logsPagination.current_page}
                    totalPages={logsPagination.total_pages}
                    totalItems={logsPagination.total_items}
                    itemLabel="logs"
                    onPrevious={() => setLogsPage((p) => p - 1)}
                    onNext={() => setLogsPage((p) => p + 1)}
                  />
                )
              }
            >
              {logsLoading ? (
                <MonitorTableState
                  variant="loading"
                  title="Carregando logs..."
                />
              ) : logs.length === 0 ? (
                <MonitorTableState
                  icon={Activity}
                  title="Nenhum log encontrado"
                  description={
                    activeLogFilterCount > 0
                      ? "Ajuste a ação, o usuário ou o período para ampliar a busca."
                      : "Ainda não há atividades registradas para exibir."
                  }
                  action={
                    activeLogFilterCount > 0 ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={resetLogFilters}
                      >
                        Limpar filtros
                      </Button>
                    ) : undefined
                  }
                />
              ) : (
                <MonitorTable>
                  <TableHeader>
                    <TableRow>
                      <TableHead>ID</TableHead>
                      <TableHead>Ação</TableHead>
                      <TableHead>Usuário</TableHead>
                      <TableHead>Detalhe</TableHead>
                      <TableHead>IP</TableHead>
                      <TableHead>Data/Hora</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {logs.map((log) => (
                      <TableRow key={log.id}>
                        <TableCell className="font-mono text-xs text-muted-foreground">
                          {log.id}
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant="outline"
                            className="border-monitor-border bg-monitor-surface font-mono text-xs tracking-wide text-monitor-accent-strong"
                          >
                            {log.action}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-sm">
                          {log.user ? (
                            <span
                              className="flex flex-col"
                              title={log.user.email}
                            >
                              <span className="leading-tight font-medium">
                                {log.user.name}
                              </span>
                              <span className="text-xs text-muted-foreground">
                                {log.user.email}
                              </span>
                            </span>
                          ) : (
                            <span className="text-muted-foreground">-</span>
                          )}
                        </TableCell>
                        <TableCell
                          className="max-w-[320px] truncate text-sm"
                          title={log.detail || ""}
                        >
                          {log.detail || "-"}
                        </TableCell>
                        <TableCell className="font-mono text-xs text-muted-foreground">
                          {log.ip || "-"}
                        </TableCell>
                        <TableCell className="text-sm whitespace-nowrap text-muted-foreground">
                          {formatDate(log.created_at)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </MonitorTable>
              )}
            </MonitorTableCard>
          </TabsContent>

          {/* Emails Tab */}
          <TabsContent value="emails" className="space-y-4">
            <MonitorFilterPanel
              activeCount={activeEmailFilterCount}
              onReset={resetEmailFilters}
              actions={
                <ExportCsvDialog
                  endpoint="/monitor/export/emails"
                  filenamePrefix="emails"
                  title="Exportar e-mails em Relatórios"
                  columns={EMAILS_EXPORT_COLUMNS}
                  initialFilters={{
                    search: emailsSearch,
                    status: emailsStatusFilter,
                    email_type: emailsTypeFilter,
                  }}
                  filters={[
                    {
                      type: "text",
                      key: "search",
                      label: "Busca (destinatário/assunto/erro)",
                      placeholder: "Filtrar...",
                    },
                    {
                      type: "select",
                      key: "status",
                      label: "Status",
                      options: EMAIL_STATUS_OPTIONS,
                    },
                    {
                      type: "select",
                      key: "email_type",
                      label: "Tipo",
                      options: EMAIL_TYPE_OPTIONS,
                    },
                    { type: "date", key: "start_date", label: "Data inicial" },
                    { type: "date", key: "end_date", label: "Data final" },
                  ]}
                />
              }
            >
              <MonitorSearchField
                id="emails-search"
                label="Buscar"
                placeholder="Buscar por destinatário, assunto ou erro..."
                value={emailsSearch}
                onChange={(value) => {
                  setEmailsSearch(value);
                  setEmailsPage(1);
                }}
                className="sm:col-span-2 lg:col-span-6"
              />
              <MonitorFilterField
                label="Status"
                htmlFor="emails-status"
                className="lg:col-span-3"
              >
                <Select
                  value={emailsStatusFilter}
                  onValueChange={(v) => {
                    setEmailsStatusFilter(v);
                    setEmailsPage(1);
                  }}
                >
                  <SelectTrigger id="emails-status" className="w-full">
                    <SelectValue placeholder="Status" />
                  </SelectTrigger>
                  <SelectContent>
                    {EMAIL_STATUS_OPTIONS.map((o) => (
                      <SelectItem key={o.value} value={o.value}>
                        {o.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </MonitorFilterField>
              <MonitorFilterField
                label="Tipo de e-mail"
                htmlFor="emails-type"
                className="lg:col-span-3"
              >
                <Select
                  value={emailsTypeFilter}
                  onValueChange={(v) => {
                    setEmailsTypeFilter(v);
                    setEmailsPage(1);
                  }}
                >
                  <SelectTrigger id="emails-type" className="w-full">
                    <SelectValue placeholder="Tipo" />
                  </SelectTrigger>
                  <SelectContent>
                    {EMAIL_TYPE_OPTIONS.map((o) => (
                      <SelectItem key={o.value} value={o.value}>
                        {o.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </MonitorFilterField>
            </MonitorFilterPanel>

            <MonitorTableCard
              icon={Mail}
              title="E-mails enviados"
              description="Histórico de notificações disparadas pelo sistema, com status e falhas de envio."
              count={emailsPagination?.total_items ?? emails.length}
              countLabel="e-mails"
              footer={
                emailsPagination && (
                  <MonitorPagination
                    currentPage={emailsPagination.current_page}
                    totalPages={emailsPagination.total_pages}
                    totalItems={emailsPagination.total_items}
                    itemLabel="e-mails"
                    onPrevious={() => setEmailsPage((p) => p - 1)}
                    onNext={() => setEmailsPage((p) => p + 1)}
                  />
                )
              }
            >
              {emailsLoading ? (
                <MonitorTableState
                  variant="loading"
                  title="Carregando e-mails..."
                />
              ) : emailsError ? (
                <MonitorTableState
                  variant="error"
                  title="Não foi possível carregar os e-mails"
                  description="Verifique a conexão com o servidor e tente novamente."
                  action={
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        void reloadEmails();
                      }}
                    >
                      Tentar novamente
                    </Button>
                  }
                />
              ) : emails.length === 0 ? (
                <MonitorTableState
                  icon={Mail}
                  title="Nenhum e-mail encontrado"
                  description={
                    activeEmailFilterCount > 0
                      ? "Ajuste os filtros de status e tipo para ampliar a busca."
                      : "Ainda não há e-mails registrados para exibir."
                  }
                  action={
                    activeEmailFilterCount > 0 ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={resetEmailFilters}
                      >
                        Limpar filtros
                      </Button>
                    ) : undefined
                  }
                />
              ) : (
                <MonitorTable>
                  <TableHeader>
                    <TableRow>
                      <TableHead>ID</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Tipo</TableHead>
                      <TableHead>Destinatário</TableHead>
                      <TableHead>Assunto</TableHead>
                      <TableHead>Erro</TableHead>
                      <TableHead>ID Compart.</TableHead>
                      <TableHead>Data/Hora</TableHead>
                      <TableHead className="text-right">Ações</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {emails.map((email) => (
                      <TableRow key={email.id}>
                        <TableCell className="font-mono text-xs text-muted-foreground">
                          {email.id}
                        </TableCell>
                        <TableCell>
                          {getEmailStatusBadge(email.status)}
                        </TableCell>
                        <TableCell className="text-sm">
                          {getEmailTypeLabel(email.email_type)}
                        </TableCell>
                        <TableCell
                          className="max-w-[220px] truncate text-sm"
                          title={email.to_email}
                        >
                          {email.to_email}
                        </TableCell>
                        <TableCell
                          className="max-w-[240px] truncate text-sm"
                          title={email.subject}
                        >
                          {email.subject || "-"}
                        </TableCell>
                        <TableCell
                          className="max-w-[320px] truncate text-sm"
                          title={email.error_message || ""}
                        >
                          {email.error_code || email.error_message ? (
                            <span className="text-destructive">
                              {email.error_code
                                ? `[${email.error_code}] `
                                : ""}
                              {email.error_message || ""}
                            </span>
                          ) : (
                            <span className="text-muted-foreground">-</span>
                          )}
                        </TableCell>
                        <TableCell className="font-mono text-xs text-muted-foreground">
                          {email.share_id ?? "-"}
                        </TableCell>
                        <TableCell className="text-sm whitespace-nowrap text-muted-foreground">
                          {formatDate(email.created_at)}
                        </TableCell>
                        <TableCell className="text-right">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="text-monitor-accent-strong hover:bg-monitor-surface hover:text-monitor-accent-strong"
                            onClick={() => setSelectedEmailId(email.id)}
                            aria-label={`Visualizar e-mail ${email.id}`}
                          >
                            <Eye className="h-4 w-4" aria-hidden="true" />
                            Visualizar
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </MonitorTable>
              )}
            </MonitorTableCard>

            <EmailDetailDialog
              emailId={selectedEmailId}
              onClose={() => setSelectedEmailId(null)}
              renderStatusBadge={getEmailStatusBadge}
              getTypeLabel={getEmailTypeLabel}
            />
          </TabsContent>

          {/* Tracking Tab */}
          <TabsContent value="tracking" className="space-y-4">
            <section className="overflow-hidden rounded-xl border border-border/70 bg-card shadow-sm">
              <div className="flex items-center gap-3 border-b border-border/60 px-5 py-4">
                <span
                  aria-hidden="true"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-monitor-surface text-monitor-accent-strong ring-1 ring-monitor-border"
                >
                  <Search className="h-5 w-5" />
                </span>
                <div className="min-w-0 space-y-0.5">
                  <h2 className="text-base leading-tight font-semibold text-card-foreground">
                    Rastreamento de usuário
                  </h2>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    Informe o e-mail do usuário para ver todo o histórico de
                    atividades.
                  </p>
                </div>
              </div>

              <form
                className="monitor-filters flex flex-col gap-3 p-4 sm:flex-row sm:items-end"
                onSubmit={(event) => {
                  event.preventDefault();
                  void loadTracking();
                }}
              >
                <MonitorSearchField
                  id="tracking-email"
                  type="email"
                  label="E-mail do usuário"
                  placeholder="usuario@petrobras.com.br"
                  value={trackingUserEmail}
                  onChange={setTrackingUserEmail}
                  className="w-full sm:max-w-md"
                />
                <Button
                  type="submit"
                  disabled={trackingLoading}
                  className="gap-2"
                >
                  {trackingLoading ? (
                    <RefreshCw
                      className="h-4 w-4 animate-spin"
                      aria-hidden="true"
                    />
                  ) : (
                    <Search className="h-4 w-4" aria-hidden="true" />
                  )}
                  Buscar
                </Button>
              </form>

              {trackingError && (
                <p role="alert" className="px-4 pb-4 text-sm text-destructive">
                  {trackingError}
                </p>
              )}
            </section>

            {trackingData && (
              <div className="space-y-6">
                {/* User Info */}
                <section className="overflow-hidden rounded-xl border border-border/70 bg-card text-card-foreground shadow-sm">
                  <div className="flex items-center gap-3 border-b border-border/60 px-5 py-4">
                    <span
                      aria-hidden="true"
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-monitor-surface text-monitor-accent-strong ring-1 ring-monitor-border"
                    >
                      <User className="h-5 w-5" />
                    </span>
                    <div className="min-w-0 space-y-0.5">
                      <h2 className="text-base leading-tight font-semibold text-card-foreground">
                        Dados do usuário
                      </h2>
                      <p className="text-xs leading-relaxed text-muted-foreground">
                        Identificação, vínculo e último acesso do usuário
                        rastreado.
                      </p>
                    </div>
                  </div>

                  <dl className="grid gap-x-6 gap-y-5 p-5 sm:grid-cols-2 lg:grid-cols-4">
                    <div className="space-y-1">
                      <dt className="text-xs font-medium text-muted-foreground">
                        Nome
                      </dt>
                      <dd className="text-sm font-medium text-pretty">
                        {trackingData.user.name}
                      </dd>
                    </div>
                    <div className="space-y-1">
                      <dt className="text-xs font-medium text-muted-foreground">
                        Email
                      </dt>
                      <dd className="text-sm font-medium break-all">
                        {trackingData.user.email}
                      </dd>
                    </div>
                    <div className="space-y-1">
                      <dt className="text-xs font-medium text-muted-foreground">
                        Tipo
                      </dt>
                      <dd>
                        <Badge
                          variant={
                            trackingData.user.type === "internal"
                              ? "default"
                              : "secondary"
                          }
                        >
                          {trackingData.user.type === "internal"
                            ? "Interno"
                            : "Externo"}
                        </Badge>
                      </dd>
                    </div>
                    <div className="space-y-1">
                      <dt className="text-xs font-medium text-muted-foreground">
                        Status
                      </dt>
                      <dd>
                        <Badge
                          variant={
                            trackingData.user.status ? "default" : "secondary"
                          }
                        >
                          {trackingData.user.status ? "Ativo" : "Inativo"}
                        </Badge>
                      </dd>
                    </div>
                    <div className="space-y-1">
                      <dt className="text-xs font-medium text-muted-foreground">
                        Departamento
                      </dt>
                      <dd className="text-sm font-medium">
                        {trackingData.user.department || "-"}
                      </dd>
                    </div>
                    <div className="space-y-1">
                      <dt className="text-xs font-medium text-muted-foreground">
                        Cargo
                      </dt>
                      <dd className="text-sm font-medium">
                        {trackingData.user.job_title || "-"}
                      </dd>
                    </div>
                    <div className="space-y-1">
                      <dt className="text-xs font-medium text-muted-foreground">
                        Gestor
                      </dt>
                      <dd className="text-sm font-medium">
                        {trackingData.user.is_supervisor ? "Sim" : "Não"}
                      </dd>
                    </div>
                    <div className="space-y-1">
                      <dt className="text-xs font-medium text-muted-foreground">
                        Monitor
                      </dt>
                      <dd className="text-sm font-medium">
                        {trackingData.user.is_admin ? "Sim" : "Não"}
                      </dd>
                    </div>
                    <div className="space-y-1">
                      <dt className="text-xs font-medium text-muted-foreground">
                        Criado em
                      </dt>
                      <dd className="text-sm font-medium tabular-nums">
                        {formatDate(trackingData.user.created_at)}
                      </dd>
                    </div>
                    <div className="space-y-1">
                      <dt className="text-xs font-medium text-muted-foreground">
                        Último login
                      </dt>
                      <dd className="text-sm font-medium tabular-nums">
                        {formatDate(trackingData.user.last_login)}
                      </dd>
                    </div>
                  </dl>
                </section>

                {/* Stats */}
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <StatCard
                    title="Compartilhamentos criados"
                    value={trackingData.stats.total_shares_created}
                    icon={<Share2 className="h-6 w-6 text-white" />}
                    gradient="bg-gradient-to-br from-primary to-secondary"
                  />
                  <StatCard
                    title="Compartilhamentos aprovados"
                    value={trackingData.stats.total_shares_approved}
                    icon={<CheckCircle className="h-6 w-6 text-white" />}
                    gradient="bg-gradient-to-br from-green-500 to-emerald-500"
                  />
                  <StatCard
                    title="Arquivos enviados"
                    value={trackingData.stats.total_files_uploaded}
                    icon={<HardDrive className="h-6 w-6 text-white" />}
                    gradient="bg-gradient-to-br from-secondary to-[#0055aa]"
                  />
                  <StatCard
                    title="Logs registrados"
                    value={trackingData.stats.total_logs}
                    icon={<Activity className="h-6 w-6 text-white" />}
                    gradient="bg-gradient-to-br from-yellow-500 to-orange-500"
                  />
                </div>

                {/* Shares Created */}
                {trackingData.shares_created.length > 0 && (
                  <MonitorTableCard
                    icon={Share2}
                    title="Compartilhamentos criados"
                    description="Envios de arquivos realizados por este usuário."
                    count={trackingData.shares_created.length}
                    countLabel="compartilhamentos"
                  >
                    <MonitorTable>
                      <TableHeader>
                        <TableRow>
                          <TableHead>ID</TableHead>
                          <TableHead>Nome</TableHead>
                          <TableHead>Destinatário</TableHead>
                          <TableHead>Status</TableHead>
                          <TableHead>Criado em</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {trackingData.shares_created.map((s) => (
                          <TableRow key={s.id}>
                            <TableCell className="font-mono text-xs text-muted-foreground">
                              {s.id}
                            </TableCell>
                            <TableCell
                              className="max-w-[220px] truncate font-medium"
                              title={s.name || undefined}
                            >
                              {s.name || "-"}
                            </TableCell>
                            <TableCell className="text-sm">
                              {s.external_email}
                            </TableCell>
                            <TableCell>
                              {getStatusBadge(s.status)}
                            </TableCell>
                            <TableCell className="text-sm text-muted-foreground">
                              {formatDate(s.created_at)}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </MonitorTable>
                  </MonitorTableCard>
                )}

                {/* Recent Logs */}
                {trackingData.recent_logs.length > 0 && (
                  <MonitorTableCard
                    icon={Activity}
                    title="Logs recentes"
                    description="Últimos 100 eventos registrados para este usuário."
                    count={trackingData.recent_logs.length}
                    countLabel="registros"
                  >
                    <ScrollArea className="h-[320px]">
                      <MonitorTable>
                        <TableHeader>
                          <TableRow>
                            <TableHead>ID</TableHead>
                            <TableHead>Ação</TableHead>
                            <TableHead>Detalhe</TableHead>
                            <TableHead>IP</TableHead>
                            <TableHead>Data/Hora</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {trackingData.recent_logs.map((log) => (
                            <TableRow key={log.id}>
                              <TableCell className="font-mono text-xs text-muted-foreground">
                                {log.id}
                              </TableCell>
                              <TableCell>
                                <Badge
                                  variant="outline"
                                  className="border-monitor-border bg-monitor-surface font-mono text-xs tracking-wide text-monitor-accent-strong"
                                >
                                  {log.action}
                                </Badge>
                              </TableCell>
                              <TableCell
                                className="max-w-[320px] truncate text-sm"
                                title={log.detail || ""}
                              >
                                {log.detail || "-"}
                              </TableCell>
                              <TableCell className="font-mono text-xs text-muted-foreground">
                                {log.ip || "-"}
                              </TableCell>
                              <TableCell className="text-sm whitespace-nowrap text-muted-foreground">
                                {formatDate(log.created_at)}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </MonitorTable>
                    </ScrollArea>
                  </MonitorTableCard>
                )}
              </div>
            )}
          </TabsContent>
        </Tabs>
      </main>

      <ScrollToTop />
    </div>
  );
}

export default function MonitorPage() {
  return (
    <ProtectedRoute
      allowedUserTypes={["auditor"]}
      requiredPermissions={["audit:read"]}
    >
      <MonitorContent />
    </ProtectedRoute>
  );
}
