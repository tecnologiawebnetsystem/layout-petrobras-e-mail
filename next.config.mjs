/** @type {import('next').NextConfig} */
const isDev = process.env.NODE_ENV === "development";
const connectOrigins = [
  "https://scac-dsv.petrobras.com.br",
  "https://scac-hmg.petrobras.com.br",
  "https://scac-internal-hmg.petrobras.com.br",
  "https://scac-tst.petrobras.com.br",
  "https://scac.petrobras.com.br",
  "https://fwca-apps.petrobras.com.br",
  "https://authz.petrobras.com.br",
].join(" ");

const nextConfig = {
  // Gera output standalone para deploy em container Docker
  output: "standalone",
  typescript: {
    ignoreBuildErrors: false,
  },
  images: {
    unoptimized: true,
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          {
            key: "Content-Security-Policy",
            value: [
              "default-src 'self'",
              // Turbopack/React em dev usa eval() para hot-reload e reconstrução de callstacks.
              // 'unsafe-eval' é incluído APENAS em desenvolvimento — nunca em produção.
              isDev
                ? "script-src 'self' 'unsafe-inline' 'unsafe-eval'"
                : "script-src 'self' 'unsafe-inline'",
              "style-src 'self' 'unsafe-inline'",
              "img-src 'self' data: blob: https:",
              "font-src 'self' data:",
              // Em dev adiciona localhost para o Turbopack (HMR / WebSocket)
              isDev
                ? `connect-src 'self' http://localhost:* ws://localhost:* https://graph.microsoft.com https://login.microsoftonline.com https://*.msauth.net https://*.msauthimages.net https://*.aadrm.com https://api.aadrm.com https://*.informationprotection.azure.com ${connectOrigins}`
                : `connect-src 'self' https://graph.microsoft.com https://login.microsoftonline.com https://*.msauth.net https://*.msauthimages.net https://*.aadrm.com https://api.aadrm.com https://*.informationprotection.azure.com ${connectOrigins}`,
              "frame-src 'self' https://login.microsoftonline.com",
            ].join("; "),
          },
          // HSTS
          {
            key: "Strict-Transport-Security",
            value: "max-age=31536000; includeSubDomains",
          },

          // Anti MIME sniffing
          {
            key: "X-Content-Type-Options",
            value: "nosniff",
          },

          // Clickjacking
          {
            key: "X-Frame-Options",
            value: "DENY",
          },

          // Referrer policy
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },

          // Permissões de browser
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
