import { resolve } from "node:path";
import { defineConfig } from "vite";
import dts from "vite-plugin-dts";

export default defineConfig({
  plugins: [
    dts({
      tsconfigPath: resolve(__dirname, "./tsconfig.json"),
      include: ["src/**/*.ts"],
      insertTypesEntry: true,
      rollupTypes: false,
      // Keep `@pipewave/core` as a package import in the emitted .d.ts. Without this the
      // tsconfig path mapping is rewritten to `../../core/src`, which is not published.
      aliasesExclude: ["@pipewave/core"],
    }),
  ],
  build: {
    lib: {
      entry: resolve(__dirname, "src/index.ts"),
      formats: ["es"],
      fileName: () => "index.es.js",
    },
    copyPublicDir: false,
    rollupOptions: {
      external: ["vue", "@pipewave/core"],
    },
  },
  resolve: {
    alias: {
      "@": resolve(__dirname, "./src"),
    },
  },
});
