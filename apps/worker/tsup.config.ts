import { defineConfig } from "tsup";

export default defineConfig([
  {
    entry: ["src/main.ts"],
    format: ["esm"],
    target: "node24",
    outDir: "dist",
    clean: true,
    sourcemap: true,
    noExternal: [/^@verasjuris\//],
    splitting: false,
  },
  {
    entry: { vercel: "src/vercel.ts" },
    format: ["cjs"],
    target: "node24",
    outDir: "dist",
    clean: false,
    sourcemap: true,
    // O pacote publicado não leva node_modules: tudo precisa ir embutido.
    noExternal: [/.*/],
    splitting: false,
    outExtension: () => ({ js: ".cjs" }),
  },
]);
