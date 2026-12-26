/** Cópia de segurança, vigia das integrações e prova da IA. */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { OpenAIStudio, type HubTransport } from "@verasjuris/ai";
import {
  hubConnectors,
  hubExecutions,
  organizations,
  platformStaff,
  seedReferenceData,
  users,
} from "@verasjuris/database";
import { createTestDatabase } from "@verasjuris/database/testing";
import { MemoryEmailProvider } from "@verasjuris/email";
import { LocalPrivateStorageProvider } from "@verasjuris/storage";
import { eq, inArray } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { openDump, restoreDump, runBackup } from "./modules/backup/service.js";
import { ensureHubCatalog } from "./modules/integration-hub/context.js";
import { call, registerVerified } from "./test-helpers.js";

const CRON = "segredo-do-cron";
const SECRET = "chave-de-teste";

describe("operação da plataforma", () => {
  const started = createTestDatabase();
  const email = new MemoryEmailProvider();
  const storage = new LocalPrivateStorageProvider(mkdtempSync(path.join(tmpdir(), "copia-")));
  let database: Awaited<ReturnType<typeof createTestDatabase>>;
  let app: FastifyInstance;
  let boss = "";
  let outsider = "";
  let online = true;
  let asked = 0;

  const transport: HubTransport = async () =>
    online
      ? { status: 200, headers: {}, body: JSON.stringify([{ data: "01/01/2027", valor: "1" }]) }
      : { status: 503, headers: {}, body: "" };
  const fetchImpl = (async (url: string, init: RequestInit) => {
    if (url.endsWith("/audio/speech")) {
      asked += 1;
      return new Response(new Uint8Array(100));
    }
    if (url.endsWith("/audio/transcriptions")) {
      return Response.json({ text: "O prazo do recurso é de quinze dias." });
    }
    if (url.endsWith("/images/generations")) {
      return Response.json({ data: [{ b64_json: Buffer.alloc(9_000, 1).toString("base64") }] });
    }
    const body = String(init.body);
    const output = body.includes("criar_tarefa")
      ? [
          {
            type: "function_call",
            call_id: "1",
            name: "criar_tarefa",
            arguments: '{"titulo":"Revisar contrato"}',
          },
        ]
      : [
          {
            type: "message",
            content: [
              {
                type: "output_text",
                text: body.includes("17 mais 25")
                  ? "42"
                  : body.includes("input_image")
                    ? "Vermelha"
                    : body.includes("input_file")
                      ? "Não sei"
                      : "Artigo 319",
                annotations: body.includes("web_search")
                  ? [{ type: "url_citation", url: "https://www.planalto.gov.br/x", title: "CPC" }]
                  : [],
              },
            ],
          },
        ];
    return Response.json({ model: "gpt-4o-mini", status: "completed", output, usage: {} });
  }) as unknown as typeof fetch;
  const cron = async (name: string) => {
    const res = await app.inject({
      method: "GET",
      url: `/cron/${name}`,
      headers: { authorization: `Bearer ${CRON}` },
    });
    expect(res.statusCode, res.body).toBe(200);
    return res.json();
  };

  beforeAll(async () => {
    database = await started;
    await seedReferenceData(database.db);
    app = await buildApp({
      db: database.db,
      logger: false,
      webOrigin: "http://127.0.0.1:3000",
      isProduction: false,
      email,
      storage,
      appEncryptionKey: SECRET,
      cronSecret: CRON,
      studio: new OpenAIStudio({ apiKey: "x", fetchImpl }),
      integrationHub: { transport, liveCalls: true },
    });
    boss = await registerVerified(app, email, { displayName: "Ana", email: "ana@ex.com" });
    outsider = await registerVerified(app, email, { displayName: "Olga", email: "olga@ex.com" });
    const [me] = await database.db.select().from(users).where(eq(users.email, "ana@ex.com"));
    await database.db.insert(platformStaff).values({
      userId: me!.id,
      roleKey: "SUPER_ADMIN",
      status: "active",
      mfaRequired: false,
    });
    await call(app, "POST", "/v1/organizations", { name: "Escritório Ana" }, boss);
  });
  afterAll(async () => {
    await app?.close();
    await database?.close();
  });

  it("guarda uma cópia que não se lê sem a chave e volta inteira em um banco vazio", async () => {
    const record = await runBackup({ db: database.db, storage, appEncryptionKey: SECRET });
    expect(record).toMatchObject({ ok: true });
    const file = await call(app, "GET", `/v1/platform/backups/${record.id}`, undefined, boss);
    expect(file.statusCode).toBe(200);
    expect(file.rawPayload.includes(Buffer.from("ana@ex.com"))).toBe(false);
    await expect(openDump(file.rawPayload, "outra-chave")).rejects.toThrow();
    const dump = await openDump(file.rawPayload, SECRET);
    const empty = await createTestDatabase();
    expect(await restoreDump(empty.db, dump)).toBe(record.rows);
    const people = await empty.db.select().from(users);
    expect(people.map((row) => row.email).sort()).toEqual(["ana@ex.com", "olga@ex.com"]);
    expect((await empty.db.select().from(organizations)).map((row) => row.name)).toContain(
      "Escritório Ana",
    );
    // Nunca por cima de um banco em uso.
    await expect(restoreDump(database.db, dump)).rejects.toThrow("vazio");
    await empty.close();
    const denied = await call(app, "GET", "/v1/platform/backups", undefined, outsider);
    expect(denied.statusCode).toBe(403);
  });

  it("confere as integrações no ar uma vez por dia, avisa a queda e a volta", async () => {
    await ensureHubCatalog(database.db);
    await database.db.update(hubConnectors).set({ status: "unavailable" });
    await database.db
      .update(hubConnectors)
      .set({ status: "operational" })
      .where(inArray(hubConnectors.key, ["banco_central"]));
    expect((await cron("hub-retest")).watch).toMatchObject({ checked: 1, down: [] });
    expect((await cron("hub-retest")).watch).toMatchObject({ checked: 0 });
    const past = async () =>
      database.db.update(hubExecutions).set({ startedAt: new Date(Date.now() - 30 * 3_600_000) });
    await past();
    online = false;
    expect((await cron("hub-retest")).watch.down).toEqual(["banco_central"]);
    expect(email.outbox.at(-1)!.subject).toBe("Banco Central saiu do ar");
    const [row] = await database.db
      .select()
      .from(hubConnectors)
      .where(eq(hubConnectors.key, "banco_central"));
    expect(row!.status).toBe("operational");
    await past();
    online = true;
    expect((await cron("hub-retest")).watch.down).toEqual([]);
  });

  it("prova a IA uma vez só e mostra o que falhou", async () => {
    const first = await cron("platform-check");
    expect(first.proof).toContain("text=ok");
    const spent = asked;
    expect((await cron("platform-check")).proof).toBe("já provada");
    expect(asked).toBe(spent);
    const view = (await call(app, "GET", "/v1/platform/ai", undefined, boss)).json();
    const state = Object.fromEntries(
      view.proof.items.map((item: { key: string; ok: boolean }) => [item.key, item.ok]),
    );
    expect(state).toEqual({
      text: true,
      advanced: true,
      tools: true,
      search: true,
      vision: true,
      document: false,
      image: true,
      voice: true,
    });
  });
});
