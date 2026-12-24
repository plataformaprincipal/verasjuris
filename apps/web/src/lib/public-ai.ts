import { CSRF_HEADER } from "@verasjuris/security/constants";
import { api } from "./integration-hub";
import type { ApiFailure } from "./types";

export type PublicTurn = { role: "user" | "assistant"; content: string };
export type DemoItem = {
  title: string;
  fields: Array<{ label: string; value: string }>;
  href: string | null;
};

export const publicAi = {
  chat: (message: string, history: PublicTurn[], locale: string) =>
    api<{ reply: string; remainingToday: number }>("/juris-one/public/chat", "POST", {
      message,
      locale,
      history: history.slice(-6),
    }),
  lookup: (key: string, body: Record<string, string>) =>
    api<{ source: string; remaining: number; items: DemoItem[] }>(
      `/public/demo/consultas/${key}`,
      "POST",
      body,
    ),
  deadline: (disponibilizado: string, dias: string) =>
    api<{ publishedOn: string; termStartsOn: string; dueOn: string }>(
      `/public/demo/prazo?${new URLSearchParams({ disponibilizado, dias })}`,
    ),
  async document(file: File): Promise<{ summary: string; remaining: number } | ApiFailure> {
    const form = new FormData();
    form.append("file", file);
    try {
      const response = await fetch("/api/v1/public/demo/documento", {
        method: "POST",
        headers: { [CSRF_HEADER]: "1" },
        body: form,
      });
      return (await response.json()) as { summary: string; remaining: number } | ApiFailure;
    } catch {
      return { error: { code: "NETWORK_ERROR", message: "Não foi possível enviar o arquivo." } };
    }
  },
};
