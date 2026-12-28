import { NextRequest } from "next/server"
import { proxyGET } from "@/lib/api/route-handler-utils"

/** GET /api/monitor/tracking/by-email?email=... → GET /api/v1/monitor/tracking/by-email?email=... */
export async function GET(request: NextRequest) {
  return proxyGET(request, "/api/v1/monitor/tracking/by-email")
}
