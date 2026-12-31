import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { resolve } from "node:path";
import { readFileSync } from "node:fs";

const { ERP_TLS_CERT, ERP_TLS_KEY } = process.env;
const https =
  ERP_TLS_CERT && ERP_TLS_KEY
    ? { cert: readFileSync(ERP_TLS_CERT), key: readFileSync(ERP_TLS_KEY) }
    : undefined;

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": resolve(import.meta.dirname, "src") } },
  server: { host: "0.0.0.0", https },
  preview: { host: "0.0.0.0", https },
});
