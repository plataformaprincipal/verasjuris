"use client";

import { Alert, Badge, Button, Input, LoadingState, Select, Textarea } from "@verasjuris/ui";
import { useCallback, useEffect, useState } from "react";
import { hubError, isApiFailure, money } from "../../lib/integration-hub";
import {
  DELIVERY,
  market,
  STATES,
  type Category,
  type Seller,
  type SellerService,
} from "../../lib/market";
import type { Media } from "../../lib/media";
import { MediaPicker } from "../media/media";
import { cents } from "./quote-form";

const STATUS: Record<string, { tone: "success" | "info" | "warning" | "error"; text: string }> = {
  draft: { tone: "info", text: "Seu perfil ainda não aparece no marketplace." },
  pending: { tone: "info", text: "Estamos conferindo a sua OAB. Avisamos quando liberar." },
  active: { tone: "success", text: "Seu perfil está no ar." },
  suspended: { tone: "error", text: "Seu perfil foi suspenso. Fale com o atendimento." },
};

export function SellerPanel({ orgId }: { orgId: string }) {
  const [data, setData] = useState<Seller | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<SellerService | "new" | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const res = await market.seller();
    if (isApiFailure(res)) setError(hubError(res));
    else setData(res);
  }, []);
  useEffect(() => {
    void load();
    void market.categories().then((res) => !isApiFailure(res) && setCategories(res.items));
  }, [load]);
  if (!data) {
    return error ? (
      <Alert tone="error" title={error} />
    ) : (
      <LoadingState label="Carregando perfil" />
    );
  }
  if (data.status === "none") {
    return (
      <Alert tone="info" title="Para anunciar, faça o cadastro de parceiro">
        Você informa a OAB e a administração confere. <a href="/app/parceiro">Começar</a>
      </Alert>
    );
  }
  const status = STATUS[data.status] ?? STATUS.draft!;
  return (
    <div className="vj-stack">
      {error ? <Alert tone="error" title={error} /> : null}
      <Alert tone={status.tone} title={status.text} />
      <form
        className="vj-card vj-stack"
        onSubmit={async (event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          setBusy(true);
          const res = await market.saveSeller({
            headline: form.get("headline"),
            description: form.get("description"),
            selling: form.get("selling") === "on",
          });
          setBusy(false);
          if (isApiFailure(res)) setError(hubError(res));
          else {
            setError(null);
            setData(res);
          }
        }}
      >
        <h2 className="vj-card-title">Meu perfil de profissional</h2>
        <label className="vj-stack" htmlFor="v-titulo">
          Atuação em uma linha
          <Input id="v-titulo" name="headline" maxLength={200} defaultValue={data.headline} />
        </label>
        <label className="vj-stack" htmlFor="v-texto">
          Apresentação
          <Textarea
            id="v-texto"
            name="description"
            maxLength={6_000}
            rows={4}
            defaultValue={data.description}
          />
        </label>
        <p className="vj-meta">
          Informe sem prometer resultado, sem comparar com colegas e sem anunciar valores: são
          regras da OAB para publicidade.
        </p>
        <label className="vj-check">
          <input
            type="checkbox"
            name="selling"
            defaultChecked={["active", "pending"].includes(data.status)}
          />
          Quero aparecer no marketplace
        </label>
        <div>
          <Button type="submit" loading={busy}>
            Salvar perfil
          </Button>
        </div>
      </form>

      <Performance pro={data.pro} />

      <h2 className="vj-section-title">Meus anúncios</h2>
      <p className="vj-meta">
        {data.sponsoredSlots > 0
          ? `Destaques em uso: ${data.services.filter((item) => item.sponsored).length} de ${data.sponsoredSlots}. Serviço de advocacia não entra no destaque.`
          : "Quer aparecer primeiro? "}
        {data.sponsoredSlots > 0 ? null : (
          <a href="/app/assinatura?plano=ADDON_SPONSORED">Conheça o destaque patrocinado</a>
        )}
      </p>
      {editing ? (
        <ServiceForm
          key={editing === "new" ? "new" : editing.id}
          orgId={orgId}
          categories={categories}
          value={editing === "new" ? null : editing}
          canPublish={data.status === "active"}
          onDone={() => {
            setEditing(null);
            void load();
          }}
          onCancel={() => setEditing(null)}
        />
      ) : (
        <div>
          <Button onClick={() => setEditing("new")}>Criar anúncio</Button>
        </div>
      )}
      {data.services.map((item) => (
        <article key={item.id} className="vj-card vj-stack">
          <h3 className="vj-card-title">{item.title}</h3>
          <p>
            <Badge tone={item.hiddenReason ? "error" : item.active ? "success" : "neutral"}>
              {item.hiddenReason ? "Retirado do ar" : item.active ? "No ar" : "Pausado"}
            </Badge>{" "}
            {item.basePriceCents ? money(item.basePriceCents) : "Sob orçamento"}
          </p>
          {item.hiddenReason ? <Alert tone="error" title={item.hiddenReason} /> : null}
          <div className="vj-inline-actions">
            <Button variant="secondary" onClick={() => setEditing(item)}>
              Editar
            </Button>
            {item.hiddenReason ? null : (
              <Button
                variant="ghost"
                onClick={async () => {
                  const res = await market.saveService(orgId, { active: !item.active }, item.id);
                  if (isApiFailure(res)) setError(hubError(res));
                  else void load();
                }}
              >
                {item.active ? "Pausar" : "Publicar"}
              </Button>
            )}
            {data.sponsoredSlots > 0 &&
            !categories.find((category) => category.id === item.categoryId)?.regulated ? (
              <Button
                variant="ghost"
                aria-pressed={item.sponsored}
                onClick={async () => {
                  const res = await market.sponsor(item.id, !item.sponsored);
                  if (isApiFailure(res)) setError(hubError(res));
                  else {
                    setError(null);
                    setData(res);
                  }
                }}
              >
                {item.sponsored ? "Tirar destaque" : "Destacar"}
              </Button>
            ) : null}
            {item.active && !item.hiddenReason ? (
              <a href={`/marketplace-juridico/${item.id}`}>Ver no site</a>
            ) : null}
          </div>
        </article>
      ))}
    </div>
  );
}

function Performance({ pro }: { pro: boolean }) {
  const [data, setData] = useState<Extract<
    Awaited<ReturnType<typeof market.performance>>,
    { days: number }
  > | null>(null);
  useEffect(() => {
    if (pro) void market.performance().then((res) => !isApiFailure(res) && setData(res));
  }, [pro]);
  if (!pro) {
    return (
      <p>
        Veja visitas e pedidos de cada anúncio com o{" "}
        <a href="/app/assinatura?plano=ADDON_MARKETPLACE_PRO">Marketplace Profissional</a>.
      </p>
    );
  }
  if (!data) return <LoadingState label="Carregando desempenho" />;
  return (
    <section className="vj-stack" aria-labelledby="desempenho">
      <h2 id="desempenho" className="vj-section-title">
        Últimos {data.days} dias
      </h2>
      <div className="vj-table-wrap">
        <table className="vj-table">
          <thead>
            <tr>
              <th scope="col">Anúncio</th>
              <th scope="col">Visitas</th>
              <th scope="col">Favoritos (total)</th>
              <th scope="col">Pedidos de orçamento</th>
            </tr>
          </thead>
          <tbody>
            {data.items.map((item) => (
              <tr key={item.id}>
                <th scope="row">{item.title}</th>
                <td>{item.views}</td>
                <td>{item.favorites}</td>
                <td>{item.quotes}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function ServiceForm({
  orgId,
  categories,
  value,
  canPublish,
  onDone,
  onCancel,
}: {
  orgId: string;
  categories: Category[];
  value: SellerService | null;
  canPublish: boolean;
  onDone: () => void;
  onCancel: () => void;
}) {
  const [kind, setKind] = useState(value?.kind ?? "service");
  const [pricing, setPricing] = useState(value?.pricingModel ?? "quote_required");
  const [photo, setPhoto] = useState<Media[]>([]);
  const [file, setFile] = useState<Media[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const product = kind === "product";
  return (
    <form
      className="vj-card vj-stack"
      onSubmit={async (event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const text = (key: string) => String(form.get(key) ?? "").trim();
        setBusy(true);
        const res = await market.saveService(
          orgId,
          {
            categoryId: text("categoryId"),
            title: text("title"),
            description: text("description"),
            kind,
            deliveryMode: product ? "remote" : text("deliveryMode"),
            pricingModel: product ? "fixed" : pricing,
            basePriceCents:
              product || pricing !== "quote_required" ? (cents(form.get("price")) ?? null) : null,
            ...(text("estimatedDuration") ? { estimatedDuration: text("estimatedDuration") } : {}),
            city: text("city") || null,
            state: text("state") || null,
            ...(photo[0] ? { imageMediaId: photo[0].id } : {}),
            ...(file[0] ? { fileMediaId: file[0].id } : {}),
            ...(value ? {} : { active: canPublish }),
          },
          value?.id,
        );
        setBusy(false);
        if (isApiFailure(res)) setError(hubError(res));
        else onDone();
      }}
    >
      <h3 className="vj-card-title">{value ? "Editar anúncio" : "Novo anúncio"}</h3>
      <div className="vj-filters">
        <label htmlFor="a-tipo">
          O que você oferece
          <Select id="a-tipo" value={kind} onChange={(event) => setKind(event.target.value)}>
            <option value="service">Serviço</option>
            <option value="product">Produto digital (arquivo)</option>
          </Select>
        </label>
        <label htmlFor="a-area">
          Área
          <Select
            id="a-area"
            key={kind}
            name="categoryId"
            required
            defaultValue={value?.categoryId ?? ""}
          >
            <option value="" disabled>
              Escolha
            </option>
            {categories
              .filter((item) => !product || !item.regulated)
              .map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
          </Select>
        </label>
      </div>
      <label className="vj-stack" htmlFor="a-titulo">
        Título
        <Input
          id="a-titulo"
          name="title"
          required
          minLength={3}
          maxLength={200}
          defaultValue={value?.title}
        />
      </label>
      <label className="vj-stack" htmlFor="a-texto">
        Descrição
        <Textarea
          id="a-texto"
          name="description"
          required
          minLength={10}
          maxLength={8_000}
          rows={5}
          defaultValue={value?.description ?? ""}
        />
      </label>
      <div className="vj-filters">
        {product ? null : (
          <>
            <label htmlFor="a-modo">
              Atendimento
              <Select
                id="a-modo"
                name="deliveryMode"
                defaultValue={value?.deliveryMode ?? "remote"}
              >
                {Object.entries(DELIVERY).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </Select>
            </label>
            <label htmlFor="a-preco">
              Preço
              <Select
                id="a-preco"
                value={pricing}
                onChange={(event) => setPricing(event.target.value)}
              >
                <option value="quote_required">Sob orçamento</option>
                <option value="fixed">Valor fechado</option>
                <option value="starting_at">A partir de</option>
                <option value="hourly">Por hora</option>
              </Select>
            </label>
          </>
        )}
        {product || pricing !== "quote_required" ? (
          <label htmlFor="a-valor">
            Valor em R$
            <Input
              id="a-valor"
              name="price"
              inputMode="decimal"
              required
              defaultValue={
                value?.basePriceCents
                  ? (value.basePriceCents / 100).toFixed(2).replace(".", ",")
                  : ""
              }
            />
          </label>
        ) : null}
        <label htmlFor="a-prazo">
          Prazo (opcional)
          <Input
            id="a-prazo"
            name="estimatedDuration"
            maxLength={120}
            defaultValue={value?.estimatedDuration ?? ""}
          />
        </label>
        <label htmlFor="a-cidade">
          Cidade (opcional)
          <Input id="a-cidade" name="city" maxLength={120} defaultValue={value?.city ?? ""} />
        </label>
        <label htmlFor="a-uf">
          Estado (opcional)
          <Select id="a-uf" name="state" defaultValue={value?.state ?? ""}>
            <option value="">Todos</option>
            {STATES.map((state) => (
              <option key={state}>{state}</option>
            ))}
          </Select>
        </label>
      </div>
      <p className="vj-meta">
        Em serviço de advocacia o valor não aparece na vitrine: o cliente vê no orçamento.
      </p>
      <MediaPicker
        value={photo}
        onChange={setPhoto}
        onError={setError}
        max={1}
        accept=".jpg,.jpeg,.png,.webp"
        label={value?.imageMediaId ? "Trocar foto" : "Foto do anúncio"}
      />
      {product ? (
        <MediaPicker
          value={file}
          onChange={setFile}
          onError={setError}
          max={1}
          label={value?.hasFile ? "Trocar arquivo entregue" : "Arquivo entregue ao comprador"}
        />
      ) : null}
      {error ? <Alert tone="error" title={error} /> : null}
      <div className="vj-inline-actions">
        <Button type="submit" loading={busy}>
          Salvar anúncio
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}
