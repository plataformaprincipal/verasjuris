import { api } from "./integration-hub";
import type { Media } from "./media";

export type Person = {
  userId: string;
  displayName: string;
  headline: string | null;
  avatarUrl: string | null;
  locationLabel: string | null;
  practiceAreas: string | null;
  verified: boolean;
};
export type Post = {
  id: string;
  authorUserId: string;
  body: string;
  visibility: string;
  hashtags: string | null;
  attachments: Media[];
  mentions: Array<{ userId: string; name: string }>;
  likeCount: number;
  commentCount: number;
  repostCount: number;
  likedByMe: boolean;
  bookmarkedByMe: boolean;
  repostedByMe: boolean;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
  author: Person;
};
export type Comment = {
  id: string;
  authorUserId: string;
  parentCommentId: string | null;
  body: string | null;
  createdAt: string;
  author: Person;
};
export type SocialProfile = {
  profile: {
    userId: string;
    bio: string | null;
    headline: string | null;
    practiceAreas: string | null;
    locationLabel: string | null;
    coverImageUrl: string | null;
    avatarUrl: string | null;
    profileVisibility: string;
    whoCanFollow: string;
    whoCanMessage: string;
    whoCanConnect: string;
  };
  author: Person;
  following: boolean;
  connected: boolean;
  connection: { id: string; status: string; incoming: boolean } | null;
  mine: boolean;
  counts: { followers: number; following: number };
};
export type Story = {
  id: string;
  body: string | null;
  mediaId: string | null;
  mediaType: string | null;
  seen: boolean;
  views: number | null;
  createdAt: string;
};
export type StoryPerson = {
  userId: string;
  name: string;
  avatarUrl: string | null;
  mine: boolean;
  items: Story[];
};
export type Connection = { id: string; status: string; incoming: boolean; user: Person };
type Feed = { items: Post[]; nextCursor: string | null };
type Stories = { people: StoryPerson[] };

const post = (id: string) => `/social/posts/${id}`;
const user = (id: string) => `/social/users/${id}`;
export const network = {
  feed: (query: Record<string, string>) =>
    api<Feed>(`/social/feed?${new URLSearchParams(Object.entries(query).filter(([, v]) => v))}`),
  trending: () => api<{ items: Post[] }>("/social/trending?window=7d&limit=20"),
  post: (id: string) => api<{ post: Post }>(post(id)),
  publish: (body: Record<string, unknown>) => api<{ post: Post }>("/social/posts", "POST", body),
  edit: (id: string, body: Record<string, unknown>) => api<{ post: Post }>(post(id), "PATCH", body),
  remove: (id: string) => api(post(id), "DELETE"),
  like: (id: string) => api<{ post: Post }>(`${post(id)}/likes`, "POST", {}),
  save: (id: string) => api<{ post: Post }>(`${post(id)}/bookmarks`, "POST", {}),
  repost: (id: string) => api<{ post: Post }>(`${post(id)}/reposts`, "POST", {}),
  hide: (id: string) => api(`${post(id)}/hide`, "POST", {}),
  comments: (id: string) => api<{ items: Comment[] }>(`${post(id)}/comments`),
  comment: (id: string, body: string, parentCommentId?: string) =>
    api(`${post(id)}/comments`, "POST", {
      body,
      ...(parentCommentId ? { parentCommentId } : {}),
    }),
  editComment: (id: string, body: string) => api(`/social/comments/${id}`, "PATCH", { body }),
  removeComment: (id: string) => api(`/social/comments/${id}`, "DELETE"),
  report: (kind: "posts" | "comments" | "users", id: string, body: Record<string, unknown>) =>
    api(`/social/${kind}/${id}/reports`, "POST", body),
  people: (q: string) =>
    api<{ items: Person[] }>(`/social/people?limit=30&q=${encodeURIComponent(q)}`),
  me: () => api<{ profile: { userId: string }; author: Person }>("/social/me"),
  saveMe: (body: Record<string, unknown>) => api("/social/me", "PATCH", body),
  profile: (id: string) => api<SocialProfile>(user(id)),
  follow: (id: string, on: boolean) => api(`${user(id)}/follow`, on ? "POST" : "DELETE"),
  followers: (id: string) => api<{ items: Array<{ user: Person }> }>(`${user(id)}/followers`),
  following: (id: string) => api<{ items: Array<{ user: Person }> }>(`${user(id)}/following`),
  block: (id: string, on: boolean) => api(`${user(id)}/block`, on ? "POST" : "DELETE"),
  blocked: () => api<{ items: Person[] }>("/social/blocks"),
  connections: () => api<{ items: Connection[] }>("/social/connections"),
  connect: (userId: string) => api("/social/connections/requests", "POST", { userId }),
  answer: (id: string, accept: boolean) =>
    api(`/social/connections/requests/${id}/${accept ? "accept" : "decline"}`, "POST", {}),
  disconnect: (id: string) => api(`/social/connections/${id}`, "DELETE"),
  stories: () => api<Stories>("/social/stories"),
  addStory: (body: Record<string, unknown>) => api<Stories>("/social/stories", "POST", body),
  seeStory: (id: string) => api(`/social/stories/${id}/view`, "POST", {}),
  removeStory: (id: string) => api<Stories>(`/social/stories/${id}`, "DELETE"),
};

export const REPORT_REASONS = {
  spam: "Spam ou golpe",
  abuse: "Ofensa ou assédio",
  confidential: "Expõe dados sigilosos",
  illegal: "Conteúdo ilegal",
  advertising: "Publicidade contra as regras da OAB",
  other: "Outro motivo",
} as const;
