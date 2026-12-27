import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Same "@/..." path alias as tsconfig.json, so tests can import viewer code
// that uses it.
export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
});
