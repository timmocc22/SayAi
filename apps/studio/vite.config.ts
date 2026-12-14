import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const apiOrigin = process.env.SAYAI_API_ORIGIN || "http://127.0.0.1:8787";
const studioPort = Number(process.env.SAYAI_STUDIO_PORT || "5173");

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  server: {
    host: "127.0.0.1",
    port: Number.isFinite(studioPort) ? studioPort : 5173,
    strictPort: true,
    proxy: {
      "/api": {
        target: apiOrigin,
        timeout: 240_000,
        proxyTimeout: 240_000,
      },
      "/files": apiOrigin,
    },
  },
});
