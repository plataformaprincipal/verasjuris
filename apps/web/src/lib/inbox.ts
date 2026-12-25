import { api } from "./integration-hub";
import type { Media } from "./media";

export type Thread = {
  id: string;
  kind: "order" | "support" | "direct";
  audience: string | null;
  subject: string;
  status: string;
  priority: string;
  urgent: boolean;
  dueAt: string | null;
  answered: boolean;
  engagementId: string | null;
  assignedToUserId: string | null;
  lastMessageAt: string;
  createdAt: string;
};
export type ThreadRow = Thread & {
  with: string;
  withUserId: string | null;
  preview: string;
  unread: number;
};
export type Message = {
  id: string;
  mine: boolean;
  fromTeam: boolean;
  author: string;
  body: string;
  attachments: Media[];
  deleted: boolean;
  createdAt: string;
};
export type Conversation = { thread: Thread; items: Message[] };
export type SupportRow = Thread & {
  person: string;
  email: string | null;
  assignedTo: string | null;
};

export const inbox = {
  list: () =>
    api<{ items: ThreadRow[]; unread: number; partner: boolean; urgentMinutes: number | null }>(
      "/inbox",
    ),
  read: (id: string) => api<Conversation>(`/inbox/threads/${id}`),
  send: (id: string, body: string, mediaIds: string[]) =>
    api<Conversation>(`/inbox/threads/${id}/messages`, "POST", { body, mediaIds }),
  remove: (id: string) => api(`/inbox/messages/${id}`, "DELETE"),
  close: (id: string) => api<Conversation>(`/inbox/threads/${id}/close`, "POST", {}),
  support: (body: Record<string, unknown>) => api<Conversation>("/inbox/support", "POST", body),
  order: (id: string) => api<Conversation>(`/inbox/orders/${id}`, "POST", {}),
  direct: (userId: string) => api<Conversation>(`/inbox/direct/${userId}`, "POST", {}),
};
export const supportAdmin = {
  list: (query: Record<string, string>) =>
    api<{ totals: Record<string, number>; items: SupportRow[] }>(
      `/platform/support?${new URLSearchParams(Object.entries(query).filter(([, v]) => v))}`,
    ),
  read: (id: string) => api<Conversation>(`/platform/support/${id}`),
  send: (id: string, body: string, mediaIds: string[]) =>
    api<Conversation>(`/platform/support/${id}/messages`, "POST", { body, mediaIds }),
  update: (id: string, body: Record<string, unknown>) =>
    api<Conversation>(`/platform/support/${id}`, "PATCH", body),
};
