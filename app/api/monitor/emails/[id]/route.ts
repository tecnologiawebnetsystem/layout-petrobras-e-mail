import { NextRequest } from "next/server"
import { proxyGET } from "@/lib/api/route-handler-utils"

/** GET /api/monitor/emails/[id] → GET /api/v1/monitor/emails/{id} */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  return proxyGET(request, `/api/v1/monitor/emails/${encodeURIComponent(id)}`, {
    errorCode: "NOT_FOUND",
    errorMessage: "E-mail não encontrado",
  })
}
