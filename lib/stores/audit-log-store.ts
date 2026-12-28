import { create } from "zustand"
import { persist } from "zustand/middleware"

export type LogAction =
  | "login"
  | "logout"
  | "upload"
  | "approve"
  | "reject"
  | "download"
  | "access"
  | "expiration_change"
  | "zip_validation"
  | "file_expired"
  | "cancel"
  | "generate_otp"
  | "otp_expired"
  | "otp_max_attempts"
  | "otp_invalid"
  | "otp_validated"

export type LogLevel = "info" | "warning" | "error" | "success"

export interface AuditLog {
  id: string
  timestamp: string
  action: LogAction
  level: LogLevel
  user: {
    id: string
    name: string
    email: string
    type: "internal" | "external" | "supervisor" | "auditor"
    employeeId?: string
  }
  details: {
    targetId?: string
    targetName?: string
    description: string
    ipAddress?: string
    metadata?: Record<string, unknown>
  }
}

interface AuditLogState {
  logs: AuditLog[]

  addLog: (log: Omit<AuditLog, "id" | "timestamp">) => void
  getLogsByUser: (userId: string) => AuditLog[]
  getLogsByAction: (action: LogAction) => AuditLog[]
  getLogsByTarget: (targetId: string) => AuditLog[]
  getRecentLogs: (limit?: number) => AuditLog[]
  clearLogs: () => void
  exportLogs: () => string
}

export const useAuditLogStore = create<AuditLogState>()(
  persist(
    (set, get) => ({
      logs: [],

      addLog: (log) => {
        const newLog: AuditLog = {
          ...log,
          id: `log-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
          timestamp: new Date().toISOString(),
        }

        set((state) => ({
          logs: [newLog, ...state.logs],
        }))
      },

      getLogsByUser: (userId) => {
        return get().logs.filter((log) => log.user.id === userId)
      },

      getLogsByAction: (action) => {
        return get().logs.filter((log) => log.action === action)
      },

      getLogsByTarget: (targetId) => {
        return get().logs.filter(
          (log) => log.details.targetId === targetId
        )
      },

      getRecentLogs: (limit = 50) => {
        return get().logs.slice(0, limit)
      },

      clearLogs: () => {
        set({ logs: [] })
      },

      exportLogs: () => {
        const logs = get().logs
        return JSON.stringify(logs, null, 2)
      },
    }),
    {
      name: "petrobras-audit-logs",
    },
  ),
)
