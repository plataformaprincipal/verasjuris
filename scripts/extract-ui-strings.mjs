#!/usr/bin/env node
/**
 * Junta os textos da interface em português para a tradução. Só o que está no código entra na lista:
 * dado de cliente, documento e conversa nunca são enviados para traduzir.
 * Uso: node scripts/extract-ui-strings.mjs
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const SOURCES = [
  "apps/web/src",
  "apps/api/src/modules",
  "packages/validation/src",
  "packages/types/src",
  "packages/notifications/src",
  "packages/ui/src",
  "packages/email/src",
  "packages/ai/src/integration-hub",
];
/** Textos legais ficam no idioma original. */
const SKIP =
  /\.(test|fixtures|d)\.tsx?$|[\\/](legal-documents?|i18n|demo-data|seeds|legal)[\\/.]|app[\\/](politicas|termos|politica-|documentos-legais)|demo\.local/;
/** Instruções para a IA e corpo de e-mail técnico não aparecem na tela. */
const CODE_CALLS =
  /^(import|require|console|t|get|set|has|sql|querySelector|addEventListener|startsWith|endsWith|includes|split|join|replace|replaceAll|test|match|describe|it)$/;
const ATTRS =
  /^(aria-label|aria-description|title|placeholder|label|alt|description|caption|legend|hint|help|helper|error|emptyLabel|loadingLabel|actionLabel|message|summary|lead|eyebrow)$/;

const out = new Set();
const clean = (text) => text.replace(/\s+/g, " ").trim();
function keep(raw, visible) {
  const text = clean(raw);
  if (text.length < 2 || text.length > 600) return;
  const words = text.replace(/\{\d+\}/g, "").trim();
  if (!/\p{L}{2}/u.test(words)) return;
  if (!visible) {
    // Fora do JSX, só o que parece frase: acento, ou espaço com letra maiúscula no começo.
    if (/^[a-z0-9_.:/#?&=%{}[\]()*+|\\^$@,;<>"'`~!-]+$/.test(text)) return;
    if (/^[A-Z0-9_]+$/.test(text)) return;
    if (!/[ À-ÿ]/.test(text) && !/^\p{Lu}\p{Ll}{2,}$/u.test(text)) return;
    if (/^(vj-|M\d|https?:|SELECT|INSERT|UPDATE|DELETE|<|\{")/i.test(text)) return;
    if (/\bvj-[a-z]/.test(text) || /^[a-z_]+\(|<=|=>|::|\bselect\b.*\bfrom\b/.test(text)) return;
  }
  out.add(text);
}
function template(node) {
  let text = node.head.text;
  node.templateSpans.forEach((span, i) => {
    text += `{${i}}${span.literal.text}`;
  });
  return text;
}
function visit(node, source) {
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node) || ts.isTypeNode(node)) return;
  if (ts.isJsxText(node)) {
    // Mesma regra do JSX: quebra de linha vira espaço.
    keep(
      node.text
        .replace(/&nbsp;/g, " ")
        .replace(/&amp;/g, "&")
        .replace(/&quot;/g, '"'),
      true,
    );
    return;
  }
  if (ts.isJsxAttribute(node) && node.initializer && ts.isStringLiteral(node.initializer)) {
    if (ATTRS.test(node.name.getText(source))) keep(node.initializer.text, true);
    return;
  }
  if (ts.isStringLiteralLike(node)) {
    const parent = node.parent;
    if (ts.isPropertyAssignment(parent) && parent.name === node) return;
    if (ts.isCallExpression(parent)) {
      const name = ts.isPropertyAccessExpression(parent.expression)
        ? parent.expression.name.text
        : parent.expression.getText(source);
      if (CODE_CALLS.test(name)) {
        // t("chave", "Texto padrão") usa o segundo argumento.
        if (name === "t" && parent.arguments[1] === node) keep(node.text, true);
        return;
      }
    }
    keep(node.text, false);
    return;
  }
  if (ts.isTemplateExpression(node)) {
    keep(template(node), false);
  }
  ts.forEachChild(node, (child) => visit(child, source));
}
function walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== "node_modules" && entry.name !== "dist") walk(full);
    } else if (/\.tsx?$/.test(entry.name) && !SKIP.test(full)) {
      const source = ts.createSourceFile(
        full,
        readFileSync(full, "utf8"),
        ts.ScriptTarget.Latest,
        true,
      );
      visit(source, source);
    }
  }
}
for (const dir of SOURCES) walk(path.join(root, dir));
const list = [...out].sort((a, b) => a.localeCompare(b, "pt"));
const target = path.join(root, "apps/api/src/modules/i18n/ui-strings.json");
writeFileSync(target, `${JSON.stringify(list, null, 1)}\n`);
console.log(`${list.length} textos, ${list.join("").length} caracteres`);
