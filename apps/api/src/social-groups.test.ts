import { platformStaff, seedReferenceData } from "@verasjuris/database";
import { createTestDatabase } from "@verasjuris/database/testing";
import { MemoryEmailProvider } from "@verasjuris/email";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import type { Json } from "./asaas.fixtures.js";
import { call, registerVerified } from "./test-helpers.js";

type Person = { cookie: string; id: string };

describe("rede: artigos, enquetes, grupos, conversas coletivas, chamadas e avisos", () => {
  const email = new MemoryEmailProvider();
  const pushed: Array<{ endpoint: string; payload: Json }> = [];
  let database: Awaited<ReturnType<typeof createTestDatabase>>;
  let app: FastifyInstance;
  let ana: Person;
  let bia: Person;
  let caio: Person;
  let admin: Person;

  const as = async (
    who: Person | null,
    method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
    path: string,
    body?: Json,
    expected = 0,
  ): Promise<Json> => {
    const res = await call(app, method, `/v1${path}`, body, who?.cookie);
    if (expected) expect(res.statusCode, `${path}: ${res.body}`).toBe(expected);
    else expect(res.statusCode, `${path}: ${res.body}`).toBeLessThan(300);
    return res.json<Json>();
  };
  const connect = async (a: Person, b: Person) => {
    await as(a, "POST", "/social/connections/requests", { userId: b.id });
    const { items } = await as(b, "GET", "/social/connections");
    const invite = items.find((item: Json) => item.status === "pending");
    await as(b, "POST", `/social/connections/requests/${invite.id}/accept`, {});
  };

  beforeAll(async () => {
    database = await createTestDatabase();
    await seedReferenceData(database.db);
    app = await buildApp({
      db: database.db,
      logger: false,
      webOrigin: "http://127.0.0.1:3000",
      isProduction: false,
      email,
      appEncryptionKey: "chave-de-teste",
      pushSender: async (device, payload) => {
        if (device.endpoint.endsWith("morto"))
          throw Object.assign(new Error("x"), { statusCode: 410 });
        pushed.push({ endpoint: device.endpoint, payload: JSON.parse(payload) });
      },
    });
    const person = async (name: string): Promise<Person> => {
      const cookie = await registerVerified(app, email, {
        displayName: `${name} Silva`,
        email: `${name.toLowerCase()}@exemplo.com`,
      });
      const session = await call(app, "GET", "/v1/auth/session", undefined, cookie);
      const result = { cookie, id: session.json<Json>().account.user.id };
      await as(result, "GET", "/social/me");
      return result;
    };
    [ana, bia, caio, admin] = [
      await person("Ana"),
      await person("Bia"),
      await person("Caio"),
      await person("Adela"),
    ];
    await database.db
      .insert(platformStaff)
      .values({ userId: admin.id, roleKey: "SUPER_ADMIN", status: "active", mfaRequired: false });
    await connect(ana, bia);
  }, 60_000);
  afterAll(async () => {
    await app.close();
    await database.close();
  });

  it("publicação só minha não vaza por curtida, comentário, republicação nem salvos", async () => {
    const { post } = await as(ana, "POST", "/social/posts", {
      body: "Anotação reservada",
      visibility: "private",
    });
    for (const [path, body] of [
      ["likes", {}],
      ["comments", { body: "Oi" }],
      ["bookmarks", {}],
      ["reposts", {}],
    ] as const) {
      const res = await call(app, "POST", `/v1/social/posts/${post.id}/${path}`, body, bia.cookie);
      expect(res.statusCode, path).toBe(404);
      expect(res.body).not.toContain("reservada");
    }
    const open = (await as(ana, "POST", "/social/posts", { body: "Texto que vou fechar" })).post;
    await as(bia, "POST", `/social/posts/${open.id}/bookmarks`, {});
    expect((await as(bia, "GET", "/social/feed?mode=saved")).items).toHaveLength(1);
    await as(ana, "PATCH", `/social/posts/${open.id}`, { visibility: "private" });
    expect((await as(bia, "GET", "/social/feed?mode=saved")).items).toHaveLength(0);
  });

  it("artigo tem título e enquete conta um voto por pessoa", async () => {
    await as(ana, "POST", "/social/posts", { kind: "article", body: "curto", title: "X" }, 400);
    const { post } = await as(ana, "POST", "/social/posts", {
      kind: "article",
      title: "Prazos no CPC",
      body: "Os prazos processuais contam em dias úteis. ".repeat(200),
    });
    expect(post).toMatchObject({ kind: "article", title: "Prazos no CPC" });
    expect((await as(null, "GET", "/social/feed?kind=article")).items).toHaveLength(1);

    const poll = (
      await as(ana, "POST", "/social/posts", {
        kind: "poll",
        body: "Qual área você estuda?",
        poll: { options: ["Civil", "Penal"], days: 1 },
      })
    ).post;
    const seen = (await as(bia, "GET", `/social/posts/${poll.id}`)).post.poll;
    expect(seen.options[0].votes).toBeNull();
    const voted = await as(bia, "POST", `/social/posts/${poll.id}/votes`, { optionId: "o2" });
    expect(voted.post.poll).toMatchObject({ mine: "o2", total: 1 });
    await as(bia, "POST", `/social/posts/${poll.id}/votes`, { optionId: "o1" }, 409);
    await as(caio, "POST", `/social/posts/${poll.id}/votes`, { optionId: "o9" }, 404);
  });

  it("grupo fechado: só membro aceito lê, e o banido perde o acesso", async () => {
    const { group } = await as(ana, "POST", "/social/groups", {
      name: "Turma de Civil",
      privacy: "private",
      topic: "civil",
    });
    const { post } = await as(ana, "POST", "/social/posts", {
      body: "Material só da turma",
      groupId: group.id,
    });
    const feed = `/social/feed?groupId=${group.id}`;
    await as(bia, "GET", feed, undefined, 403);
    await as(bia, "GET", `/social/posts/${post.id}`, undefined, 404);
    await as(null, "GET", feed, undefined, 403);
    await as(bia, "POST", "/social/posts", { body: "Oi", groupId: group.id }, 403);
    for (const path of [
      "/social/feed",
      `/social/feed?authorUserId=${ana.id}`,
      "/social/feed?q=turma",
    ]) {
      expect(JSON.stringify(await as(bia, "GET", path))).not.toContain("Material só da turma");
    }
    expect((await as(bia, "POST", `/social/groups/${group.id}/join`, {})).status).toBe("pending");
    await as(bia, "GET", feed, undefined, 403);
    await as(
      bia,
      "POST",
      `/social/groups/${group.id}/members/${bia.id}`,
      { action: "accept" },
      403,
    );
    await as(ana, "POST", `/social/groups/${group.id}/members/${bia.id}`, { action: "accept" });
    expect((await as(bia, "GET", feed)).items[0].group.name).toBe("Turma de Civil");
    await as(bia, "POST", `/social/posts/${post.id}/comments`, { body: "Obrigada" }, 201);
    await as(
      ana,
      "PUT",
      `/social/groups/${group.id}`,
      { name: "Turma de Civil", privacy: "public" },
      409,
    );
    await as(ana, "POST", `/social/groups/${group.id}/members/${bia.id}`, { action: "ban" });
    await as(bia, "GET", feed, undefined, 403);
    await as(bia, "GET", `/social/groups/${group.id}`, undefined, 404);
    await as(caio, "POST", `/platform/social/groups/${group.id}/remove`, { reason: "Teste" }, 403);
    await as(admin, "POST", `/platform/social/groups/${group.id}/remove`, {
      reason: "Denúncias confirmadas",
    });
    await as(ana, "GET", `/social/groups/${group.id}`, undefined, 404);
  });

  it("conversa coletiva só junta quem aceita mensagem de quem convida", async () => {
    await as(ana, "POST", "/inbox/groups", { subject: "Estudo", userIds: [caio.id] }, 403);
    const { thread } = await as(ana, "POST", "/inbox/groups", {
      subject: "Estudo de sexta",
      userIds: [bia.id],
    });
    await as(ana, "POST", `/inbox/threads/${thread.id}/messages`, { body: "Às 19h?" });
    const mine = await as(bia, "GET", "/inbox?tipo=group");
    expect(mine.items[0]).toMatchObject({ with: "Estudo de sexta", unread: 1 });
    await as(caio, "GET", `/inbox/threads/${thread.id}`, undefined, 404);
    await as(admin, "GET", `/inbox/threads/${thread.id}`, undefined, 404);
    await as(bia, "DELETE", `/inbox/groups/${thread.id}/people/${ana.id}`, undefined, 403);
    await as(ana, "DELETE", `/inbox/groups/${thread.id}/people/${ana.id}`);
    expect((await as(bia, "GET", `/inbox/groups/${thread.id}/people`)).mine).toBe(true);
  });

  it("chamada: toca, atende, troca sinais só entre os dois e termina", async () => {
    await as(
      bia,
      "POST",
      "/push",
      {
        endpoint: "https://malvado.exemplo.com/x",
        p256dh: "a".repeat(30),
        auth: "b".repeat(16),
      },
      400,
    );
    for (const end of ["vivo", "morto"]) {
      await as(bia, "POST", "/push", {
        endpoint: `https://fcm.googleapis.com/fcm/send/${end}`,
        p256dh: "a".repeat(30),
        auth: "b".repeat(16),
      });
    }
    const { thread } = await as(ana, "POST", `/inbox/direct/${bia.id}`, {});
    pushed.length = 0;
    const started = await as(ana, "POST", `/inbox/threads/${thread.id}/calls`, { video: true });
    expect(pushed).toHaveLength(1);
    expect(pushed[0]!.payload).toMatchObject({ title: "Chamada de vídeo" });
    await as(caio, "GET", `/inbox/calls/${started.id}`, undefined, 404);
    await as(caio, "POST", `/inbox/calls/${started.id}/join`, {}, 404);
    expect((await as(bia, "GET", "/inbox/calls")).items[0]).toMatchObject({ id: started.id });
    const joined = await as(bia, "POST", `/inbox/calls/${started.id}/join`, {});
    expect(joined.people).toHaveLength(2);
    await as(bia, "POST", `/inbox/calls/${started.id}/signals`, {
      to: ana.id,
      payload: { sdp: "oferta" },
    });
    const got = await as(ana, "GET", `/inbox/calls/${started.id}`);
    expect(got.signals[0]).toMatchObject({ from: bia.id, payload: { sdp: "oferta" } });
    expect(
      (await as(ana, "GET", `/inbox/calls/${started.id}?after=${got.signals[0].id}`)).signals,
    ).toHaveLength(0);
    await as(bia, "POST", `/inbox/calls/${started.id}/leave`, {});
    expect((await as(ana, "GET", `/inbox/calls/${started.id}`)).ended).toBe(true);
    const talk = await as(ana, "GET", `/inbox/threads/${thread.id}`);
    expect(talk.items.at(-1).body).toBe("Chamada de vídeo, 1 min");
    // Recusar também encerra, e fica registrado.
    const second = await as(ana, "POST", `/inbox/threads/${thread.id}/calls`, { video: false });
    await as(bia, "POST", `/inbox/calls/${second.id}/leave`, {});
    expect((await as(ana, "GET", `/inbox/calls/${second.id}`)).ended).toBe(true);
    // Bloqueou: nem chamada.
    await as(bia, "POST", `/social/users/${ana.id}/block`, {});
    await as(ana, "POST", `/inbox/threads/${thread.id}/calls`, { video: false }, 403);
  });
});
