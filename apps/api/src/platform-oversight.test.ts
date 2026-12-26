import { createHash } from "node:crypto";
import { mediaFiles, platformStaff, profiles, seedReferenceData } from "@verasjuris/database";
import { createTestDatabase } from "@verasjuris/database/testing";
import { MemoryEmailProvider } from "@verasjuris/email";
import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import type { Json } from "./asaas.fixtures.js";
import { draftReplacedPolicies } from "./modules/platform-admin/oversight.js";
import { writeSetting } from "./modules/platform-admin/settings.js";
import { call, registerVerified } from "./test-helpers.js";

describe("administração: políticas, auditoria, sessões e painel", () => {
  const started = createTestDatabase();
  const email = new MemoryEmailProvider();
  let database: Awaited<ReturnType<typeof createTestDatabase>>;
  let app: FastifyInstance;
  let admin = "";
  let person = "";
  let personId = "";
  const get = async (path: string, cookie?: string) =>
    call(app, "GET", `/v1${path}`, undefined, cookie);

  beforeAll(async () => {
    database = await started;
    await seedReferenceData(database.db);
    app = await buildApp({
      db: database.db,
      logger: false,
      webOrigin: "http://127.0.0.1:3000",
      isProduction: false,
      email,
    });
    admin = await registerVerified(app, email, { displayName: "Ana", email: "ana@exemplo.com" });
    person = await registerVerified(app, email, { displayName: "Bia", email: "bia@exemplo.com" });
    const me = async (cookie: string) =>
      (await get("/auth/session", cookie)).json<Json>().account.user.id as string;
    personId = await me(person);
    await database.db.insert(platformStaff).values({
      userId: await me(admin),
      roleKey: "SUPER_ADMIN",
      status: "active",
      mfaRequired: false,
    });
  });
  afterAll(async () => {
    await app.close();
    await database.close();
  });

  it("política só vira oficial quando o administrador confirma a revisão", async () => {
    const before = (await get("/public/policies/ia")).json<Json>();
    expect(before.published).toBeNull();
    expect(before.body).toContain("autorização");
    const body =
      "## Título\nTexto novo da política, com mais de cem letras para passar na conferência do tamanho mínimo.";
    const save = (input: Json, cookie: string) =>
      call(app, "PUT", "/v1/platform/policies/ia", input, cookie);
    expect((await save({ body, publish: true }, admin)).statusCode).toBe(400);
    expect((await save({ body, publish: true, reviewed: true }, person)).statusCode).toBe(403);
    expect((await save({ body }, admin)).statusCode).toBe(200);
    expect((await get("/public/policies/ia")).json<Json>().published).toBeNull();
    expect((await save({ body, publish: true, reviewed: true }, admin)).statusCode).toBe(200);
    const after = (await get("/public/policies/ia")).json<Json>();
    expect(after.published.version).toBe(1);
    expect(after.body).toBe(body);
  });

  it("texto padrão que mudou vira rascunho e não troca o que está publicado", async () => {
    const old = "Texto padrão antigo da política.";
    const digest = createHash("md5").update(old).digest("hex");
    const published = { body: old, version: 1, at: new Date().toISOString() };
    await writeSetting(database.db, "policy:marketplace", { published }, null);
    expect(await draftReplacedPolicies(database.db, { marketplace: digest })).toBe(1);
    expect(await draftReplacedPolicies(database.db, { marketplace: digest })).toBe(0);
    expect((await get("/public/policies/marketplace")).json<Json>().body).toBe(old);
    const { items } = (await get("/platform/policies", admin)).json<Json>();
    const row = items.find((item: Json) => item.slug === "marketplace");
    expect(row.hasDraft).toBe(true);
    expect(row.body).toContain("Não há vitrine");
  });

  it("auditoria e sessões são só da equipe", async () => {
    expect((await get("/platform/audit", person)).statusCode).toBe(403);
    expect((await get("/platform/security", person)).statusCode).toBe(403);
    const audit = (await get("/platform/audit?area=platform", admin)).json<Json>();
    expect(audit.items.some((row: Json) => row.action === "platform.policy_published")).toBe(true);
    const security = (await get("/platform/security", admin)).json<Json>();
    expect(security.sessions.every((row: Json) => row.email === "ana@exemplo.com")).toBe(true);
    const dashboard = (await get("/platform/dashboard", admin)).json<Json>();
    expect(dashboard.metrics.supportTicketsOpen).toBe(0);
  });

  it("junta avisos e marca como lidos só os da própria pessoa", async () => {
    await call(app, "GET", "/v1/social/me", undefined, person);
    await call(app, "POST", `/v1/social/users/${personId}/follow`, {}, admin);
    expect((await get("/notices/count", person)).json<Json>().notices).toBeGreaterThan(0);
    const { items } = (await get("/notices", person)).json<Json>();
    expect(items[0].href).toContain("/explorar?perfil=");
    await call(app, "POST", "/v1/notices/read", {}, admin);
    expect((await get("/notices/count", person)).json<Json>().notices).toBeGreaterThan(0);
    const read = await call(app, "POST", "/v1/notices/read", {}, person);
    expect(read.json<Json>().notices).toBe(0);
  });

  it("foto de perfil público abre para visitante; de perfil privado, não", async () => {
    const [file] = await database.db
      .insert(mediaFiles)
      .values({
        ownerUserId: personId,
        scope: "draft",
        name: "foto.png",
        mimeType: "image/png",
        sizeBytes: 3,
        storageKey: "x/y",
      } as never)
      .returning();
    const patch = (body: Json) => call(app, "PATCH", "/v1/social/me", body, person);
    expect((await patch({ avatarMediaId: file!.id })).statusCode).toBe(200);
    // O arquivo não existe no armazenamento de teste: 404 é bloqueio, outro código é acesso.
    const open = async () =>
      (await get(`/media/${file!.id}`)).json<Json>().error?.message !== "Arquivo não encontrado.";
    expect(await open()).toBe(true);
    await patch({ profileVisibility: "private" });
    expect(await open()).toBe(false);
  });

  it("escreve o e-mail no idioma da conta e mantém o original sem tradução", async () => {
    await database.db
      .update(profiles)
      .set({ locale: "en-US" })
      .where(eq(profiles.userId, personId));
    await call(app, "POST", "/v1/auth/password-reset/request", { email: "bia@exemplo.com" });
    const sent = email.latest(undefined, "bia@exemplo.com")!;
    expect(sent.html ?? "").toContain('lang="en-US"');
    expect(sent.text).toContain("http");
  });
});
