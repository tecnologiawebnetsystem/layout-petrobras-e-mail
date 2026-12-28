import { NextRequest } from "next/server"
import { proxyDownload } from "@/lib/api/route-handler-utils"

/** GET /api/monitor/export/emails → CSV de e-mails registrados (Monitor). */
export async function GET(request: NextRequest) {
  return proxyDownload(request, "/api/v1/monitor/export/emails.csv", {
    fallbackContentType: "text/csv; charset=utf-8",
    fallbackFilename: "emails.csv",
    errorCode: "EXPORT_EMAILS_FAILED",
  })
}
