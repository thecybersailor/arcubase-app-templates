import { defineConfig, loadEnv, type Plugin } from "vite"
import react from "@vitejs/plugin-react"
import tailwindcss from "@tailwindcss/vite"
import { resolve } from "node:path"

function demo(): Plugin {
  return {
    name: "local-merchant-demo",
    apply: "serve",
    configureServer(server) {
      let demo:
        | Promise<(method: string, args: Record<string, unknown>) => Promise<unknown>>
        | undefined
      server.middlewares.use("/__demo", async (req, res) => {
        res.setHeader("Content-Type", "application/json")
        try {
          if (req.method !== "POST") throw Error("POST required")
          let body = ""
          req.setEncoding("utf8")
          for await (const chunk of req) {
            body += chunk
            if (body.length > 1048576) throw Error("Request too large")
          }
          const { method, args } = JSON.parse(body, (_, v) =>
            v && typeof v.$bigint === "string" ? BigInt(v.$bigint) : v,
          )
          demo ??= server.ssrLoadModule("/test/demo.ts").then((m) => m.createDemo())
          const value = await (await demo)(method, args)
          res.end(
            JSON.stringify({ value }, (_, v) =>
              typeof v === "bigint" ? { $bigint: v.toString() } : v,
            ),
          )
        } catch (e) {
          res.end(
            JSON.stringify({ error: e instanceof Error ? e.message : "Invalid demo request" }),
          )
        }
      })
    },
  }
}
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd())
  return {
    plugins: [
      react(),
      tailwindcss(),
      !env.VITE_ARCUBASE_URL &&
        !env.VITE_AUTH_ISSUER &&
        !env.VITE_AUTH_CLIENT_ID &&
        mode === "development" &&
        demo(),
    ],
    resolve: { alias: { "@": resolve(process.cwd(), "src") } },
    server: {
      host: "0.0.0.0",
      fs: {
        deny: [
          ".env",
          ".env.*",
          "*.{crt,pem}",
          "**/.git/**",
          "**/.arcubase/**",
          "**/.local-artifacts/**",
          "**/.npmrc",
        ],
      },
    },
    preview: { host: "0.0.0.0" },
  }
})
