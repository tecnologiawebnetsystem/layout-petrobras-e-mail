import { NextRequest } from "next/server"
import { proxyJSON } from "@/lib/api/route-handler-utils"

/** POST /api/monitor/users/[id]/force-lookup-manager → POST /api/v1/monitor/users/{id}/force-lookup-manager */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params
  return proxyJSON(
    "POST",
    request,
    `/api/v1/monitor/users/${encodeURIComponent(id)}/force-lookup-manager`,
    {
      errorCode: "FORCE_LOOKUP_FAILED",
      errorMessage: "Erro ao forcar lookup do gestor",
    },
  )
}
