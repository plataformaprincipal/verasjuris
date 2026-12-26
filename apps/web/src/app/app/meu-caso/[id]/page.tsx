"use client";

import {
  Alert,
  Breadcrumb,
  Button,
  ErrorState,
  Input,
  LoadingState,
  PageHeader,
  Select,
  Textarea,
} from "@verasjuris/ui";
import {
  findLegalArea,
  getDefaultGuide,
  KIT_KEYS,
  KITS,
  type KitKey,
  type OrganizedStory,
} from "@verasjuris/validation";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Markdown } from "../../../../components/assistant/markdown";
import { AreaOptions } from "../../../../components/cases/area-options";
import { uploadOrgDocument } from "../../../../components/document-picker";
import { StoryServices } from "../../../../components/filings/catalog";
import { cents } from "../../../../components/market/quote-form";
import { Checkout } from "../../../../components/store/checkout";
import { cases, STORY_STATUS, type Story } from "../../../../lib/cases";
import { hubError, isApiFailure, money } from "../../../../lib/integration-hub";
import { STATES } from "../../../../lib/market";
import { store, type MyStore } from "../../../../lib/store";
import type { ApiFailure } from "../../../../lib/types";
import { useOrgContext } from "../../../../lib/use-org-context";

type Act = (task: () => Promise<{ story: Story } | ApiFailure>) => Promise<Story | null>;
type Props = { orgId: string; story: Story; act: Act; busy: boolean };

export default function CaseStoryPage() {
  const { id } = useParams<{ id: string }>();
  const { orgId } = useOrgContext();
  return orgId ? <StoryView key={id} id={id} orgId={orgId} /> : <LoadingState label="Carregando" />;
}

function StoryView({ id, orgId }: { id: string; orgId: string }) {
  const router = useRouter();
  const [story, setStory] = useState<Story | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const load = useCallback(async () => {
    const res = await cases.get(orgId, id);
    if (isApiFailure(res)) setError(hubError(res));
    else setStory(res.story);
  }, [orgId, id]);
  useEffect(() => void load(), [load]);
  const act: Act = async (task) => {
    setBusy(true);
    setError(null);
    const res = await task();
    setBusy(false);
    if (isApiFailure(res)) {
      setError(hubError(res));
      // O kit pode ter sido liberado antes de a IA falhar.
      void load();
      return null;
    }
    setStory(res.story);
    return res.story;
  };
  if (!story) {
    return error ? (
      <ErrorState title="Não foi possível abrir">
        {error} <a href="/app/meu-caso">Ver meus casos</a>
      </ErrorState>
    ) : (
      <LoadingState label="Abrindo caso" />
    );
  }
  const area = findLegalArea(story.areaKey);
  const checked = story.status === "confirmed" || story.status === "sent";
  const shared = { orgId, story, act, busy };
  return (
    <div className="vj-hub">
      <Breadcrumb
        items={[
          { label: "Painel", href: "/app" },
          { label: "Conte seu caso", href: "/app/meu-caso" },
          { label: story.title },
        ]}
      />
      <PageHeader
        title={story.title}
        description={[area?.name, STORY_STATUS[story.status][0]].filter(Boolean).join(". ")}
      />
      {story.urgent ? (
        <Alert tone="warning" title="Antes de tudo">
          {story.urgent}
        </Alert>
      ) : null}
      {error ? <Alert tone="error" title={error} /> : null}
      {checked && !editing ? (
        <section className="vj-card vj-stack" aria-labelledby="resumo">
          <h2 id="resumo" className="vj-card-title">
            Seu relato
          </h2>
          <p className="vj-prewrap">{story.organized?.summary}</p>
          <div className="vj-inline-actions">
            <Button variant="secondary" onClick={() => setEditing(true)}>
              Corrigir
            </Button>
          </div>
        </section>
      ) : (
        <Review {...shared} onSaved={() => setEditing(false)} />
      )}
      <Documents {...shared} />
      {checked ? (
        <>
          <Paths story={story} />
          {area?.kit || story.kitOpen || story.kitsReady.length ? <Kit {...shared} /> : null}
          <StoryServices storyId={story.id} areaKey={story.areaKey} />
          <Lawyer {...shared} />
        </>
      ) : null}
      <div>
        <Button
          variant="ghost"
          loading={busy}
          onClick={async () => {
            if (!window.confirm("Apagar este caso? O relato e o kit somem de vez.")) return;
            const res = await cases.remove(orgId, id);
            if (isApiFailure(res)) setError(hubError(res));
            else router.push("/app/meu-caso");
          }}
        >
          Apagar caso
        </Button>
      </div>
    </div>
  );
}

const EMPTY: OrganizedStory = {
  title: "",
  summary: "",
  facts: [],
  people: [],
  wants: "",
  missing: [],
};

/** A pessoa confere e corrige antes de qualquer coisa ser usada ou enviada. */
function Review({ orgId, story, act, busy, onSaved }: Props & { onSaved: () => void }) {
  const [areaKey, setAreaKey] = useState(story.areaKey ?? "");
  const [caseKey, setCaseKey] = useState(story.caseKey ?? "");
  const organized = story.organized ?? EMPTY;
  const [facts, setFacts] = useState(() =>
    organized.facts.map((fact) => ({ ...fact, id: crypto.randomUUID() })),
  );
  const area = findLegalArea(areaKey);
  const chosen = area?.cases.find((item) => item.key === caseKey);
  const questions = [
    ...new Set([...organized.missing, ...(chosen?.questions ?? []), ...(area?.questions ?? [])]),
  ];
  return (
    <form
      className="vj-card vj-stack"
      aria-labelledby="conferir"
      onSubmit={async (event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const text = (key: string) => String(form.get(key) ?? "").trim();
        const answers = Object.fromEntries(
          questions.flatMap((question, index) => {
            const answer = text(`q${index}`);
            return answer ? [[question, answer]] : [];
          }),
        );
        const saved = await act(() =>
          cases.update(orgId, story.id, {
            confirm: true,
            areaKey,
            caseKey: caseKey || null,
            organized: {
              ...organized,
              title: text("title"),
              summary: text("summary"),
              wants: text("wants"),
              facts: facts.filter((item) => item.what.trim()),
            },
            answers,
            amountCents: cents(form.get("amount")) ?? null,
            amountSince: text("since") || null,
          }),
        );
        if (saved) onSaved();
      }}
    >
      <h2 id="conferir" className="vj-card-title">
        Confira o que entendemos
      </h2>
      <p className="vj-hint">
        {story.by === "ai"
          ? "Organizado pela IA, só com o que você contou. Corrija o que estiver errado."
          : "A IA não respondeu agora. Separamos o texto por frases; ajuste à vontade."}
      </p>
      <div className="vj-filters">
        <label htmlFor="r-area">
          Área
          <Select
            id="r-area"
            required
            value={areaKey}
            onChange={(event) => {
              setAreaKey(event.target.value);
              setCaseKey("");
            }}
          >
            <option value="">Escolha</option>
            <AreaOptions />
          </Select>
        </label>
        <label htmlFor="r-caso">
          Caso
          <Select id="r-caso" value={caseKey} onChange={(event) => setCaseKey(event.target.value)}>
            <option value="">Outro</option>
            {area?.cases.map((item) => (
              <option key={item.key} value={item.key}>
                {item.name}
              </option>
            ))}
          </Select>
        </label>
      </div>
      <label className="vj-stack" htmlFor="r-titulo">
        Título
        <Input
          id="r-titulo"
          name="title"
          required
          minLength={5}
          maxLength={160}
          defaultValue={story.title}
        />
      </label>
      <label className="vj-stack" htmlFor="r-resumo">
        Resumo
        <Textarea
          id="r-resumo"
          name="summary"
          rows={5}
          required
          maxLength={4_000}
          defaultValue={organized.summary}
        />
      </label>
      <fieldset className="vj-stack vj-plain">
        <legend>Fatos, em ordem</legend>
        {facts.map((fact, index) => (
          <div key={fact.id} className="vj-fact">
            <Input
              aria-label={`Quando, fato ${index + 1}`}
              placeholder="Quando"
              maxLength={60}
              value={fact.when}
              onChange={(event) =>
                setFacts(
                  facts.map((item, i) =>
                    i === index ? { ...item, when: event.target.value } : item,
                  ),
                )
              }
            />
            <Input
              aria-label={`O que aconteceu, fato ${index + 1}`}
              maxLength={800}
              value={fact.what}
              onChange={(event) =>
                setFacts(
                  facts.map((item, i) =>
                    i === index ? { ...item, what: event.target.value } : item,
                  ),
                )
              }
            />
            <Button
              variant="ghost"
              aria-label={`Tirar fato ${index + 1}`}
              onClick={() => setFacts(facts.filter((_item, i) => i !== index))}
            >
              Tirar
            </Button>
          </div>
        ))}
        <div>
          <Button
            variant="secondary"
            onClick={() => setFacts([...facts, { id: crypto.randomUUID(), when: "", what: "" }])}
          >
            Mais um fato
          </Button>
        </div>
      </fieldset>
      <label className="vj-stack" htmlFor="r-quer">
        O que você quer
        <Textarea
          id="r-quer"
          name="wants"
          rows={2}
          maxLength={1_000}
          defaultValue={organized.wants}
        />
      </label>
      <fieldset className="vj-stack vj-plain">
        <legend>Para completar (opcional)</legend>
        {questions.map((question, index) => (
          <label key={question} className="vj-stack" htmlFor={`r-q${index}`}>
            {question}
            <Input
              id={`r-q${index}`}
              name={`q${index}`}
              maxLength={500}
              defaultValue={story.answers[question] ?? ""}
            />
          </label>
        ))}
      </fieldset>
      <div className="vj-filters">
        <label htmlFor="r-valor">
          Valor envolvido, R$ (opcional)
          <Input
            id="r-valor"
            name="amount"
            inputMode="decimal"
            defaultValue={
              story.amountCents ? (story.amountCents / 100).toFixed(2).replace(".", ",") : ""
            }
          />
        </label>
        <label htmlFor="r-desde">
          Desde quando (opcional)
          <Input id="r-desde" name="since" type="month" defaultValue={story.amountSince ?? ""} />
        </label>
      </div>
      <div>
        <Button type="submit" loading={busy}>
          Está certo, continuar
        </Button>
      </div>
    </form>
  );
}

function Documents({ orgId, story, act }: Props) {
  const [message, setMessage] = useState<string | null>(null);
  // A marca aparece na hora; o servidor recebe a lista inteira logo depois.
  const [items, setItems] = useState(story.documents);
  const latest = useRef(items);
  const labels = story.documents.map((item) => item.label).join("|");
  const [shown, setShown] = useState(labels);
  if (shown !== labels) {
    setShown(labels);
    setItems(story.documents);
    latest.current = story.documents;
  }
  if (!items.length) return null;
  const save = (label: string, patch: { done?: boolean; documentId?: string }) => {
    const documents = latest.current.map((item) =>
      item.label === label ? { ...item, ...patch } : item,
    );
    latest.current = documents;
    setItems(documents);
    void act(() => cases.update(orgId, story.id, { documents }));
  };
  return (
    <section className="vj-card vj-stack" aria-labelledby="docs">
      <h2 id="docs" className="vj-card-title">
        Documentos
      </h2>
      <p className="vj-hint">Marque o que você já tem. Guardar o arquivo é opcional.</p>
      {message ? <Alert tone="error" title={message} /> : null}
      <ul className="vj-checklist">
        {items.map((item) => (
          <li key={item.label}>
            <label className="vj-check">
              <input
                type="checkbox"
                checked={item.done}
                onChange={(event) => save(item.label, { done: event.target.checked })}
              />
              <span>{item.label}</span>
            </label>
            <label className="vj-button vj-button-ghost vj-upload">
              {item.documentId ? "Trocar arquivo" : "Guardar arquivo"}
              <span className="vj-visually-hidden">: {item.label}</span>
              <input
                type="file"
                className="vj-visually-hidden"
                accept="application/pdf,image/*"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (!file) return;
                  setMessage(null);
                  void uploadOrgDocument(orgId, file, item.label).then((res) => {
                    if ("message" in res) setMessage(res.message);
                    else save(item.label, { done: true, documentId: res.id });
                  });
                }}
              />
            </label>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Caminhos gratuitos primeiro. */
function Paths({ story }: { story: Story }) {
  const area = findLegalArea(story.areaKey);
  if (!area) return null;
  const guides = area.guides.flatMap((key) => {
    const guide = getDefaultGuide(key);
    return guide
      ? [
          {
            key,
            label: guide.services
              .map((item) => item.name)
              .slice(0, 2)
              .join(", "),
          },
        ]
      : [];
  });
  return (
    <section className="vj-card vj-stack" aria-labelledby="caminhos">
      <h2 id="caminhos" className="vj-card-title">
        Caminhos gratuitos e oficiais
      </h2>
      <ul className="vj-case-paths">
        {area.paths.map((path) => (
          <li key={path}>{path}</li>
        ))}
      </ul>
      {guides.length ? (
        <>
          <h3 className="vj-card-title">Fazer aqui, passo a passo</h3>
          <ul className="vj-case-paths">
            {guides.map((guide) => (
              <li key={guide.key}>
                <a href={`/app/assistido/${guide.key}`}>{guide.label}</a>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}

function Kit({ orgId, story, act, busy }: Props) {
  const [shop, setShop] = useState<MyStore | null>(null);
  const [buying, setBuying] = useState<KitKey | null>(null);
  useEffect(() => {
    void store.mine(orgId).then((res) => !isApiFailure(res) && setShop(res));
  }, [orgId]);
  if (story.kitOpen) {
    return (
      <section className="vj-card vj-stack" aria-labelledby="kit">
        <h2 id="kit" className="vj-card-title">
          {story.kitKey ? KITS[story.kitKey].name : "Kit"}
        </h2>
        {story.kit ? (
          <>
            <div className="vj-kit">
              <Markdown text={story.kit} />
            </div>
            <div className="vj-inline-actions">
              <a
                className="vj-button vj-button-primary"
                href={cases.kitUrl(orgId, story.id, "pdf")}
              >
                Baixar PDF
              </a>
              <a
                className="vj-button vj-button-secondary"
                href={cases.kitUrl(orgId, story.id, "docx")}
              >
                Baixar Word
              </a>
            </div>
          </>
        ) : (
          <p>O kit está pago e liberado. Falta escrever.</p>
        )}
        {story.kitLeft > 0 ? (
          <div className="vj-inline-actions">
            <Button
              variant={story.kit ? "ghost" : "primary"}
              loading={busy}
              onClick={() => void act(() => cases.rewriteKit(orgId, story.id))}
            >
              {story.kit ? "Escrever de novo" : "Escrever o kit"}
            </Button>
            <span className="vj-hint">
              {story.kitLeft === 1 ? "Resta 1 versão." : `Restam ${story.kitLeft} versões.`}
            </span>
          </div>
        ) : null}
      </section>
    );
  }
  const best = findLegalArea(story.areaKey)?.kit;
  const product = (key: KitKey) => shop?.products.find((item) => item.sku === KITS[key].sku);
  const tracking = shop?.products.find((item) => item.sku === "ADDON_ACOMPANHAMENTO");
  const wanted = buying ? product(buying) : null;
  return (
    <section className="vj-stack" aria-labelledby="kits">
      <h2 id="kits" className="vj-section-title">
        Kit para resolver
      </h2>
      <p>
        Organiza o seu relato em um material pronto para usar. Não é parecer nem substitui um
        advogado.
      </p>
      {shop && wanted ? (
        <Checkout
          orgId={orgId}
          data={shop}
          product={wanted}
          billing="monthly"
          onClose={() => setBuying(null)}
          onPaid={() => {
            const key = buying!;
            setBuying(null);
            void act(() => cases.openKit(orgId, story.id, key));
          }}
        />
      ) : (
        <div className="vj-plan-grid">
          {KIT_KEYS.filter(
            (key) =>
              key !== "empresarial" || best === "empresarial" || story.kitsReady.includes(key),
          ).map((key) => {
            const item = product(key);
            const ready = story.kitsReady.includes(key);
            return (
              <article key={key} className="vj-plan" aria-labelledby={`k-${key}`}>
                <h3 id={`k-${key}`}>{KITS[key].name}</h3>
                <p className="vj-plan-price">
                  <strong>{ready ? "Já pago" : money(item?.oneTimeCents ?? 0)}</strong>
                </p>
                <p>
                  {key === best ? <strong>Indicado para o seu caso. </strong> : null}
                  {KITS[key].text}
                </p>
                <ul className="vj-plan-benefits">
                  {KITS[key].includes.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
                <div className="vj-plan-action">
                  {ready ? (
                    <Button
                      loading={busy}
                      onClick={() => void act(() => cases.openKit(orgId, story.id, key))}
                    >
                      Usar neste caso
                    </Button>
                  ) : (
                    <Button
                      variant={key === best ? "primary" : "secondary"}
                      disabled={!item?.canBuy}
                      onClick={() => setBuying(key)}
                    >
                      {item?.canBuy === false ? "Vendas fechadas" : "Comprar"}
                    </Button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
      {tracking?.canBuy && !buying ? (
        <p>
          Já tem processo?{" "}
          <a href={`/app/assinatura?plano=${tracking.sku}`}>
            Acompanhe até 3 por {money(tracking.monthlyCents ?? 0)} por mês
          </a>
          .
        </p>
      ) : null}
    </section>
  );
}

function Lawyer({ orgId, story, act, busy }: Props) {
  const [open, setOpen] = useState(false);
  const area = findLegalArea(story.areaKey);
  if (story.sent && story.status === "sent") {
    return (
      <section className="vj-card vj-stack" aria-labelledby="adv">
        <h2 id="adv" className="vj-card-title">
          Pedido enviado
        </h2>
        <p>
          {story.request?.routingStatus === "no_partner"
            ? `Ainda não há advogado de ${area?.name ?? "sua área"} disponível. A equipe foi avisada e nada foi cobrado.`
            : `Um advogado de ${area?.name ?? "sua área"} recebe o resumo. Você vê a proposta antes de pagar.`}
        </p>
        <p>
          <a href="/app/marketplace?aba=orcamentos">Acompanhar em Minhas solicitações</a>
        </p>
      </section>
    );
  }
  return (
    <section className="vj-card vj-stack" aria-labelledby="adv">
      <h2 id="adv" className="vj-card-title">
        Falar com advogado
      </h2>
      <p>
        O pedido vai a um advogado que atua em {area?.name ?? "sua área"}, com a OAB conferida. Você
        não precisa contar de novo.
      </p>
      {open ? (
        <form
          className="vj-stack vj-form-narrow"
          onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            void act(() =>
              cases.send(orgId, story.id, {
                message: form.get("message"),
                city: String(form.get("city") ?? "") || undefined,
                state: form.get("state"),
                consent: form.get("consent") === "on",
              }),
            );
          }}
        >
          <label className="vj-stack" htmlFor="a-msg">
            O que o advogado vai ler
            <Textarea
              id="a-msg"
              name="message"
              rows={7}
              required
              minLength={30}
              maxLength={5_000}
              defaultValue={[story.organized?.summary, story.organized?.wants]
                .filter(Boolean)
                .join("\n\n")}
            />
          </label>
          <p className="vj-hint">Tire nomes, CPF e número de processo. Eles vêm depois.</p>
          <div className="vj-filters">
            <label htmlFor="a-uf">
              Estado
              <Select id="a-uf" name="state" required defaultValue="">
                <option value="" disabled>
                  Escolha
                </option>
                {STATES.map((state) => (
                  <option key={state}>{state}</option>
                ))}
              </Select>
            </label>
            <label htmlFor="a-cid">
              Cidade (opcional)
              <Input id="a-cid" name="city" maxLength={120} />
            </label>
          </div>
          <label className="vj-check">
            <input type="checkbox" name="consent" required />
            <span>Autorizo enviar este resumo. Meu nome só aparece depois da contratação.</span>
          </label>
          <div className="vj-inline-actions">
            <Button type="submit" loading={busy}>
              Enviar pedido
            </Button>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Agora não
            </Button>
          </div>
        </form>
      ) : (
        <div>
          <Button variant="secondary" onClick={() => setOpen(true)}>
            Pedir um advogado
          </Button>
        </div>
      )}
    </section>
  );
}
