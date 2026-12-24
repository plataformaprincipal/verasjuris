import { platformStaff, seedReferenceData, socialStories } from "@verasjuris/database";
import { createTestDatabase } from "@verasjuris/database/testing";
import { MemoryEmailProvider } from "@verasjuris/email";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import type { Json } from "./asaas.fixtures.js";
import { listStories } from "./modules/social/extras.js";
import { call, registerVerified } from "./test-helpers.js";

describe("rede social: marcadores, stories, conversa e moderação", () => {
  const started = createTestDatabase();
  const email = new MemoryEmailProvider();
  let database: Awaited<ReturnType<typeof createTestDatabase>>;
  let app: FastifyInstance;
  const people: Record<string, { cookie: string; id: string }> = {};
  const as = async (
    who: string,
    method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
    path: string,
    body?: Json,
    expected?: number,
  ): Promise<Json> => {
    const res = await call(app, method, `/v1${path}`, body, people[who]!.cookie);
    if (expected) expect(res.statusCode, `${path}: ${res.body}`).toBe(expected);
    else expect(res.statusCode, `${path}: ${res.body}`).toBeLessThan(300);
    return res.json<Json>();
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
    });
    for (const name of ["Ana", "Bia", "Caio"]) {
      const cookie = await registerVerified(app, email, {
        displayName: `${name} Reis`,
        email: `${name.toLowerCase()}@exemplo.com`,
      });
      const session = await call(app, "GET", "/v1/auth/session", undefined, cookie);
      people[name] = { cookie, id: session.json<Json>().account.user.id };
    }
    await database.db.insert(platformStaff).values({
      userId: people.Caio!.id,
      roleKey: "SUPER_ADMIN",
      status: "active",
      mfaRequired: false,
    });
  }, 60_000);
  afterAll(async () => {
    await app.close();
    await database.close();
  });

  it("quem não usa a rede não aparece na busca nem tem perfil público", async () => {
    await as("Ana", "GET", `/social/users/${people.Bia!.id}`, undefined, 404);
    expect((await as("Ana", "GET", "/social/people?q=Bia")).items).toEqual([]);
    await as("Bia", "GET", "/social/me");
    expect((await as("Ana", "GET", "/social/people?q=Bia")).items).toHaveLength(1);
  });

  it("marcador vira busca e citação avisa a pessoa", async () => {
    await as("Ana", "POST", "/social/posts", {
      body: "Prazo novo no #CPC, veja @Bia Reis",
      mentionUserIds: [people.Bia!.id],
    });
    expect((await as("Bia", "GET", "/social/feed?hashtag=cpc")).items).toHaveLength(1);
    expect((await as("Bia", "GET", "/social/feed?q=Prazo")).items).toHaveLength(1);
    const notes = await as("Bia", "GET", "/social/notifications");
    expect(JSON.stringify(notes)).toContain("citou você");
    await as("Ana", "POST", "/social/posts", { body: "" }, 400);
  });

  it("publicação para conexões não aparece só porque a pessoa segue", async () => {
    await as("Ana", "POST", "/social/posts", { body: "Só conexões", visibility: "connections" });
    await as("Bia", "POST", `/social/users/${people.Ana!.id}/follow`, {});
    const before = await as("Bia", "GET", "/social/feed?mode=following");
    expect(JSON.stringify(before)).not.toContain("Só conexões");
    await as("Bia", "POST", `/inbox/direct/${people.Ana!.id}`, {}, 403);
    const request = await as("Bia", "POST", "/social/connections/requests", {
      addresseeUserId: people.Ana!.id,
      userId: people.Ana!.id,
    });
    const id = (request.connection ?? request).id as string;
    await as("Ana", "POST", `/social/connections/requests/${id}/accept`, {});
    const after = await as("Bia", "GET", "/social/feed?mode=following");
    expect(JSON.stringify(after)).toContain("Só conexões");
  });

  it("mensagem direta entre conexões, e o bloqueio encerra", async () => {
    const thread = await as("Bia", "POST", `/inbox/direct/${people.Ana!.id}`, {});
    await as("Bia", "POST", `/inbox/threads/${thread.thread.id}/messages`, { body: "Oi, Ana" });
    expect((await as("Ana", "GET", "/inbox?tipo=direct")).unread).toBe(1);
    await as("Caio", "GET", `/inbox/threads/${thread.thread.id}`, undefined, 404);
    await as("Ana", "POST", `/social/users/${people.Bia!.id}/block`, {});
    await as("Bia", "POST", `/inbox/threads/${thread.thread.id}/messages`, { body: "?" }, 403);
  });

  it("story sai do ar em 24 horas", async () => {
    await as("Ana", "POST", "/social/stories", { body: "Hoje tem audiência" });
    expect((await as("Ana", "GET", "/social/stories")).people).toHaveLength(1);
    expect((await as("Bia", "GET", "/social/stories")).people).toHaveLength(0);
    await database.db.update(socialStories).set({ expiresAt: new Date(Date.now() - 1) });
    const account = (await as("Ana", "GET", "/auth/session")).account;
    expect((await listStories(database.db, account as never)).people).toHaveLength(0);
  });

  it("denúncia chega na moderação e a remoção tira do ar", async () => {
    const { post } = await as("Bia", "POST", "/social/posts", { body: "Conteúdo ofensivo" });
    await as("Ana", "POST", `/social/posts/${post.id}/reports`, { reasonCode: "ofensa" });
    await as("Ana", "GET", "/platform/social", undefined, 403);
    const queue = await as("Caio", "GET", "/platform/social");
    expect(queue.items[0]).toMatchObject({ content: "Conteúdo ofensivo", status: "open" });
    await as("Caio", "POST", `/platform/social/reports/${queue.items[0].id}`, {
      action: "remove",
      reason: "Ofensa a outra pessoa.",
    });
    await as("Caio", "GET", `/social/posts/${post.id}`, undefined, 404);
  });
});
