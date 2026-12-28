import { NextRequest } from "next/server"
import { proxyGET } from "@/lib/api/route-handler-utils"

/** GET /api/monitor/dashboard → GET /api/v1/monitor/dashboard */
export async function GET(request: NextRequest) {
  return proxyGET(request, "/api/v1/monitor/dashboard")
}
