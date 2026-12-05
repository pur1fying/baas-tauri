import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  define: {
    __WITH_WEBUI__: true,
    __WITH_TAURI_MODE__: false,
    __WITH_TAURI__: false,
    __WITH_ANDROID__: false,
    __APP_VERSION__: JSON.stringify("0.0.13-0.post.1"),
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
  },
  test: {
    include: ["tests/autofight/**/*.test.ts"],
    environment: "node",
  },
});
