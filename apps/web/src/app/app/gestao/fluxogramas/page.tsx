"use client";

import {
  Alert,
  Breadcrumb,
  Button,
  FormField,
  Input,
  LoadingState,
  PageHeader,
  Textarea,
} from "@verasjuris/ui";
import { PRACTICE_SKU } from "@verasjuris/validation";
import { useCallback, useState } from "react";
import { usePage } from "../../../../components/business/use-page";
import { FlowChart } from "../../../../components/practice/flow-chart";
import { BuyHere, StorySelect } from "../../../../components/practice/shared";
import { isApiFailure } from "../../../../lib/integration-hub";
import { practice, type Flow } from "../../../../lib/practice";
import { useOrgContext } from "../../../../lib/use-org-context";

export default function FlowsPage() {
  const { orgId } = useOrgContext();
  return (
    <div className="vj-hub">
      <Breadcrumb
        items={[{ label: "GestaoJuris", href: "/app/gestao" }, { label: "Fluxogramas" }]}
      />
      <PageHeader
        title="Fluxogramas"
        description="Descreva o caso ou o procedimento e receba o caminho desenhado."
      />
      {orgId ? <Flows orgId={orgId} /> : <LoadingState label="Carregando" />}
    </div>
  );
}

function Flows({ orgId }: { orgId: string }) {
  const load = useCallback(() => practice.panel(orgId), [orgId]);
  const { data, setData, error, busy, run, pending } = usePage(load);
  const [flow, setFlow] = useState<Flow | null>(null);
  const [story, setStory] = useState("");
  if (!data) return pending;
  const refresh = () => void load().then((res) => !isApiFailure(res) && setData(res));
  if (flow) {
    return (
      <FlowEditor
        key={flow.id}
        orgId={orgId}
        flow={flow}
        onClose={() => {
          setFlow(null);
          refresh();
        }}
      />
    );
  }
  return (
    <>
      {error ? <Alert tone="error" title={error} /> : null}
      {data.open ? (
        <form
          className="vj-card vj-stack vj-form-narrow"
          onSubmit={async (event) => {
            event.preventDefault();
            const form = Object.fromEntries(new FormData(event.currentTarget));
            const res = await run("create", () =>
              practice.createFlow(orgId, { ...form, ...(story ? { storyId: story } : {}) }),
            );
            if (res) setFlow(res);
          }}
        >
          <FormField id="w-title" label="Título">
            <Input id="w-title" name="title" required minLength={3} maxLength={160} />
          </FormField>
          <StorySelect orgId={orgId} value={story} onChange={setStory} />
          <FormField id="w-text" label="O que desenhar">
            <Textarea
              id="w-text"
              name="text"
              rows={5}
              required={!story}
              minLength={story ? undefined : 20}
              maxLength={8000}
              placeholder="Ex.: despejo por falta de pagamento, com tentativa de acordo antes"
            />
          </FormField>
          <div>
            <Button type="submit" loading={busy === "create"}>
              Desenhar
            </Button>
          </div>
          <p className="vj-hint">Usa 3 créditos.</p>
        </form>
      ) : (
        <BuyHere orgId={orgId} skus={[PRACTICE_SKU]} onPaid={refresh} />
      )}
      {data.flows.length ? (
        <section className="vj-card vj-stack">
          <h2 className="vj-card-title">Seus fluxogramas</h2>
          <ul className="vj-rows">
            {data.flows.map((item) => (
              <li key={item.id}>
                <span>{item.title}</span>
                <Button
                  variant="secondary"
                  loading={busy === item.id}
                  onClick={() =>
                    void run(item.id, () => practice.flow(orgId, item.id)).then(
                      (res) => res && setFlow(res),
                    )
                  }
                >
                  Abrir<span className="vj-visually-hidden"> {item.title}</span>
                </Button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}

function FlowEditor({ orgId, flow, onClose }: { orgId: string; flow: Flow; onClose: () => void }) {
  const { error, notice, busy, run } = usePage<never>(null);
  const [title, setTitle] = useState(flow.title);
  const [steps, setSteps] = useState(flow.steps);
  function download() {
    const svg = document.getElementById("fluxograma")!.cloneNode(true) as SVGElement;
    // Fora da página as variáveis de cor não existem.
    svg.setAttribute("color", "#1d2230");
    const text = new XMLSerializer()
      .serializeToString(svg)
      .replaceAll("var(--vj-white, #fff)", "#fff");
    const url = URL.createObjectURL(new Blob([text], { type: "image/svg+xml" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "fluxograma.svg";
    link.click();
    URL.revokeObjectURL(url);
  }
  return (
    <>
      <div className="vj-inline-actions">
        <Button variant="ghost" onClick={onClose}>
          Voltar
        </Button>
        <Button variant="secondary" onClick={download}>
          Baixar imagem
        </Button>
      </div>
      {error ? <Alert tone="error" title={error} /> : null}
      {notice ? <Alert tone="success" title={notice} /> : null}
      <section className="vj-card" aria-label="Desenho">
        <FlowChart title={title} steps={steps} />
      </section>
      <form
        className="vj-card vj-stack"
        onSubmit={(event) => {
          event.preventDefault();
          void run("save", () => practice.saveFlow(orgId, flow.id, { title, steps }), "Salvo");
        }}
      >
        <h2 className="vj-card-title">Passos</h2>
        <FormField id="x-title" label="Título">
          <Input
            id="x-title"
            value={title}
            required
            minLength={3}
            maxLength={160}
            onChange={(e) => setTitle(e.target.value)}
          />
        </FormField>
        <ol className="vj-stack">
          {steps.map((step, index) => (
            <li key={step.id}>
              <Input
                aria-label={`Passo ${index + 1}`}
                value={step.text}
                required
                maxLength={200}
                onChange={(e) =>
                  setSteps(
                    steps.map((item) =>
                      item.id === step.id ? { ...item, text: e.target.value } : item,
                    ),
                  )
                }
              />
              <p className="vj-hint">
                {step.next
                  .map((link) => {
                    const to = steps.findIndex((item) => item.id === link.to) + 1;
                    return `${link.label ? `${link.label}: ` : ""}vai para o passo ${to}`;
                  })
                  .join(". ") || "Fim"}
              </p>
            </li>
          ))}
        </ol>
        <div className="vj-form-actions">
          <Button type="submit" loading={busy === "save"}>
            Salvar
          </Button>
          <Button
            type="button"
            variant="ghost"
            loading={busy === "delete"}
            onClick={async () => {
              if (!window.confirm("Apagar este fluxograma?")) return;
              if (await run("delete", () => practice.removeFlow(orgId, flow.id))) onClose();
            }}
          >
            Apagar
          </Button>
        </div>
        <p className="vj-hint">Feito por IA. Confira os prazos antes de usar.</p>
      </form>
    </>
  );
}
