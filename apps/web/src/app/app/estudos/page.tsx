"use client";

import {
  Alert,
  Breadcrumb,
  Button,
  Input,
  LoadingState,
  PageHeader,
  Textarea,
} from "@verasjuris/ui";
import { useEffect, useState } from "react";
import { hubError, isApiFailure } from "../../../lib/integration-hub";
import { useOrgContext } from "../../../lib/use-org-context";
import { workspace, type Study } from "../../../lib/workspace";

const GRADES = [
  ["again", "Errei"],
  ["hard", "Difícil"],
  ["good", "Acertei"],
  ["easy", "Fácil"],
] as const;

export default function StudyPage() {
  const { orgId } = useOrgContext();
  const [study, setStudy] = useState<Study | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [deck, setDeck] = useState("");
  useEffect(() => {
    void workspace
      .study()
      .then((res) => (isApiFailure(res) ? setError(hubError(res)) : setStudy(res)));
  }, []);
  const card = study?.due.find((item) => !deck || item.deck === deck);
  const cards = study?.cards.filter((item) => !deck || item.deck === deck) ?? [];
  return (
    <div className="vj-hub">
      <Breadcrumb items={[{ label: "Painel", href: "/app" }, { label: "Estudos" }]} />
      <PageHeader
        title="Cartões de estudo"
        description="Errou, volta hoje. Acertou, volta cada vez mais tarde."
      />
      {error ? <Alert tone="error" title={error} /> : null}
      {!study ? (
        error ? null : (
          <LoadingState label="Carregando cartões" />
        )
      ) : (
        <>
          {study.decks.length ? (
            <nav className="vj-market-tabs" aria-label="Matérias">
              <button
                type="button"
                className="vj-chat-switch"
                aria-pressed={!deck}
                onClick={() => setDeck("")}
              >
                Todas
              </button>
              {study.decks.map((item) => (
                <button
                  key={item.name}
                  type="button"
                  className="vj-chat-switch"
                  aria-pressed={deck === item.name}
                  onClick={() => setDeck(item.name)}
                >
                  {item.name} ({item.due}/{item.total})
                </button>
              ))}
            </nav>
          ) : null}
          {card ? (
            <article className="vj-study" aria-live="polite">
              <p className="vj-meta">{card.deck}</p>
              <p className="vj-study-text vj-prewrap">{card.front}</p>
              {shown ? (
                <>
                  <hr />
                  <p className="vj-study-text vj-prewrap">{card.back}</p>
                  <div className="vj-inline-actions">
                    {GRADES.map(([grade, label]) => (
                      <Button
                        key={grade}
                        variant={grade === "good" ? "primary" : "secondary"}
                        disabled={busy}
                        onClick={async () => {
                          setBusy(true);
                          const res = await workspace.review(card.id, grade);
                          setBusy(false);
                          setShown(false);
                          if (isApiFailure(res)) setError(hubError(res));
                          else setStudy(res);
                        }}
                      >
                        {label}
                      </Button>
                    ))}
                  </div>
                </>
              ) : (
                <div>
                  <Button onClick={() => setShown(true)}>Ver resposta</Button>
                </div>
              )}
            </article>
          ) : study.cards.length ? (
            <Alert tone="success" title="Revisão de hoje concluída" />
          ) : null}
          <form
            className="vj-card vj-stack vj-form-narrow"
            onSubmit={async (event) => {
              event.preventDefault();
              const target = event.currentTarget;
              const form = new FormData(target);
              const text = (key: string) => String(form.get(key) ?? "").trim();
              setBusy(true);
              const res = await workspace.addCards(orgId!, [
                { deck: text("deck"), front: text("front"), back: text("back") },
              ]);
              setBusy(false);
              if (isApiFailure(res)) return setError(hubError(res));
              setError(null);
              setStudy(res);
              const kept = text("deck");
              target.reset();
              (target.elements.namedItem("deck") as HTMLInputElement).value = kept;
              (target.elements.namedItem("front") as HTMLTextAreaElement).focus();
            }}
          >
            <h2 className="vj-card-title">Novo cartão</h2>
            <label className="vj-stack" htmlFor="ca-mat">
              Matéria
              <Input id="ca-mat" name="deck" required maxLength={80} list="materias" />
            </label>
            <datalist id="materias">
              {study.decks.map((item) => (
                <option key={item.name} value={item.name} />
              ))}
            </datalist>
            <label className="vj-stack" htmlFor="ca-frente">
              Pergunta
              <Textarea id="ca-frente" name="front" required minLength={2} rows={2} />
            </label>
            <label className="vj-stack" htmlFor="ca-verso">
              Resposta
              <Textarea id="ca-verso" name="back" required rows={3} />
            </label>
            <div>
              <Button type="submit" loading={busy}>
                Guardar cartão
              </Button>
            </div>
          </form>
          {cards.length ? (
            <details>
              <summary>Meus cartões ({cards.length})</summary>
              <ul className="vj-rows">
                {cards.map((item) => (
                  <li key={item.id}>
                    <div>
                      <strong>{item.front}</strong>
                      <p className="vj-meta">
                        {item.deck}. Volta em {item.dueOn.split("-").reverse().join("/")}
                      </p>
                    </div>
                    <Button
                      variant="ghost"
                      onClick={async () => {
                        if (!window.confirm("Apagar este cartão?")) return;
                        const res = await workspace.deleteCard(item.id);
                        if (isApiFailure(res)) setError(hubError(res));
                        else setStudy(res);
                      }}
                    >
                      Apagar
                    </Button>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </>
      )}
    </div>
  );
}
