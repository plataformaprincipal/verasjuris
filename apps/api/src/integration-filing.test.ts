import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { HubHttpRequest, HubHttpResponse } from "@verasjuris/ai";
import {
  crmClients,
  documentPages,
  documents,
  hubConnectors,
  hubFilings,
  hubImports,
  lawyerProfiles,
  platformStaff,
  seedReferenceData,
} from "@verasjuris/database";
import { createTestDatabase } from "@verasjuris/database/testing";
import { MemoryEmailProvider } from "@verasjuris/email";
import { CSRF_HEADER, SESSION_COOKIE } from "@verasjuris/security";
import { isPdfSigned } from "@verasjuris/security/pdf-signing";
import { makeTestCertificate } from "@verasjuris/security/testing";
import { createMalwareScanner, LocalPrivateStorageProvider } from "@verasjuris/storage";
import { eq, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { resolveAppEncryptionKey, VAULT_SECRET_NAME } from "./app-encryption-key.js";
import { call, registerVerified } from "./test-helpers.js";

// biome-ignore lint/suspicious/noExplicitAny: respostas JSON inspecionadas nos testes.
type Json = Record<string, any>;

/** PDF mínimo e válido, com tabela de referências correta. */
function makePdf(text: string): Buffer {
  const stream = `BT /F1 12 Tf 20 100 Td (${text}) Tj ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let body = "%PDF-1.4\n";
  const offsets = objects.map((object, index) => {
    const at = body.length;
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return at;
  });
  const start = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  body += offsets.map((at) => `${String(at).padStart(10, "0")} 00000 n \n`).join("");
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`;
  return Buffer.from(body, "latin1");
}

import { SAMPLE_FOLDER, samplePdf } from "./modules/integration-hub/native-homologation.js";

describe("Peticionamento e importação", () => {
  const started = createTestDatabase();
  const email = new MemoryEmailProvider();
  const key = "pje-tribunal";
  const processNumber = "08000012220268150001";
  let database: Awaited<ReturnType<typeof createTestDatabase>>;
  let app: FastifyInstance;
  let storageRoot: string;
  let cookie: string;
  let userId: string;
  let orgId: string;
  let inpiDown = true;
  let sent: HubHttpRequest[] = [];
  let respond: (request: HubHttpRequest) => HubHttpResponse;
  const pfxBase64 = makeTestCertificate("ICP-Brasil", new Date("2040-01-01"));
  const confirm = { credits: 0, priceCents: 0 };

  const soap = (inner: string): HubHttpResponse => ({
    status: 200,
    headers: {},
    body: `<s:Envelope xmlns:s="x"><s:Body><r>${inner}</r></s:Body></s:Envelope>`,
  });
  const receipt = makePdf("Recibo").toString("base64");
  const accepted = () =>
    soap(
      `<sucesso>true</sucesso><mensagem>Processo 0800001-22.2026.8.15.0001 distribuido</mensagem>` +
        `<protocoloRecebimento>26000999</protocoloRecebimento><dataOperacao>20261223170000</dataOperacao>` +
        `<recibo>${receipt}</recibo>`,
    );
  const hub = (suffix: string) => `/v1/organizations/${orgId}/integration-hub${suffix}`;
  const root = (suffix: string) => `/v1/platform/integration-hub${suffix}`;

  async function upload(name: string, content: Buffer, mime = "application/pdf") {
    const created = await call(
      app,
      "POST",
      `/v1/organizations/${orgId}/documents`,
      { title: name, ownerType: "organization", ownerId: orgId, status: "active" },
      cookie,
    );
    expect(created.statusCode, created.body).toBe(201);
    const id = created.json<Json>().document.id as string;
    const boundary = "vjtest";
    const payload = Buffer.concat([
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: ${mime}\r\n\r\n`,
      ),
      content,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);
    const uploaded = await app.inject({
      method: "POST",
      url: `/v1/organizations/${orgId}/documents/${id}/versions`,
      headers: {
        [CSRF_HEADER]: "1",
        cookie: `${SESSION_COOKIE}=${cookie}`,
        "content-type": `multipart/form-data; boundary=${boundary}`,
      },
      payload,
    });
    expect(uploaded.statusCode, uploaded.body).toBe(201);
    return id;
  }

  beforeAll(async () => {
    database = await started;
    await seedReferenceData(database.db);
    storageRoot = await mkdtemp(path.join(tmpdir(), "vj-filing-"));
    app = await buildApp({
      db: database.db,
      logger: false,
      webOrigin: "http://127.0.0.1:3000",
      isProduction: false,
      email,
      storage: new LocalPrivateStorageProvider(storageRoot),
      malwareScanner: createMalwareScanner({ MALWARE_SCANNER_PROVIDER: "not_configured" }),
      appEncryptionKey: "chave-de-teste",
      cronSecret: "segredo-do-agendador",
      integrationHub: {
        liveCalls: true,
        nativeProbes: {
          djen: async () => "TJPB: 10 comunicações.",
          inpi: async () => {
            if (inpiDown) throw new Error("A RPI respondeu HTTP 503.");
            return "RPI 2920.";
          },
        },
        transport: async (request) => {
          sent.push(request);
          return respond(request);
        },
      },
    });
    cookie = await registerVerified(app, email, {
      displayName: "Advogada Teste",
      email: "lia.filing@exemplo.com",
    });
    const session = await call(app, "GET", "/v1/auth/session", undefined, cookie);
    userId = session.json<Json>().account.user.id;
    const org = await call(app, "POST", "/v1/organizations", { name: "Escritório Lia" }, cookie);
    orgId = org.json<Json>().organization.id;
    await database.db
      .insert(platformStaff)
      .values({ userId, roleKey: "SUPER_ADMIN", status: "active", mfaRequired: false });

    // Homologação do tribunal: as três operações com teste aprovado.
    respond = accepted;
    await call(
      app,
      "POST",
      root("/connectors/pje/duplicate"),
      { key, name: "PJe Tribunal", baseUrl: "https://pje.tribunal.jus.br/mni" },
      cookie,
    );
    const credentials = { login: "52998224725", senha: "senha-mni" };
    const file = { name: "t.pdf", mime: "application/pdf", base64: receipt };
    const petition = { tipo_peticao: "57", descricao: "Teste" };
    const tests: Record<string, Json> = {
      consultar_processo: { params: { numero: processNumber } },
      peticionar: { params: { ...petition, numero: processNumber }, documents: { peticao: file } },
      peticao_inicial: {
        params: {
          ...petition,
          classe: "7",
          assunto: "1",
          localidade: "1",
          valor_causa: "1.00",
          autores: [{ nome: "A" }],
          reus: [{ nome: "B" }],
          advogado_nome: "Lia",
          advogado_oab: "PB1",
        },
        documents: { peticao: file, anexos: file },
      },
    };
    for (const [operation, body] of Object.entries(tests)) {
      const result = await call(
        app,
        "POST",
        root(`/connectors/${key}/operations/${operation}/test`),
        { ...body, credentials, confirmExternalEffect: true },
        cookie,
      );
      expect(result.json<Json>().status, result.body).toBe("succeeded");
    }
    for (const action of ["homologate", "activate"]) {
      const step = await call(
        app,
        "POST",
        root(`/connectors/${key}/transition`),
        { action, notes: "tribunal aprovou" },
        cookie,
      );
      expect(step.statusCode, step.body).toBe(200);
    }
    await call(app, "PUT", hub(`/connectors/${key}/credentials`), { credentials }, cookie);
  });

  beforeEach(() => {
    sent = [];
    respond = accepted;
  });

  afterAll(async () => {
    await app.close();
    await database.close();
    await rm(storageRoot, { recursive: true, force: true });
  });

  const draft = async (petitionDocumentId: string, extra: Json = {}) => {
    const created = await call(
      app,
      "POST",
      hub("/filings"),
      {
        kind: "intermediate",
        connectorKey: key,
        title: "Contestação",
        documentTypeCode: "57",
        description: "Contestação",
        petitionDocumentId,
        processNumber: "0800001-22.2026.8.15.0001",
        ...extra,
      },
      cookie,
    );
    expect(created.statusCode, created.body).toBe(201);
    return created.json<Json>().filing.id as string;
  };
  const send = (id: string, body: Json = {}) =>
    call(
      app,
      "POST",
      hub(`/filings/${id}/send`),
      { authorize: true, confirm, certificate: { pfxBase64, password: "senha" }, ...body },
      cookie,
    );
  const statusOf = async (id: string) =>
    (await database.db.query.hubFilings.findFirst({ where: eq(hubFilings.id, id) }))?.status;

  it("só o advogado com OAB autoriza, e nada sai sem autorização ou assinatura", async () => {
    const id = await draft(await upload("a.pdf", makePdf("Peticao A")));
    expect((await send(id)).statusCode).toBe(403);
    await database.db
      .insert(lawyerProfiles)
      .values({ userId, professionalName: "Advogada Teste", oabNumber: "12345", oabUf: "PB" })
      .onConflictDoUpdate({
        target: lawyerProfiles.userId,
        set: { professionalName: "Advogada Teste", oabNumber: "12345", oabUf: "PB" },
      });
    // Inscrição só digitada não autoriza: precisa ter sido conferida.
    expect((await send(id)).statusCode).toBe(403);
    await database.db
      .update(lawyerProfiles)
      .set({ oabVerificationStatus: "verified" })
      .where(eq(lawyerProfiles.userId, userId));
    expect((await send(id, { authorize: false })).statusCode).toBe(400);
    const unsigned = await send(id, { certificate: undefined });
    expect(unsigned.statusCode).toBe(400);
    expect(unsigned.body).toContain("não está assinado");
    expect((await send(id, { certificate: { pfxBase64, password: "x" } })).statusCode).toBe(400);
    expect(sent).toHaveLength(0);
    expect(await statusOf(id)).toBe("draft");
  });

  it("assina, protocola uma única vez, guarda o recibo e acompanha", async () => {
    const id = await draft(await upload("b.pdf", makePdf("Peticao B")), {
      attachmentDocumentIds: [await upload("rg.pdf", makePdf("RG"))],
      attachmentTypeCode: "3",
    });
    const done = await send(id);
    expect(done.json<Json>().filing, done.body).toMatchObject({
      status: "protocolled",
      protocol: "26000999",
      hasReceipt: true,
      processNumber,
      authorization: {
        oab: "PB12345",
        signature: "a1",
        certificate: "ADVOGADA TESTE:12345678909",
      },
    });
    const body = String(sent[0]!.body);
    const contents = [...body.matchAll(/<int:conteudo>([^<]+)</g)].map((m) =>
      Buffer.from(m[1]!, "base64"),
    );
    expect(contents).toHaveLength(2);
    expect(contents.every((pdf) => isPdfSigned(pdf))).toBe(true);

    expect((await send(id)).statusCode).toBe(409);
    expect(sent).toHaveLength(1);

    const stored = JSON.stringify(await database.db.select().from(hubFilings));
    for (const secret of ["26000999", "52998224725", pfxBase64.slice(0, 80), "senha"]) {
      expect(stored).not.toContain(secret);
    }
    const pdf = await call(app, "GET", hub(`/filings/${id}/receipt`), undefined, cookie);
    expect(pdf.headers["content-type"]).toBe("application/pdf");
    expect(pdf.rawPayload.subarray(0, 5).toString()).toBe("%PDF-");
    // O recibo não vaza em listas.
    const list = await call(app, "GET", hub("/filings"), undefined, cookie);
    expect(list.body).not.toContain(receipt.slice(0, 60));

    respond = () =>
      soap(
        `<sucesso>true</sucesso><processo>` +
          `<movimento dataHora="20261220090000"><movimentoLocal descricao="Distribuido"/></movimento>` +
          `<movimento dataHora="20261223100000"><movimentoNacional codigoNacional="60"><complemento>Juntada de peticao</complemento></movimentoNacional></movimento>` +
          `</processo>`,
      );
    const tracked = await call(app, "POST", hub(`/filings/${id}/track`), {}, cookie);
    expect(tracked.json<Json>().filing.movements, tracked.body).toEqual([
      { at: "2026-12-23T10:00:00-03:00", description: "Juntada de peticao" },
      { at: "2026-12-20T09:00:00-03:00", description: "Distribuido" },
    ]);
  });

  it("protocola petição inicial e lê o número distribuído", async () => {
    const person = { tipoPessoa: "fisica", documento: "529.982.247-25" };
    const id = await draft(await upload("c.pdf", makePdf("Inicial")), {
      kind: "initial",
      purpose: "recurso",
      relatedProcessNumber: "0800001-22.2026.8.15.0001",
      processNumber: undefined,
      classCode: "7",
      subjectCode: "10433",
      localityCode: "2001",
      claimValueCents: 150_000,
      freeJustice: true,
      plaintiffs: [{ ...person, nome: "Ana Souza" }],
      defendants: [{ nome: "Empresa Ré", tipoPessoa: "juridica" }],
    });
    const done = await send(id);
    expect(done.json<Json>().filing, done.body).toMatchObject({
      kind: "initial",
      status: "protocolled",
      processNumber,
    });
    expect(String(sent[0]!.body)).toContain("<int:valorCausa>1500.00</int:valorCausa>");
    expect(String(sent[0]!.body)).toContain('inscricao="PB12345"');
    expect(String(sent[0]!.body)).toContain(`numero="${"0".repeat(20)}"`);
    expect(String(sent[0]!.body)).toContain(
      `<int:processoVinculado numeroProcesso="${processNumber}" vinculo="OR"/>`,
    );
  });

  it("recusa do tribunal permite corrigir e reenviar; queda fica como incerta", async () => {
    const id = await draft(await upload("d.pdf", makePdf("Peticao D")));
    respond = () => soap("<sucesso>false</sucesso><mensagem>Tipo invalido</mensagem>");
    expect((await send(id)).json<Json>().filing).toMatchObject({
      status: "rejected",
      message: "Tipo invalido",
      protocol: null,
    });
    respond = () => ({ status: 502, headers: {}, body: "" });
    expect((await send(id)).json<Json>().filing.status).toBe("uncertain");
    expect((await send(id)).statusCode).toBe(409);

    // Conferido no tribunal que não chegou: volta a poder ser enviado.
    const resolve = (body: Json) => call(app, "POST", hub(`/filings/${id}/resolve`), body, cookie);
    expect((await resolve({ outcome: "not_received" })).json<Json>().filing.status).toBe(
      "rejected",
    );
    respond = accepted;
    expect((await send(id)).json<Json>().filing.status).toBe("protocolled");
    expect((await resolve({ outcome: "not_received" })).statusCode).toBe(409);
    const history = await call(app, "GET", hub(`/filings/${id}/history`), undefined, cookie);
    expect(history.json<{ items: Json[] }>().items.map((item) => item.label)).toEqual([
      "Rascunho criado",
      "Envio autorizado",
      "Envio autorizado",
      "Conferência registrada",
      "Envio autorizado",
    ]);
  });

  it("não protocola a mesma peça duas vezes, nem por outro rascunho", async () => {
    const pdf = makePdf("Peticao unica");
    const first = await draft(await upload("u1.pdf", pdf));
    const second = await draft(await upload("u2.pdf", pdf));
    const results = await Promise.all([send(first), send(second)]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    expect(sent).toHaveLength(1);
    // A mesma peça em outro processo é legítima.
    const other = await draft(await upload("u3.pdf", pdf), {
      processNumber: "0800002-07.2026.8.15.0001",
    });
    expect((await send(other)).json<Json>().filing.status).toBe("protocolled");
  });

  it("registra o protocolo que o advogado fez no site do tribunal", async () => {
    const id = await draft(await upload("manual.pdf", makePdf("Peticao manual")));
    const manual = () =>
      call(
        app,
        "POST",
        hub(`/filings/${id}/resolve`),
        { outcome: "filed_manually", protocol: "PROT-777" },
        cookie,
      );
    const done = await manual();
    expect(done.json(), done.body).toMatchObject({
      filing: { status: "protocolled", protocol: "PROT-777", authorization: null },
    });
    expect((await manual()).statusCode).toBe(409);
  });

  it("recusa certificado de outra pessoa", async () => {
    const id = await draft(await upload("e.pdf", makePdf("Peticao E")));
    const name = (professionalName: string) =>
      database.db
        .update(lawyerProfiles)
        .set({ professionalName })
        .where(eq(lawyerProfiles.userId, userId));
    await name("Outra Pessoa");
    const refused = await send(id);
    await name("Advogada Teste");
    expect(refused.statusCode).toBe(400);
    expect(refused.body).toContain("não está no nome");
    expect(sent).toHaveLength(0);
  });

  it("não expõe protocolos a outro escritório", async () => {
    const id = await draft(await upload("f.pdf", makePdf("Peticao F")));
    const outsider = await registerVerified(app, email, {
      displayName: "Rui",
      email: "rui.filing@exemplo.com",
    });
    for (const [method, path] of [
      ["GET", "/filings"],
      ["GET", `/filings/${id}/history`],
      ["DELETE", `/filings/${id}`],
      ["POST", `/filings/${id}/send`],
    ] as const) {
      const body = method === "POST" ? { authorize: true, confirm } : undefined;
      const res = await call(app, method, hub(path), body, outsider);
      expect([403, 404], res.body).toContain(res.statusCode);
    }
    const courts = await call(app, "GET", root("/courts"), undefined, outsider);
    expect([403, 404]).toContain(courts.statusCode);
  });

  it("cria o conector do tribunal pelo diretório, sem liberá-lo", async () => {
    const add = (court: string) => call(app, "POST", root("/courts"), { court }, cookie);
    const created = await add("tjmrs-eproc-1g");
    expect(created.statusCode, created.body).toBe(201);
    expect(created.json<Json>().connector.status).not.toBe("operational");
    expect((await add("tjmrs-eproc-1g")).statusCode).toBe(409);
    const list = await call(app, "GET", root("/courts"), undefined, cookie);
    const { items } = list.json<{ items: Json[] }>();
    expect(items.find((item) => item.key === "tjmrs-eproc-1g")?.status).toBeTruthy();
    expect(items.find((item) => item.key === "tjpb-pje-1g")).toMatchObject({
      evidence: "pattern",
      status: null,
    });
    for (const court of items) {
      if (court.key !== "tjmrs-eproc-1g") {
        expect((await add(court.key)).statusCode, court.key).toBe(201);
      }
    }
  });

  it("lê imagem com OCR do navegador e vincula ao cliente citado", async () => {
    const [client] = await database.db
      .insert(crmClients)
      .values({
        organizationId: orgId,
        personType: "person",
        fullName: "Ana Souza",
        cpfNormalized: "52998224725",
      })
      .returning();
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
      "base64",
    );
    const documentId = await upload("foto.png", png, "image/png");
    const importIt = async () => {
      const res = await call(app, "POST", hub("/connectors/cnis/imports"), { documentId }, cookie);
      return res.json<Json>().import;
    };
    expect((await importIt()).result.status).toBe("needs_ocr");
    const doc = await database.db.query.documents.findFirst({
      where: eq(documents.id, documentId),
    });
    const text =
      "Cadastro Nacional de Informações Sociais - CNIS\nNIT Vínculo Remuneração Competência\nCPF 529.982.247-25";
    const ocr = await call(
      app,
      "POST",
      `/v1/organizations/${orgId}/documents/${documentId}/versions/${doc!.currentVersionId}/ocr`,
      { pages: [{ pageNumber: 1, text, confidence: 91 }] },
      cookie,
    );
    expect(ocr.statusCode, ocr.body).toBe(201);
    const read = await importIt();
    expect(read.result).toMatchObject({ status: "processed", kind: { key: "cnis" } });
    expect(read.link.linked).toMatchObject({ type: "client", label: "Ana Souza" });
    expect(
      await database.db.query.documents.findFirst({ where: eq(documents.id, documentId) }),
    ).toMatchObject({ ownerType: "client", ownerId: client!.id, documentKind: "report" });
    // O texto fica disponível para a IA e a busca.
    expect(
      await database.db.query.documentPages.findFirst({
        where: eq(documentPages.documentVersionId, doc!.currentVersionId!),
      }),
    ).toMatchObject({ extractionMethod: "ocr", confidence: 91 });
  });

  it("lê e classifica documento importado, com o resultado cifrado", async () => {
    const text =
      "Cadastro Nacional de Informações Sociais - CNIS\nNIT Vínculo Remuneração Competência\n" +
      "CPF 529.982.247-25\n1 11.222.333/0001-81 EMPRESA MODELO LTDA 01/02/2010 31/12/2015\n";
    const documentId = await upload("cnis.txt", Buffer.from(text), "text/plain");
    const imported = await call(
      app,
      "POST",
      hub("/connectors/cnis/imports"),
      { documentId },
      cookie,
    );
    expect(imported.statusCode, imported.body).toBe(201);
    expect(imported.json<Json>().import.result).toMatchObject({
      status: "processed",
      kind: { key: "cnis" },
      matchesSource: true,
      fields: { cpfs: ["52998224725"] },
    });
    expect(JSON.stringify(await database.db.select().from(hubImports))).not.toContain(
      "52998224725",
    );
    const list = await call(app, "GET", hub("/connectors/cnis/imports"), undefined, cookie);
    expect(list.json<{ items: Json[] }>().items.map((item) => item.documentId)).toContain(
      documentId,
    );
  });

  it("homologa as públicas só com prova real e reaproveita a chave do Portal", async () => {
    respond = (request) => {
      const url = request.url;
      if (url.includes("camara.leg.br")) {
        return { status: 200, headers: {}, body: '{"dados":[{"dataHora":"x"}]}' };
      }
      if (url.includes("transparencia")) return { status: 200, headers: {}, body: '[{"id":1}]' };
      if (url.includes("bcb.gov.br")) return { status: 200, headers: {}, body: "[]" };
      return { status: 200, headers: {}, body: "<html>manutenção</html>" };
    };
    const run = async () => {
      const result = await call(app, "POST", root("/homologate-public"), {}, cookie);
      expect(result.statusCode, result.body).toBe(200);
      return Object.fromEntries(
        result.json<{ items: Json[] }>().items.map((item) => [item.key, item.result]),
      );
    };
    const first = await run();
    expect(first).toMatchObject({
      camara: "activated",
      banco_central: "failed",
      aneel: "failed",
      ceis: "needs_credential",
    });
    await call(
      app,
      "PUT",
      root("/connectors/portal_transparencia/credentials"),
      { credentials: { token: "chave-portal" } },
      cookie,
    );
    sent = [];
    expect(await run()).toMatchObject({
      camara: "already_active",
      portal_transparencia: "activated",
      ceis: "activated",
      cnep: "activated",
    });
    const portal = sent.filter((request) => request.url.includes("transparencia"));
    expect(portal.every((r) => r.headers["chave-api-dados"] === "chave-portal")).toBe(true);
  });

  it("prova os módulos próprios e tira do ar quem reprovar", async () => {
    const run = async () => {
      const res = await call(app, "POST", root("/homologate-native"), {}, cookie);
      expect(res.statusCode, res.body).toBe(200);
      return Object.fromEntries(
        res.json<{ items: Json[] }>().items.map((item) => [item.key, item.result]),
      );
    };
    const documents = {
      cnis: "activated",
      registrato: "activated",
      pje_calc: "activated",
      calculo_juridico: "activated",
    };
    expect(await run()).toEqual({ ...documents, djen: "activated", inpi: "failed" });
    inpiDown = false;
    expect(await run()).toMatchObject({ inpi: "activated" });
    inpiDown = true;
    await run();
    const list = await call(app, "GET", root("/connectors"), undefined, cookie);
    const status = Object.fromEntries(
      list.json<{ items: Json[] }>().items.map((item) => [item.key, item.status]),
    );
    expect(status).toMatchObject({ cnis: "operational", djen: "operational", inpi: "structured" });
    // O PDF de modelo não fica guardado.
    await expect(readdir(path.join(storageRoot, SAMPLE_FOLDER))).resolves.toEqual([]);
  });

  it("rotina diária: exige o segredo e testa só o que não está no ar", async () => {
    const cron = (secret?: string) =>
      app.inject({
        method: "GET",
        url: "/cron/hub-retest",
        headers: secret ? { authorization: `Bearer ${secret}` } : {},
      });
    expect((await cron()).statusCode).toBe(401);
    expect((await cron("errado")).statusCode).toBe(401);
    respond = () => ({ status: 503, headers: {}, body: "" });
    inpiDown = false;
    const ran = await cron("segredo-do-agendador");
    expect(ran.statusCode, ran.body).toBe(200);
    const items = Object.fromEntries(
      ran.json<{ items: Json[] }>().items.map((item) => [item.key, item.result]),
    );
    expect(items).toMatchObject({ inpi: "activated", aneel: "failed" });
    expect(items).not.toHaveProperty("djen");
    const capture = await app.inject({
      method: "GET",
      url: "/cron/court-communications",
      headers: { authorization: "Bearer segredo-do-agendador" },
    });
    expect(capture.json()).toEqual({ monitors: 0, created: 0, failed: 0, skipped: 0 });
  });

  it("guarda no Admin a chave do Datajud e a chave única do dados.gov.br", async () => {
    const saved = await call(
      app,
      "PUT",
      root("/connectors/datajud/credentials"),
      { credentials: { token: "APIKey chave-do-cnj" } },
      cookie,
    );
    expect(saved.statusCode, saved.body).toBe(200);
    expect(saved.json<Json>().connector).toMatchObject({
      status: "structured",
      hasPlatformCredential: true,
      missing: [],
    });
    expect(saved.body).not.toContain("chave-do-cnj");
    const { createHubContext, nativePlatformToken } = await import(
      "./modules/integration-hub/context.js"
    );
    const ctx = createHubContext({
      db: database.db,
      appEncryptionKey: "chave-de-teste",
    } as Parameters<typeof createHubContext>[0]);
    expect(await nativePlatformToken(ctx, "datajud")).toBe("APIKey chave-do-cnj");

    await call(
      app,
      "PUT",
      root("/connectors/consumidor_gov/credentials"),
      { credentials: { token: "chave-dados" } },
      cookie,
    );
    respond = () => ({ status: 200, headers: {}, body: '[{"id":"a","title":"Procon"}]' });
    sent = [];
    const tested = await call(
      app,
      "POST",
      root("/connectors/procons/operations/buscar_conjuntos/test"),
      { params: { termo: "Procon" } },
      cookie,
    );
    expect(tested.statusCode, tested.body).toBe(200);
    expect(sent[0]).toMatchObject({
      headers: { "chave-api-dados-abertos": "chave-dados" },
      url: "https://dados.gov.br/dados/api/publico/conjuntos-dados?pagina=1&isPrivado=false&nomeConjuntoDados=Procon",
    });
  });

  it("lê PDF em tabela e guarda competências e valores", async () => {
    const documentId = await upload(
      "calculo.pdf",
      samplePdf([
        [[40, "PJe-Calc - Planilha de Cálculo"]],
        [
          [40, "Líquido Devido ao Reclamante"],
          [450, "10.000,00"],
        ],
      ]),
    );
    const res = await call(
      app,
      "POST",
      hub("/connectors/pje_calc/imports"),
      { documentId },
      cookie,
    );
    expect(res.json<Json>().import.result).toMatchObject({
      matchesSource: true,
      highlights: [{ label: "Líquido devido", amountCents: 1_000_000 }],
    });
  });

  it("atualiza a definição do catálogo só onde ninguém mexeu", async () => {
    const other = await createTestDatabase();
    await seedReferenceData(other.db);
    const { ensureHubCatalog } = await import("./modules/integration-hub/context.js");
    await ensureHubCatalog(other.db);
    await other.db.execute(
      sql`update hub_connectors set purpose = 'antigo' where key in ('stj', 'tse')`,
    );
    await other.db.execute(
      sql`update hub_connectors set updated_at = now() + interval '1 minute' where key = 'tse'`,
    );
    // Nova instância do serviço: outro objeto de banco sobre a mesma conexão.
    await ensureHubCatalog(Object.create(other.db));
    const purpose = async (name: string) =>
      (await other.db.query.hubConnectors.findFirst({ where: eq(hubConnectors.key, name) }))
        ?.purpose;
    expect(await purpose("stj")).not.toBe("antigo");
    expect(await purpose("tse")).toBe("antigo");
    await other.close();
  });

  it("a chave de cifra exige as duas partes", async () => {
    const env = { APP_ENCRYPTION_KEY: "parte-da-vercel", APP_ENCRYPTION_KEY_SOURCE: "env+vault" };
    const errors: string[] = [];
    const resolve = () => resolveAppEncryptionKey(database.db, env, (m) => errors.push(m));
    expect(await resolve()).toBeNull();
    await database.db.execute(sql`create schema vault`);
    await database.db.execute(
      sql`create table vault.decrypted_secrets (name text, decrypted_secret text)`,
    );
    expect(await resolve()).toBeNull();
    expect(errors).toHaveLength(2);
    await database.db.execute(
      sql`insert into vault.decrypted_secrets values (${VAULT_SECRET_NAME}, ${"b".repeat(64)})`,
    );
    const resolved = await resolve();
    expect(resolved).toMatch(/^[0-9a-f]{64}$/);
    expect(resolved).not.toContain("b".repeat(20));
    expect(await resolveAppEncryptionKey(database.db, { APP_ENCRYPTION_KEY: "só-env" })).toBe(
      "só-env",
    );
  });
});
