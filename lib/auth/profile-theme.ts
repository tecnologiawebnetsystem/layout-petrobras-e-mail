import type { ElementType } from "react"
import { Briefcase, Eye, ShieldAlert } from "lucide-react"

// ─── Tema por perfil ──────────────────────────────────────────────────────────
// Cores institucionais Petrobras:
//   Verde   #00A859 / dark #008A48
//   Amarelo #FDB913
//   Azul    #003F7F / light #0055AA
//   Grafite #2F4F4F (perfil Gestor)

export type ProfileTheme = {
  label: string
  Icon: ElementType
  /** Estilo inline do cabeçalho gradiente */
  headerStyle: React.CSSProperties
  /** Fundo e texto do item ativo no painel lateral (tom do perfil, com variantes para tema escuro) */
  sidebarActiveStyle: React.CSSProperties
  /** Classes Tailwind para anel do avatar */
  avatarRingClass: string
  /** Estilo inline do anel do avatar (cor) */
  avatarRingStyle: React.CSSProperties
  /** Classes Tailwind para item ativo */
  activeClass: string
  /** Estilo inline para texto/bg ativo */
  activeStyle: React.CSSProperties
  /** Classes Tailwind para hover dos itens */
  hoverClass: string
  /** Cor inline do ponto indicador */
  dotStyle: React.CSSProperties
  /** Texto da badge de label (cor inline) */
  badgeStyle: React.CSSProperties
}

export function getProfileTheme(userType: string | undefined): ProfileTheme {
  switch (userType) {
    case "supervisor":
      // Gestor → #2F4F4F (dark slate green)
      return {
        label: "Gestor",
        Icon: ShieldAlert,
        headerStyle: { background: "linear-gradient(135deg, #1e3535 0%, #2f4f4f 55%, #3d6666 100%)" },
        sidebarActiveStyle: {
          backgroundColor: "var(--sidebar-active-bg-slate)",
          color: "var(--sidebar-active-fg-slate)",
        },
        avatarRingClass: "ring-2 ring-offset-1",
        avatarRingStyle: { "--tw-ring-color": "#2f4f4f" } as React.CSSProperties,
        activeClass: "font-semibold",
        activeStyle: { backgroundColor: "rgba(47,79,79,0.10)", color: "#1e3535" },
        hoverClass: "transition-all duration-150",
        dotStyle: { backgroundColor: "#2f4f4f" },
        badgeStyle: { color: "#1e3535" },
      }
    case "auditor":
      // Monitor → Azul Petrobras
      return {
        label: "Monitor",
        Icon: Eye,
        headerStyle: { background: "linear-gradient(135deg, #003f7f 0%, #0055aa 55%, #1a6fbb 100%)" },
        sidebarActiveStyle: {
          backgroundColor: "var(--sidebar-active-bg-blue)",
          color: "var(--sidebar-active-fg-blue)",
        },
        avatarRingClass: "ring-2 ring-offset-1",
        avatarRingStyle: { "--tw-ring-color": "#0055aa" } as React.CSSProperties,
        activeClass: "font-semibold",
        activeStyle: { backgroundColor: "rgba(0,63,127,0.10)", color: "#003f7f" },
        hoverClass: "transition-all duration-150",
        dotStyle: { backgroundColor: "#0055aa" },
        badgeStyle: { color: "#003f7f" },
      }
    default:
      // Remetente / internal → Verde Petrobras
      return {
        label: "Remetente",
        Icon: Briefcase,
        headerStyle: { background: "linear-gradient(135deg, #008a48 0%, #00a859 55%, #00c46a 100%)" },
        sidebarActiveStyle: {
          backgroundColor: "var(--sidebar-active-bg-green)",
          color: "var(--sidebar-active-fg-green)",
        },
        avatarRingClass: "ring-2 ring-offset-1",
        avatarRingStyle: { "--tw-ring-color": "#00a859" } as React.CSSProperties,
        activeClass: "font-semibold",
        activeStyle: { backgroundColor: "rgba(0,168,89,0.10)", color: "#006636" },
        hoverClass: "transition-all duration-150",
        dotStyle: { backgroundColor: "#00a859" },
        badgeStyle: { color: "#006636" },
      }
  }
}
