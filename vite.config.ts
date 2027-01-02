import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react({ jsxImportSource: "@/i18n" })],
  resolve: { alias: { "@/i18n": fileURLToPath(new URL("./i18n", import.meta.url)) } },
  server: { watch: {
    ignored: ["**/qa-artifacts/**", "**/outputs/**", "**/.wrangler/**"],
  } },
});
