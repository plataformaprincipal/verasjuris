/** OpenAI com ferramentas, leitura de imagem e PDF, geração de imagem e transcrição. Sem SDK. */
import { AppError } from "@verasjuris/types";

export type StudioTool = {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
};
export type StudioContent =
  | { type: "input_text"; text: string }
  | { type: "input_image"; image_url: string }
  | { type: "input_file"; filename: string; file_data: string };
export type StudioInput =
  | { role: "user" | "assistant"; content: string | StudioContent[] }
  | { type: "function_call_output"; call_id: string; output: string }
  | Record<string, unknown>;
export type StudioCall = { id: string; name: string; arguments: Record<string, unknown> };
export type StudioSource = { title: string; url: string };
export type StudioUsage = {
  model: string;
  inputTokens: number;
  outputTokens: number;
  searches: number;
};
export type StudioReply = {
  text: string;
  calls: StudioCall[];
  sources: StudioSource[];
  usage: StudioUsage;
  /** Itens a devolver na próxima rodada, na ordem recebida. */
  output: Record<string, unknown>[];
  truncated: boolean;
};

type RawResponse = {
  model?: string;
  status?: string;
  output?: Array<Record<string, unknown>>;
  usage?: { input_tokens?: number; output_tokens?: number };
};

/** Modelos de raciocínio exigem guardar o raciocínio cifrado entre as rodadas. */
const reasons = (model: string) => /^(o\d|gpt-5(?!-chat))/.test(model);

export class OpenAIStudio {
  private readonly fetchImpl: typeof fetch;
  constructor(private readonly options: { apiKey: string; fetchImpl?: typeof fetch }) {
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  private async send(path: string, body: string | FormData, json: boolean, timeoutMs: number) {
    let response: Response;
    try {
      response = await this.fetchImpl(`https://api.openai.com/v1${path}`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${this.options.apiKey}`,
          ...(json ? { "content-type": "application/json" } : {}),
        },
        body,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      throw new AppError("AI_PROVIDER_UNAVAILABLE", "A IA demorou demais para responder.");
    }
    if (response.ok) return response;
    const detail = (await response.json().catch(() => null)) as {
      error?: { code?: string; message?: string };
    } | null;
    const code = detail?.error?.code ?? "";
    if (response.status === 429) {
      throw new AppError(
        code === "insufficient_quota" ? "AI_PROVIDER_UNAVAILABLE" : "AI_PROVIDER_RATE_LIMITED",
        code === "insufficient_quota"
          ? "A conta da OpenAI está sem saldo. A administração já pode ver isso no painel."
          : "A IA está com muitos pedidos agora. Tente de novo em instantes.",
      );
    }
    if (code === "content_policy_violation" || code === "moderation_blocked") {
      throw new AppError("VALIDATION_ERROR", "A IA recusou este pedido por segurança.");
    }
    throw new AppError(
      "AI_PROVIDER_UNAVAILABLE",
      code === "model_not_found"
        ? "O modelo de IA configurado não está disponível nesta conta."
        : `A IA não conseguiu atender agora (${response.status}).`,
    );
  }

  async respond(input: {
    model: string;
    instructions: string;
    input: StudioInput[];
    tools: StudioTool[];
    webSearch: boolean;
    maxOutputTokens: number;
    userId: string;
  }): Promise<StudioReply> {
    const response = await this.send(
      "/responses",
      JSON.stringify({
        model: input.model,
        instructions: input.instructions,
        input: input.input,
        max_output_tokens: input.maxOutputTokens,
        // O conteúdo é sigiloso: nada fica guardado no fornecedor além do prazo mínimo dele.
        store: false,
        safety_identifier: input.userId,
        ...(reasons(input.model) ? { include: ["reasoning.encrypted_content"] } : {}),
        tools: [
          ...input.tools.map((tool) => ({ type: "function", strict: false, ...tool })),
          ...(input.webSearch
            ? [{ type: "web_search", user_location: { type: "approximate", country: "BR" } }]
            : []),
        ],
      }),
      true,
      120_000,
    );
    const body = (await response.json()) as RawResponse;
    const output = body.output ?? [];
    const sources = new Map<string, StudioSource>();
    const calls: StudioCall[] = [];
    let text = "";
    let searches = 0;
    for (const item of output) {
      if (item.type === "web_search_call") searches += 1;
      if (item.type === "function_call") {
        let args: Record<string, unknown> = {};
        try {
          args = JSON.parse(String(item.arguments || "{}")) as Record<string, unknown>;
        } catch {
          // Argumento ilegível: a ferramenta recusa e a IA corrige na rodada seguinte.
        }
        calls.push({ id: String(item.call_id), name: String(item.name), arguments: args });
      }
      if (item.type === "message") {
        for (const part of (item.content ?? []) as Array<{
          type?: string;
          text?: string;
          refusal?: string;
          annotations?: Array<{ type?: string; url?: string; title?: string }>;
        }>) {
          text += part.text ?? part.refusal ?? "";
          for (const note of part.annotations ?? []) {
            if (note.type === "url_citation" && note.url && /^https?:\/\//.test(note.url)) {
              sources.set(note.url, { url: note.url, title: note.title || note.url });
            }
          }
        }
      }
    }
    return {
      text: text.trim(),
      calls,
      sources: [...sources.values()],
      output,
      truncated: body.status === "incomplete",
      usage: {
        model: body.model ?? input.model,
        inputTokens: body.usage?.input_tokens ?? 0,
        outputTokens: body.usage?.output_tokens ?? 0,
        searches,
      },
    };
  }

  /** Cria uma imagem ou altera uma existente. Devolve PNG. */
  async image(input: {
    model: string;
    prompt: string;
    size: "1024x1024" | "1536x1024" | "1024x1536";
    source?: { data: Uint8Array; mimeType: string };
  }): Promise<Uint8Array> {
    let response: Response;
    if (input.source) {
      const form = new FormData();
      form.set("model", input.model);
      form.set("prompt", input.prompt);
      form.set("size", input.size);
      form.set(
        "image",
        new Blob([new Uint8Array(input.source.data)], { type: input.source.mimeType }),
        input.source.mimeType === "image/png" ? "imagem.png" : "imagem.jpg",
      );
      response = await this.send("/images/edits", form, false, 180_000);
    } else {
      response = await this.send(
        "/images/generations",
        JSON.stringify({
          model: input.model,
          prompt: input.prompt,
          size: input.size,
          quality: "medium",
        }),
        true,
        180_000,
      );
    }
    const body = (await response.json()) as { data?: Array<{ b64_json?: string }> };
    const encoded = body.data?.[0]?.b64_json;
    if (!encoded) throw new AppError("AI_INVALID_RESPONSE", "A IA não devolveu a imagem.");
    return new Uint8Array(Buffer.from(encoded, "base64"));
  }

  /** Lê um texto em voz alta. Devolve MP3. */
  async speak(input: { model: string; text: string }): Promise<Uint8Array> {
    const response = await this.send(
      "/audio/speech",
      JSON.stringify({
        model: input.model,
        voice: "alloy",
        input: input.text,
        response_format: "mp3",
      }),
      true,
      60_000,
    );
    return new Uint8Array(await response.arrayBuffer());
  }

  async transcribe(input: {
    model: string;
    data: Uint8Array;
    mimeType: string;
    language: string;
  }): Promise<string> {
    const extension =
      { "audio/webm": "webm", "audio/mp4": "mp4", "audio/mpeg": "mp3", "audio/wav": "wav" }[
        input.mimeType
      ] ?? "webm";
    const form = new FormData();
    form.set("model", input.model);
    form.set("language", input.language);
    form.set(
      "file",
      new Blob([new Uint8Array(input.data)], { type: input.mimeType }),
      `audio.${extension}`,
    );
    const response = await this.send("/audio/transcriptions", form, false, 120_000);
    const body = (await response.json()) as { text?: string };
    return body.text?.trim() ?? "";
  }
}
