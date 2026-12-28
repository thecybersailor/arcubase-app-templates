import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { resolve } from "node:path";
import { readFileSync } from "node:fs";

const { MES_TLS_CERT, MES_TLS_KEY } = process.env;
const https =
  MES_TLS_CERT && MES_TLS_KEY
    ? { cert: readFileSync(MES_TLS_CERT), key: readFileSync(MES_TLS_KEY) }
    : undefined;

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": resolve(import.meta.dirname, "src") } },
  server: { host: "0.0.0.0", https },
  preview: { host: "0.0.0.0", https },
});
