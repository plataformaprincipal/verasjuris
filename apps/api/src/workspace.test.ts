import { platformStaff, seedReferenceData, tasks } from "@verasjuris/database";
import { createTestDatabase } from "@verasjuris/database/testing";
import { MemoryEmailProvider } from "@verasjuris/email";
import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import type { Json } from "./asaas.fixtures.js";
import { runDueRules, today } from "./modules/backoffice/rules.js";
import { call, registerVerified } from "./test-helpers.js";

type Person = { cookie: string; id: string; org: string };

describe("ambientes, espaços, painel e estudos", () => {
  const email = new MemoryEmailProvider();
  let database: Awaited<ReturnType<typeof createTestDatabase>>;
  let app: FastifyInstance;
  let ana: Person;
  let bia: Person;
  let admin: Person;

  const as = async (
    who: Person,
    method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
    path: string,
    body?: Json,
    expected = 0,
  ): Promise<Json> => {
    const res = await call(app, method, `/v1${path}`, body, who.cookie);
    if (expected) expect(res.statusCode, `${path}: ${res.body}`).toBe(expected);
    else expect(res.statusCode, `${path}: ${res.body}`).toBeLessThan(300);
    return res.json<Json>();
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
    });
    const person = async (name: string): Promise<Person> => {
      const cookie = await registerVerified(app, email, {
        displayName: `${name} Silva`,
        email: `${name.toLowerCase()}@exemplo.com`,
      });
      const { account } = (
        await call(app, "GET", "/v1/auth/session", undefined, cookie)
      ).json<Json>();
      return { cookie, id: account.user.id, org: account.memberships[0].organizationId };
    };
    ana = await person("Ana");
    bia = await person("Bia");
    admin = await person("Adela");
    await database.db
      .insert(platformStaff)
      .values({ userId: admin.id, roleKey: "SUPER_ADMIN", status: "active", mfaRequired: false });
  }, 60_000);
  afterAll(async () => {
    await app.close();
    await database.close();
  });

  it("a mesma conta abre outro ambiente, já com os espaços do tipo", async () => {
    const { organization } = await as(ana, "POST", "/me/environments", {
      persona: "student",
      name: "Faculdade da Ana",
    });
    const session = await as(ana, "GET", "/auth/session");
    expect(session.account.memberships).toHaveLength(2);
    const spaces = await as(ana, "GET", `/organizations/${organization.id}/spaces`);
    expect(spaces.areas.map((area: Json) => area.name)).toEqual([
      "Faculdade",
      "Estudos",
      "TCC e pesquisa",
    ]);
    const home = await as(ana, "GET", `/organizations/${organization.id}/home`);
    expect(home.persona).toBe("student");
    expect(home.widgets.every((item: Json) => !item.failed)).toBe(true);
    expect(home.widgets[0].key).toBe("cartoes");
  });

  it("espaço de uma organização não abre para outra nem para o Admin", async () => {
    const added = await as(ana, "POST", `/organizations/${ana.org}/spaces`, { template: "horas" });
    const area = await as(ana, "GET", `/platform/backoffice/areas/${added.key}`);
    expect(area).toMatchObject({ canWrite: true, canManage: true, canConnect: false });
    const list = area.lists[0];
    const row = await as(ana, "POST", `/platform/backoffice/lists/${list.id}/records`, {
      values: { nome: "Petição do caso sigiloso", data: today(), horas: 2.5 },
    });
    for (const outsider of [bia, admin]) {
      await as(outsider, "GET", `/organizations/${ana.org}/spaces`, undefined, 404);
      await as(outsider, "GET", `/platform/backoffice/areas/${added.key}`, undefined, 404);
      await as(outsider, "GET", `/platform/backoffice/lists/${list.id}/records`, undefined, 404);
      await as(outsider, "PATCH", `/platform/backoffice/records/${row.id}`, { values: {} }, 404);
      await as(outsider, "GET", `/organizations/${ana.org}/search?q=sigiloso`, undefined, 404);
    }
    // O cliente não chega ao sistema interno nem às integrações dele.
    await as(ana, "GET", "/platform/backoffice", undefined, 403);
    await as(ana, "GET", "/platform/backoffice/areas/marketing", undefined, 403);
    await as(
      ana,
      "POST",
      `/platform/backoffice/areas/${added.key}/connections`,
      { provider: "webhook_in", name: "Entrada", listId: list.id, fields: {} },
      403,
    );
    const menu = await as(admin, "GET", "/platform/backoffice");
    expect(menu.areas.some((item: Json) => item.key === added.key)).toBe(false);
    const found = await as(ana, "GET", `/organizations/${ana.org}/search?q=sigiloso`);
    expect(found.items[0]).toMatchObject({ kind: "Horas e honorários" });
    // A auditoria da plataforma não guarda o texto do cliente.
    const events = await database.db.query.auditEvents.findMany();
    expect(JSON.stringify(events)).not.toContain("caso sigiloso");
  });

  it("automação cria tarefa e aviso uma vez só", async () => {
    const spaces = await as(ana, "GET", `/organizations/${ana.org}/spaces`);
    const area = await as(ana, "GET", `/platform/backoffice/areas/${spaces.areas[0].key}`);
    const goals = area.lists.find((item: Json) => item.name === "Metas");
    await as(
      ana,
      "PATCH",
      `/platform/backoffice/lists/${goals.id}`,
      { rules: [{ on: "due", field: "nome", do: "task", text: "Meta" }] },
      400,
    );
    await as(ana, "PATCH", `/platform/backoffice/lists/${goals.id}`, {
      rules: [
        { on: "due", field: "prazo", days: 3, do: "task", text: "Meta perto do prazo" },
        { on: "stage", stage: "Alcançada", do: "notify", text: "Meta alcançada" },
      ],
    });
    const row = await as(ana, "POST", `/platform/backoffice/lists/${goals.id}/records`, {
      values: { nome: "Dez clientes", prazo: today() },
    });
    expect(await runDueRules(database.db)).toBe(1);
    expect(await runDueRules(database.db)).toBe(0);
    const made = await database.db.query.tasks.findMany({
      where: eq(tasks.organizationId, ana.org),
    });
    expect(made.map((item) => item.title)).toEqual(["Meta perto do prazo: Dez clientes"]);
    await as(ana, "PATCH", `/platform/backoffice/records/${row.id}`, {
      values: { situacao: "Alcançada" },
    });
    const notices = await database.db.query.notifications.findMany();
    expect(notices.filter((item) => item.message.startsWith("Meta alcançada"))).toHaveLength(1);
  });

  it("painel guarda a ordem de cada pessoa", async () => {
    const widgets = [
      { key: "avisos", wide: true },
      { key: "espacos", wide: false },
    ];
    const saved = await as(ana, "PUT", `/organizations/${ana.org}/home`, { widgets });
    expect(saved.custom).toBe(true);
    expect(saved.widgets.map((item: Json) => item.key)).toEqual(["avisos", "espacos"]);
    await as(
      ana,
      "PUT",
      `/organizations/${ana.org}/home`,
      { widgets: [widgets[0], widgets[0]] },
      400,
    );
    expect((await as(ana, "DELETE", `/organizations/${ana.org}/home`)).custom).toBe(false);
  });

  it("cartões: errou volta hoje, acertou vai para frente, e são só da pessoa", async () => {
    const path = `/organizations/${ana.org}/study/cards`;
    const first = await as(ana, "POST", path, {
      cards: [{ deck: "Civil", front: "Prazo da apelação?", back: "15 dias úteis" }],
    });
    const id = first.due[0].id;
    expect(
      (await as(ana, "POST", `/study/cards/${id}/review`, { grade: "again" })).due,
    ).toHaveLength(1);
    const after = await as(ana, "POST", `/study/cards/${id}/review`, { grade: "good" });
    expect(after.due).toHaveLength(0);
    expect(after.cards[0]).toMatchObject({ intervalDays: 1, reviews: 2, lapses: 1 });
    await as(bia, "POST", `/study/cards/${id}/review`, { grade: "good" }, 404);
    expect((await as(bia, "GET", "/study/cards")).cards).toHaveLength(0);
  });

  it("módulos por ambiente: só o Admin muda", async () => {
    const { hidden } = await as(ana, "GET", "/me/modules");
    expect(hidden.student).toContain("/app/peticionar");
    await as(ana, "PUT", "/platform/persona-modules", { hidden: {} }, 403);
    await as(admin, "PUT", "/platform/persona-modules", { hidden: { student: ["/app/crm"] } });
    expect((await as(ana, "GET", "/me/modules")).hidden.student).toEqual(["/app/crm"]);
  });
});
