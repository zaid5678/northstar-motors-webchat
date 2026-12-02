import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// Prototype only: every figure comes from src/data/demo.ts. Nothing calls the webchat or platform.
export default defineConfig({
  plugins: [react()],
  server: { port: 4030, strictPort: true },
  preview: { port: 4030, strictPort: true },
  test: {
    environment: "jsdom",
    globals: true,
    include: ["tests/**/*.test.ts?(x)"],
    setupFiles: ["tests/setup.ts"],
  },
});
