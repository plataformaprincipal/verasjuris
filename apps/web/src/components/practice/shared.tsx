"use client";

import { Alert, Button, Select } from "@verasjuris/ui";
import { useEffect, useState } from "react";
import { cases, type StorySummary } from "../../lib/cases";
import { hubError, isApiFailure, money } from "../../lib/integration-hub";
import { practice } from "../../lib/practice";
import { store, type MyStore } from "../../lib/store";
import { Checkout } from "../store/checkout";

/** Compra no lugar onde a pessoa está, sem mandar para outra tela. */
export function BuyHere({
  orgId,
  skus,
  onPaid,
}: {
  orgId: string;
  skus: string[];
  onPaid: () => void;
}) {
  const [shop, setShop] = useState<MyStore | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [buying, setBuying] = useState<string | null>(null);
  useEffect(() => {
    void store
      .mine(orgId)
      .then((res) => (isApiFailure(res) ? setError(hubError(res)) : setShop(res)));
  }, [orgId]);
  if (error) return <Alert tone="error" title={error} />;
  if (!shop) return null;
  const products = skus.flatMap((sku) => shop.products.find((item) => item.sku === sku) ?? []);
  const chosen = products.find((item) => item.sku === buying);
  if (chosen) {
    return (
      <Checkout
        orgId={orgId}
        data={shop}
        product={chosen}
        billing="monthly"
        onClose={() => setBuying(null)}
        onPaid={() => {
          setBuying(null);
          onPaid();
        }}
      />
    );
  }
  return (
    <div className="vj-plan-grid">
      {products.map((item) => (
        <article key={item.sku} className="vj-plan">
          <h3>{item.name}</h3>
          <p className="vj-plan-price">
            <strong>{money(item.oneTimeCents ?? item.monthlyCents ?? 0)}</strong>
            {item.oneTimeCents === null ? " por mês" : ""}
          </p>
          <p>{item.description}</p>
          <div>
            <Button disabled={!item.canBuy} onClick={() => setBuying(item.sku)}>
              {item.canBuy ? (item.oneTimeCents === null ? "Assinar" : "Comprar") : "Em breve"}
            </Button>
          </div>
        </article>
      ))}
    </div>
  );
}

/** Aproveita um relato de "Conte seu caso", para não contar tudo de novo. */
export function StorySelect({
  orgId,
  value,
  onChange,
}: {
  orgId: string;
  value: string;
  onChange: (id: string) => void;
}) {
  const [items, setItems] = useState<StorySummary[]>([]);
  useEffect(() => {
    void cases.list(orgId).then((res) => !isApiFailure(res) && setItems(res.items));
  }, [orgId]);
  if (!items.length) return null;
  return (
    <div className="vj-filters">
      <label htmlFor="story">
        Usar um caso já contado
        <Select id="story" value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">Não, vou contar aqui</option>
          {items.map((item) => (
            <option key={item.id} value={item.id}>
              {item.title}
            </option>
          ))}
        </Select>
      </label>
    </div>
  );
}

export function FileLinks({
  orgId,
  kind,
  id,
}: {
  orgId: string;
  kind: "judges" | "listen";
  id: string;
}) {
  return (
    <div className="vj-inline-actions">
      <a className="vj-button vj-button-primary" href={practice.fileUrl(orgId, kind, id, "pdf")}>
        Baixar em PDF
      </a>
      <a className="vj-button vj-button-secondary" href={practice.fileUrl(orgId, kind, id, "docx")}>
        Baixar em Word
      </a>
    </div>
  );
}
