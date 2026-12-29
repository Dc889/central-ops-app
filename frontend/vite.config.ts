/// <reference types="vitest" />
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

// 本地开发：前端 5173，/api 转发到模拟服务 4010（接口契约 1.1）。
export default defineConfig({
  plugins: [react()],
  resolve: { preserveSymlinks: true },
  server: {
    port: 5173,
    strictPort: true,
    proxy: { "/api": { target: loadEnv("development", ".", "MOCK_").MOCK_BASE || "http://127.0.0.1:4010", changeOrigin: false } },
  },
  test: {
    environment: "jsdom",
    globals: true,
    testTimeout: 20000,
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
  },
});
