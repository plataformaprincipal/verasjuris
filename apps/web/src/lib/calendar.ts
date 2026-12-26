import { api } from "./integration-hub";
import type { CalendarEvent, DeadlineSummary, TaskSummary } from "./productivity";

export type EventDetail = CalendarEvent & {
  description: string | null;
  allDay: boolean;
  locationText: string | null;
  meetingUrl: string | null;
};
const root = (org: string) => `/organizations/${org}`;
export const calendar = {
  events: (org: string, from: Date, to: Date) =>
    api<{ events: EventDetail[] }>(
      `${root(org)}/calendar/events?from=${from.toISOString()}&to=${to.toISOString()}&limit=200`,
    ),
  tasks: (org: string) => api<{ tasks: TaskSummary[] }>(`${root(org)}/tasks?limit=100`),
  deadlines: (org: string) =>
    api<{ deadlines: DeadlineSummary[] }>(`${root(org)}/deadlines?limit=100`),
  create: (org: string, body: Record<string, unknown>) =>
    api<{ conflictWarning: string | null }>(`${root(org)}/calendar/events`, "POST", body),
  update: (org: string, id: string, body: Record<string, unknown>) =>
    api(`${root(org)}/calendar/events/${id}`, "PATCH", body),
  cancel: (org: string, id: string) => api(`${root(org)}/calendar/events/${id}/cancel`, "POST", {}),
  feed: (org: string) => api<{ on: boolean }>(`${root(org)}/calendar/feed`),
  newFeed: (org: string) => api<{ url: string }>(`${root(org)}/calendar/feed`, "POST", {}),
  stopFeed: (org: string) => api<{ on: boolean }>(`${root(org)}/calendar/feed`, "DELETE"),
};
