import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const root = fileURLToPath(new URL(".", import.meta.url));

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": root,
      // В Next.js пакет "server-only" резолвится через условие react-server.
      // В Vitest подменяем его пустой заглушкой.
      "server-only": `${root}tests/stubs/server-only.ts`,
    },
  },
  test: {
    // Компонентные тесты идут в jsdom; серверные файлы помечены
    // директивой `// @vitest-environment node`.
    environment: "jsdom",
    setupFiles: ["./tests/setup.ts"],
    include: ["tests/**/*.test.{ts,tsx}"],
    css: false,
    restoreMocks: true,
    unstubGlobals: true,
    unstubEnvs: true,
  },
});
