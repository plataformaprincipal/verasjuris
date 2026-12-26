"use client";

import {
  Alert,
  Button,
  ErrorState,
  Input,
  LoadingState,
  PageHeader,
  Select,
} from "@verasjuris/ui";
import { STUDY_FORMATS, type StudyFormat } from "@verasjuris/validation";
import { useEffect, useState } from "react";
import { cents } from "../../../../components/market/quote-form";
import { hubError, isApiFailure, money } from "../../../../lib/integration-hub";
import { study, type AdminStudyItem } from "../../../../lib/study";

const FORMATS = Object.entries(STUDY_FORMATS) as Array<
  [StudyFormat, (typeof STUDY_FORMATS)[StudyFormat]]
>;

export default function AdminStudyPage() {
  const [items, setItems] = useState<AdminStudyItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void study
      .admin()
      .then((res) => (isApiFailure(res) ? setError(hubError(res)) : setItems(res.items)));
  }, []);
  if (!items) {
    return error ? (
      <ErrorState title="Não foi possível carregar">{error}</ErrorState>
    ) : (
      <LoadingState label="Carregando cursos" />
    );
  }
  return (
    <div className="vj-hub">
      <PageHeader
        title="Estudos à venda"
        description="Crie o curso em Educação, publique e libere a venda aqui."
      />
      {error ? <Alert tone="error" title={error} /> : null}
      <section className="vj-card vj-stack">
        <h2 className="vj-card-title">Preços de partida</h2>
        <ul className="vj-rows">
          {FORMATS.map(([key, item]) => (
            <li key={key}>
              <span>{item.name}</span>
              <strong>{money(item.priceCents)}</strong>
            </li>
          ))}
        </ul>
        <p>
          <a href="/app/educacao/cursos/novo">Criar curso</a>
        </p>
      </section>
      {items.length ? null : <p className="vj-meta">Nenhum curso criado ainda.</p>}
      {items.map((item) => (
        <SaleForm
          key={item.id}
          item={item}
          onSaved={(next) => {
            setError(null);
            setItems(next);
          }}
          onError={setError}
        />
      ))}
    </div>
  );
}

function SaleForm({
  item,
  onSaved,
  onError,
}: {
  item: AdminStudyItem;
  onSaved: (items: AdminStudyItem[]) => void;
  onError: (message: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [format, setFormat] = useState<StudyFormat>(item.format ?? "trilha");
  const [price, setPrice] = useState(item.priceCents || STUDY_FORMATS[item.format ?? "trilha"].priceCents);
  const id = `s-${item.id}`;
  return (
    <form
      className="vj-card vj-stack"
      onSubmit={async (event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        setBusy(true);
        const res = await study.saveSale(item.id, {
          format,
          priceCents: cents(form.get("price")) ?? price,
          reviewer: form.get("reviewer"),
          reviewed: form.get("reviewed") === "on",
          onSale: !item.onSale,
        });
        setBusy(false);
        if (isApiFailure(res)) onError(hubError(res));
        else onSaved(res.items);
      }}
    >
      <h2 className="vj-card-title">{item.title}</h2>
      <p className="vj-meta">
        {[item.organization, item.status === "published" ? "Publicado" : "Ainda não publicado"]
          .filter(Boolean)
          .join(" · ")}
      </p>
      <span className={`vj-state vj-state-${item.onSale ? "success" : "neutral"}`}>
        {item.onSale ? "À venda" : "Fora de venda"}
      </span>
      <div className="vj-filters">
        <label htmlFor={`${id}-f`}>
          Formato
          <Select
            id={`${id}-f`}
            value={format}
            disabled={item.onSale}
            onChange={(event) => {
              const next = event.target.value as StudyFormat;
              setFormat(next);
              setPrice(STUDY_FORMATS[next].priceCents);
            }}
          >
            {FORMATS.map(([key, option]) => (
              <option key={key} value={key}>
                {option.name}
              </option>
            ))}
          </Select>
        </label>
        <label htmlFor={`${id}-p`}>
          Preço, R$
          <Input
            key={price}
            id={`${id}-p`}
            name="price"
            inputMode="decimal"
            disabled={item.onSale}
            defaultValue={(price / 100).toFixed(2).replace(".", ",")}
          />
        </label>
        <label htmlFor={`${id}-r`}>
          Quem revisou
          <Input
            id={`${id}-r`}
            name="reviewer"
            maxLength={160}
            required={!item.onSale}
            readOnly={item.onSale}
            defaultValue={item.reviewer ?? ""}
          />
        </label>
      </div>
      {item.onSale ? null : (
        <label className="vj-check">
          <input type="checkbox" name="reviewed" required />
          <span>O conteúdo foi revisado e temos o direito de usar tudo o que está nele.</span>
        </label>
      )}
      <div>
        <Button type="submit" variant={item.onSale ? "secondary" : "primary"} loading={busy}>
          {item.onSale ? "Tirar de venda" : "Colocar à venda"}
        </Button>
      </div>
    </form>
  );
}
