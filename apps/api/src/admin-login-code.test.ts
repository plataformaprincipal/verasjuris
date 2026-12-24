import {
  auditEvents,
  loginChallenges,
  platformAdminInvites,
  platformStaff,
  seedReferenceData,
} from "@verasjuris/database";
import { createTestDatabase } from "@verasjuris/database/testing";
import { MemoryEmailProvider } from "@verasjuris/email";
import { hashOpaqueToken } from "@verasjuris/security";
import { sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { call, registerVerified, sessionFrom, testPassword } from "./test-helpers.js";

// biome-ignore lint/suspicious/noExplicitAny: respostas JSON inspecionadas nos testes.
type Json = Record<string, any>;

describe("Login administrativo com código por e-mail", () => {
  const started = createTestDatabase();
  const email = new MemoryEmailProvider();
  let database: Awaited<ReturnType<typeof createTestDatabase>>;
  let app: FastifyInstance;
  const people = ["um@exemplo.com", "dois@exemplo.com"] as const;
  const newPassword = "Nova@Senha2026";

  beforeAll(async () => {
    database = await started;
    await seedReferenceData(database.db);
    app = await buildApp({
      db: database.db,
      logger: false,
      webOrigin: "http://127.0.0.1:3000",
      isProduction: false,
      email,
      appEncryptionKey: "chave-de-teste",
    });
  });
  beforeEach(async () => {
    // Cada teste começa fora da janela de limite de envios.
    await database.db.execute(
      sql`update login_challenges set created_at = now() - interval '1 hour'`,
    );
  });
  afterAll(async () => {
    await app.close();
    await database.close();
  });

  const login = (address: string, password = newPassword) =>
    call(app, "POST", "/v1/auth/login", { email: address, password });
  const verify = (challenge: string, code: string) =>
    call(app, "POST", "/v1/auth/login/verify", { challenge, code });
  const lastCode = () => email.outbox.filter((m) => m.kind === "login_code").at(-1)!;
  const dashboard = (cookie: string) => call(app, "GET", "/v1/platform/staff", undefined, cookie);
  const signIn = async (address: string) => {
    const { challenge } = (await login(address)).json<Json>().codeRequired;
    const done = await verify(challenge, lastCode().token!);
    expect(done.statusCode, done.body).toBe(200);
    return sessionFrom(done.headers);
  };

  it("os dois convites ativam contas independentes, com acesso integral", async () => {
    // Uma conta já existia com outra senha; a outra é nova.
    const oldSession = await registerVerified(app, email, {
      displayName: "Um",
      email: people[0],
    });
    for (const address of people) {
      await database.db.insert(platformAdminInvites).values({
        email: address,
        roleKey: "SUPER_ADMIN",
        tokenHash: hashOpaqueToken(`token-${address}`),
        expiresAt: new Date(Date.now() + 60_000),
      });
      const activated = await call(app, "POST", "/v1/platform/activate", {
        token: `token-${address}`,
        password: newPassword,
      });
      expect(activated.statusCode, activated.body).toBeLessThan(300);
    }
    // A sessão antiga e a senha antiga deixam de valer.
    expect((await dashboard(oldSession)).statusCode).toBe(401);
    expect((await login(people[0], testPassword)).statusCode).toBe(401);
    for (const address of people) {
      const cookie = await signIn(address);
      expect((await dashboard(cookie)).json<{ items: Json[] }>().items).toHaveLength(2);
    }
    expect(await database.db.select().from(platformStaff)).toHaveLength(2);
  });

  it("senha certa não abre sessão sem o código, e o código vale uma vez", async () => {
    const first = await login(people[0]);
    expect(first.statusCode).toBe(200);
    expect(first.headers["set-cookie"]).toBeUndefined();
    const { challenge, sentTo } = first.json<Json>().codeRequired;
    expect(sentTo).not.toContain("um@");
    const message = lastCode();
    expect(message.to).toBe(people[0]);
    expect(first.body).not.toContain(message.token!);
    expect(message.subject).not.toContain(message.token!);

    expect((await verify(challenge, message.token!)).statusCode).toBe(200);
    expect((await verify(challenge, message.token!)).statusCode).toBe(401);
    const stored = JSON.stringify([
      await database.db.select().from(loginChallenges),
      await database.db.select().from(auditEvents),
    ]);
    expect(stored).not.toContain(message.token!);
    expect(stored).not.toContain(challenge);
  });

  it("bloqueia adivinhação, inclusive em paralelo", async () => {
    const { challenge } = (await login(people[0])).json<Json>().codeRequired;
    const right = lastCode().token!;
    const wrong = right === "000000" ? "000001" : "000000";
    const guesses = await Promise.all(Array.from({ length: 8 }, () => verify(challenge, wrong)));
    expect(guesses.every((g) => g.statusCode === 401)).toBe(true);
    expect((await verify(challenge, right)).statusCode).toBe(401);
  });

  it("código novo cancela o anterior, vence e tem limite de envios", async () => {
    const old = (await login(people[1])).json<Json>().codeRequired;
    const oldCode = lastCode().token!;
    const next = (await login(people[1])).json<Json>().codeRequired;
    expect((await verify(old.challenge, oldCode)).statusCode).toBe(401);
    const code = lastCode().token!;
    await database.db.execute(sql`update login_challenges set expires_at = now()`);
    expect((await verify(next.challenge, code)).statusCode).toBe(401);
    for (let i = 0; i < 3; i += 1) expect((await login(people[1])).statusCode).toBe(200);
    expect((await login(people[1])).statusCode).toBe(429);
  });

  it("falha no envio não abre sessão nem consome o limite", async () => {
    const original = email.send;
    email.send = () => Promise.reject(new Error("fora do ar"));
    try {
      const failed = await login(people[0]);
      expect(failed.statusCode).toBeGreaterThanOrEqual(500);
      expect(failed.headers["set-cookie"]).toBeUndefined();
    } finally {
      email.send = original;
    }
    const pending = await database.db.query.loginChallenges.findMany({
      where: sql`created_at > now() - interval '15 minutes'`,
    });
    expect(pending).toHaveLength(0);
  });

  it("sessão sem código confirmado não abre o painel; usuário comum entra como antes", async () => {
    const cookie = await signIn(people[0]);
    await database.db.execute(sql`update sessions set mfa_verified_at = null`);
    expect((await dashboard(cookie)).statusCode).toBe(403);
    await registerVerified(app, email, { displayName: "Comum", email: "comum@exemplo.com" });
    const common = await login("comum@exemplo.com", testPassword);
    expect(common.json<Json>().account.user.email).toBe("comum@exemplo.com");
    expect((await dashboard(sessionFrom(common.headers))).statusCode).toBe(403);
  });

  it("um SUPER_ADMIN convida outro e o convite sai por e-mail", async () => {
    const cookie = await signIn(people[1]);
    const invited = await call(
      app,
      "POST",
      "/v1/platform/staff/invites",
      { email: "tres@exemplo.com", roleKey: "SUPER_ADMIN" },
      cookie,
    );
    expect(invited.statusCode, invited.body).toBe(201);
    const message = email.outbox.at(-1)!;
    expect(message).toMatchObject({ kind: "platform_invitation", to: "tres@exemplo.com" });
    expect(message.text).toContain("/admin/ativar?token=");
  });
});
