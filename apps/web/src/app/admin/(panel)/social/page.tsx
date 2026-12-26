"use client";

import {
  Alert,
  Button,
  EmptyState,
  ErrorState,
  Input,
  LoadingState,
  PageHeader,
} from "@verasjuris/ui";
import { useEffect, useState } from "react";
import { PostsPanel } from "../../../../components/backoffice/posts";
import { AdminNews } from "../../../../components/social/news";
import { AdminGroups } from "../../../../components/social/admin-groups";
import { MediaList } from "../../../../components/media/media";
import { api, dateTime, hubError, isApiFailure } from "../../../../lib/integration-hub";
import type { Media } from "../../../../lib/media";
import { REPORT_REASONS } from "../../../../lib/network";

type Queue = {
  totals: { posts: number; week: number; removed: number };
  items: Array<{
    id: string;
    kind: "post" | "comment" | "user";
    reporter: string;
    reported: string;
    reportedUserId: string | null;
    reason: string;
    description: string | null;
    content: string | null;
    attachments: Media[];
    gone: boolean;
    status: string;
    resolution: string | null;
    createdAt: string;
  }>;
};
const KIND = { post: "Publicação", comment: "Comentário", user: "Pessoa" } as const;

export default function AdminSocialPage() {
  const [data, setData] = useState<Queue | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void api<Queue>("/platform/social").then((res) =>
      isApiFailure(res) ? setError(hubError(res)) : setData(res),
    );
  }, []);
  if (!data) {
    return error ? (
      <ErrorState title="Não foi possível carregar">{error}</ErrorState>
    ) : (
      <LoadingState label="Carregando denúncias" />
    );
  }
  async function decide(id: string, action: "remove" | "dismiss", reason: string) {
    const res = await api<Queue>(`/platform/social/reports/${id}`, "POST", { action, reason });
    if (isApiFailure(res)) setError(hubError(res));
    else {
      setError(null);
      setData(res);
    }
  }
  return (
    <div className="vj-stack">
      <PageHeader
        title="Rede social"
        description="Denúncias e publicações. Toda decisão fica registrada."
      />
      <dl className="vj-figures">
        <div>
          <dt>Publicações</dt>
          <dd>{data.totals.posts}</dd>
        </div>
        <div>
          <dt>Últimos 7 dias</dt>
          <dd>{data.totals.week}</dd>
        </div>
        <div>
          <dt>Removidas</dt>
          <dd>{data.totals.removed}</dd>
        </div>
      </dl>
      {error ? <Alert tone="error" title={error} /> : null}
      {data.items.length ? null : (
        <EmptyState title="Nenhuma denúncia">Elas aparecem aqui assim que chegarem.</EmptyState>
      )}
      {data.items.map((item) => (
        <article key={item.id} className="vj-card vj-stack">
          <h2 className="vj-card-title">
            {KIND[item.kind]} de {item.reported}
          </h2>
          <p className="vj-meta">
            {REPORT_REASONS[item.reason as keyof typeof REPORT_REASONS] ?? item.reason}. Por{" "}
            {item.reporter}, {dateTime(item.createdAt)}
          </p>
          {item.description ? <p className="vj-prewrap">{item.description}</p> : null}
          {item.content ? (
            <blockquote className="vj-prewrap" translate="no">
              {item.content}
            </blockquote>
          ) : null}
          <MediaList items={item.attachments} />
          {item.resolution ? (
            <Alert
              tone="info"
              title={item.status === "resolved" ? "Conteúdo removido" : "Denúncia não aceita"}
            >
              {item.resolution}
            </Alert>
          ) : (
            <form
              className="vj-stack"
              onSubmit={(event) => {
                event.preventDefault();
                const form = new FormData(event.currentTarget);
                const action = (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value");
                void decide(
                  item.id,
                  action === "remove" ? "remove" : "dismiss",
                  String(form.get("reason")),
                );
              }}
            >
              <label className="vj-stack" htmlFor={`m-${item.id}`}>
                Motivo da decisão
                <Input id={`m-${item.id}`} name="reason" required minLength={5} maxLength={500} />
              </label>
              <div className="vj-inline-actions">
                {item.kind === "user" ? (
                  <a className="vj-button vj-button-secondary" href="/admin/usuarios">
                    Abrir usuários
                  </a>
                ) : (
                  <Button type="submit" value="remove" variant="danger" disabled={item.gone}>
                    Remover conteúdo
                  </Button>
                )}
                <Button type="submit" value="dismiss" variant="secondary">
                  Manter
                </Button>
              </div>
            </form>
          )}
        </article>
      ))}
      <PostsPanel />
      <AdminNews />
      <AdminGroups />
    </div>
  );
}
