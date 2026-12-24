import {
  assistantMemorySchema,
  assistantProjectSchema,
  assistantScheduleSchema,
  parseInput,
  sendAssistantMessageSchema,
  updateAssistantConversationSchema,
  uuidSchema,
} from "@verasjuris/validation";
import { CSRF_HEADER, SESSION_COOKIE } from "@verasjuris/security/constants";
import { AppError } from "@verasjuris/types";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { meta, requireAccount, type ApiDeps } from "../auth/routes.js";
import { readMultipartFile } from "../documents/upload.js";
import {
  activity,
  createSchedule,
  decideAction,
  deleteConversation,
  deleteProject,
  feedback,
  getMessages,
  overview,
  saveMemory,
  saveProject,
  sendMessage,
  setSchedule,
  transcribe,
  updateConversation,
  type AssistantCaller,
  type AssistantDeps,
} from "./service.js";
import type { AsUser } from "./tools.js";

export const assistantDeps = (deps: ApiDeps): AssistantDeps => ({
  db: deps.db,
  studio: deps.studio ?? null,
  ...(deps.datajud ? { datajud: deps.datajud } : {}),
  documents: {
    storage: deps.storage!,
    malwareScanner: deps.malwareScanner!,
    maxUploadBytes: deps.documentMaxUploadBytes ?? 25 * 1024 * 1024,
  },
});

/** Repete o pedido por dentro, com a mesma sessão: valem as permissões, regras e auditoria da tela. */
export function asUser(app: FastifyInstance, token: string, ip?: string): AsUser {
  return async <T>(
    method: "GET" | "POST" | "PATCH",
    url: string,
    body?: Record<string, unknown>,
  ): Promise<T> => {
    const response = await app.inject({
      method,
      url,
      ...(body ? { payload: JSON.parse(JSON.stringify(body)) as Record<string, unknown> } : {}),
      headers: { [CSRF_HEADER]: "1", cookie: `${SESSION_COOKIE}=${token}` },
      ...(ip ? { remoteAddress: ip } : {}),
    });
    const parsed = (response.body ? response.json() : {}) as T & {
      error?: { message?: string; details?: Array<{ path: string; message: string }> };
    };
    if (response.statusCode < 400) return parsed;
    const details = parsed.error?.details
      ?.map((item) => `${item.path}: ${item.message}`)
      .join("; ");
    throw new AppError(
      "VALIDATION_ERROR",
      [parsed.error?.message ?? "Não foi possível concluir.", details].filter(Boolean).join(" "),
    );
  };
}

const AUDIO = new Set(["audio/webm", "audio/mp4", "audio/mpeg", "audio/wav"]);

export async function registerAssistantRoutes(app: FastifyInstance, deps: ApiDeps) {
  const base = "/organizations/:organizationId/assistant";
  const assistant = assistantDeps(deps);
  const id = (request: FastifyRequest, key: string) =>
    parseInput(uuidSchema, (request.params as Record<string, string>)[key]);
  const who = async (request: FastifyRequest): Promise<AssistantCaller> => ({
    account: await requireAccount(deps, request),
    organizationId: id(request, "organizationId"),
    meta: meta(request),
    api: asUser(app, request.cookies[SESSION_COOKIE] ?? "", request.ip),
  });

  app.get(base, async (request) => overview(assistant, await who(request)));
  app.post(
    `${base}/messages`,
    { config: { rateLimit: { max: 20, timeWindow: "1 minute" } } },
    async (request, reply) =>
      reply
        .status(201)
        .send(
          await sendMessage(
            assistant,
            await who(request),
            parseInput(sendAssistantMessageSchema, request.body),
          ),
        ),
  );
  app.get(`${base}/conversations/:id/messages`, async (request) =>
    getMessages(assistant, await who(request), id(request, "id")),
  );
  app.patch(`${base}/conversations/:id`, async (request) => {
    const body = parseInput(updateAssistantConversationSchema, request.body);
    return updateConversation(assistant, await who(request), id(request, "id"), body);
  });
  app.delete(`${base}/conversations/:id`, async (request) =>
    deleteConversation(assistant, await who(request), id(request, "id")),
  );
  app.post(`${base}/projects`, async (request, reply) =>
    reply
      .status(201)
      .send(
        await saveProject(
          assistant,
          await who(request),
          parseInput(assistantProjectSchema, request.body),
        ),
      ),
  );
  app.put(`${base}/projects/:id`, async (request) =>
    saveProject(
      assistant,
      await who(request),
      parseInput(assistantProjectSchema, request.body),
      id(request, "id"),
    ),
  );
  app.delete(`${base}/projects/:id`, async (request) =>
    deleteProject(assistant, await who(request), id(request, "id")),
  );
  app.put(`${base}/memory`, async (request) =>
    saveMemory(assistant, await who(request), parseInput(assistantMemorySchema, request.body)),
  );
  app.get(`${base}/activity`, async (request) => activity(assistant, await who(request)));
  app.post(`${base}/actions/:id/:decision`, async (request) => {
    const decision = parseInput(
      z.enum(["approve", "reject"]),
      (request.params as Record<string, string>).decision,
    );
    return decideAction(assistant, await who(request), id(request, "id"), decision === "approve");
  });
  app.post(`${base}/schedules`, async (request, reply) =>
    reply
      .status(201)
      .send(
        await createSchedule(
          assistant,
          await who(request),
          parseInput(assistantScheduleSchema, request.body),
        ),
      ),
  );
  app.post(`${base}/schedules/:id/:action`, async (request) => {
    const action = parseInput(
      z.enum(["pause", "resume", "delete"]),
      (request.params as Record<string, string>).action,
    );
    return setSchedule(assistant, await who(request), id(request, "id"), action);
  });
  app.post(
    `${base}/transcriptions`,
    { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } },
    async (request) => {
      const caller = await who(request);
      const query = parseInput(
        z.object({
          seconds: z.coerce.number().min(0).max(600),
          language: z.enum(["pt", "en", "es"]).default("pt"),
          key: z.string().min(8).max(80),
        }),
        request.query,
      );
      const file = await readMultipartFile(request, 20 * 1024 * 1024);
      const mimeType = file.mimetype.split(";")[0]!.trim();
      if (!AUDIO.has(mimeType)) {
        throw new AppError("VALIDATION_ERROR", "Formato de áudio não aceito.");
      }
      return transcribe(assistant, caller, { data: file.data, mimeType, ...query });
    },
  );
  app.post(`${base}/feedback`, async (request, reply) => {
    const body = parseInput(
      z.object({
        messageId: uuidSchema,
        rating: z.enum(["positive", "negative"]),
        comment: z.string().trim().max(2_000).optional(),
      }),
      request.body,
    );
    return reply.status(201).send(await feedback(assistant, await who(request), body));
  });
}
