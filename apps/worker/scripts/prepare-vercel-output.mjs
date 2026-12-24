#!/usr/bin/env node
/**
 * Empacota dist/vercel.cjs no Build Output API v3 da Vercel (apps/worker/.vercel/output).
 *
 * O `builds` antigo do vercel.json fazia a Vercel ignorar o buildCommand e publicar um
 * pacote vazio: toda rota respondia 404. Aqui o build falha se a função não carregar.
 */
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const workerRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const artifact = path.join(workerRoot, "dist", "vercel.cjs");
const output = path.join(workerRoot, ".vercel", "output");
const func = path.join(output, "functions", "index.func");

function fail(message) {
  console.error(`prepare-vercel-output: ${message}`);
  process.exit(1);
}
const json = (file, value) => writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);

if (!existsSync(artifact)) fail(`artefato ausente: ${artifact}`);
rmSync(output, { recursive: true, force: true });
mkdirSync(func, { recursive: true });
mkdirSync(path.join(output, "static"), { recursive: true });
cpSync(artifact, path.join(func, "index.cjs"));
json(path.join(func, "package.json"), { type: "commonjs", private: true });

// O Ajv gera `require("ajv/dist/runtime/...")` em tempo de execução: precisa existir no pacote.
const store = path.join(workerRoot, "..", "..", "node_modules", ".pnpm");
for (const name of ["ajv", "ajv-formats"]) {
  const entry = readdirSync(store)
    .filter((item) => item.startsWith(`${name}@`))
    .sort()
    .at(-1);
  if (!entry) fail(`pacote ${name} não encontrado`);
  cpSync(path.join(store, entry, "node_modules", name), path.join(func, "node_modules", name), {
    recursive: true,
    dereference: true,
  });
}

json(path.join(func, ".vc-config.json"), {
  runtime: "nodejs24.x",
  handler: "index.cjs",
  launcherType: "Nodejs",
  shouldAddHelpers: false,
  // O DJEN só aceita IP brasileiro.
  regions: ["gru1"],
  maxDuration: 300,
});
json(path.join(output, "config.json"), { version: 3, routes: [{ src: "/(.*)", dest: "/" }] });

try {
  const mod = createRequire(import.meta.url)(path.join(func, "index.cjs"));
  if (typeof mod?.default !== "function") fail("index.cjs não exporta o handler");
} catch (error) {
  fail(`handler não carrega: ${error instanceof Error ? error.message : String(error)}`);
}
console.log(JSON.stringify({ ok: true, function: "functions/index.func", regions: ["gru1"] }));
