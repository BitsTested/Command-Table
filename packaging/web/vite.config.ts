import { defineConfig } from "vite";
import tailwind from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";

export default defineConfig({
  root: resolve("packaging/web"),
  publicDir: resolve("public"),
  resolve: { alias: { "@": resolve("src") } },
  plugins: [tailwind(), react()],
  build: { outDir: resolve("dist/device"), emptyOutDir: true },
});
