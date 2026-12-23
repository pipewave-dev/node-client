import { resolve } from "node:path";
import { defineConfig } from "vite";
import dts from "vite-plugin-dts";

export default defineConfig({
  plugins: [
    dts({
      tsconfigPath: resolve(__dirname, "./tsconfig.json"),
      include: ["src/**/*.ts", "src/**/*.tsx"],
      insertTypesEntry: true,
      rollupTypes: false,
      // Keep `@pipewave/core` as a package import in the emitted .d.ts. Without this the
      // tsconfig path mapping is rewritten to `../../core/src`, which is not published.
      aliasesExclude: ["@pipewave/core"],
    }),
  ],
  // The classic transform calls `createElement`, which every supported React version has.
  // The automatic one imports `react/jsx-runtime`, which webpack 5 and Node cannot resolve
  // in React 17, because that version has no `exports` map.
  esbuild: {
    jsx: "transform",
    jsxFactory: "_createElement",
    jsxFragment: "_Fragment",
    jsxInject: "import { createElement as _createElement, Fragment as _Fragment } from 'react'",
  },
  build: {
    lib: {
      entry: resolve(__dirname, "src/index.ts"),
      formats: ["es"],
      fileName: () => "index.es.js",
    },
    copyPublicDir: false,
    rollupOptions: {
      external: ["react", "react-dom", "@pipewave/core"],
    },
  },
  resolve: {
    alias: {
      "@": resolve(__dirname, "./src"),
    },
  },
});
