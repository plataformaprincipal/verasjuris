"use client";

import {
  Alert,
  Breadcrumb,
  Button,
  EmptyState,
  Input,
  LoadingState,
  PageHeader,
  Select,
} from "@verasjuris/ui";
import { useCallback, useEffect, useRef, useState } from "react";
import { hubError, isApiFailure, money } from "../../../lib/integration-hub";
import { market, type CartView } from "../../../lib/market";
import { useOrgContext } from "../../../lib/use-org-context";

export default function CartPage() {
  const { orgId } = useOrgContext();
  const [data, setData] = useState<CartView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // A mesma chave vale até concluir: repetir o clique não cobra duas vezes.
  const key = useRef("");
  const load = useCallback(async () => {
    if (!orgId) return;
    const res = await market.cart(orgId);
    if (isApiFailure(res)) setError(hubError(res));
    else setData(res);
  }, [orgId]);
  useEffect(() => void load(), [load]);
  if (!data || !orgId) {
    return error ? (
      <Alert tone="error" title={error} />
    ) : (
      <LoadingState label="Carregando carrinho" />
    );
  }
  return (
    <div className="vj-hub">
      <Breadcrumb
        items={[{ label: "Marketplace", href: "/app/marketplace" }, { label: "Carrinho" }]}
      />
      <PageHeader title="Carrinho" />
      {error ? <Alert tone="error" title={error} /> : null}
      {data.items.length === 0 ? (
        <EmptyState title="Seu carrinho está vazio">
          <a href="/app/marketplace">Ver ofertas</a>
        </EmptyState>
      ) : (
        <>
          <ul className="vj-rows">
            {data.items.map((item) => (
              <li key={item.id}>
                <strong>{item.service?.title ?? "Oferta retirada"}</strong>
                <span>{item.quantity > 1 ? ` ${item.quantity} unidades` : ""}</span>{" "}
                <span>{item.lineTotalCents === null ? "" : money(item.lineTotalCents)}</span>{" "}
                <Button
                  variant="ghost"
                  onClick={async () => {
                    await market.dropFromCart(orgId, item.id);
                    void load();
                  }}
                >
                  Tirar
                </Button>
              </li>
            ))}
          </ul>
          <form
            className="vj-card vj-stack vj-form-narrow"
            onSubmit={async (event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              const text = (name: string) => String(form.get(name) ?? "").trim();
              key.current ||= `cart_${crypto.randomUUID()}`;
              setBusy(true);
              setError(null);
              const res = await market.checkout(orgId, {
                paymentMethod: text("method"),
                acceptTerms: form.get("accept") === "on",
                idempotencyKey: key.current,
                ...(text("coupon") ? { couponCode: text("coupon") } : {}),
                ...(text("document") ? { payerDocument: text("document") } : {}),
              });
              setBusy(false);
              if (isApiFailure(res)) return setError(hubError(res));
              const made = res.items.filter((item) => item.engagementId);
              const failed = res.items.find((item) => item.status === "failed");
              if (!made.length) return setError(failed?.errorMessage ?? "Não foi possível pagar.");
              window.location.href =
                made.length === 1
                  ? `/app/marketplace/pedidos/${made[0]!.engagementId}`
                  : "/app/marketplace?aba=pedidos";
            }}
          >
            <p className="vj-offer-big">Total: {money(data.cart.totalCents ?? 0)}</p>
            <label className="vj-stack" htmlFor="k-forma">
              Forma de pagamento
              <Select id="k-forma" name="method">
                <option value="pix">Pix</option>
                <option value="credit_card">Cartão</option>
              </Select>
            </label>
            <label className="vj-stack" htmlFor="k-doc">
              CPF ou CNPJ (vazio usa o da sua conta)
              <Input id="k-doc" name="document" maxLength={20} autoComplete="off" />
            </label>
            <label className="vj-stack" htmlFor="k-cupom">
              Cupom (opcional)
              <Input id="k-cupom" name="coupon" maxLength={20} autoComplete="off" />
            </label>
            <label className="vj-check">
              <input type="checkbox" name="accept" required />
              <span>
                Aceito as <a href="/politicas/marketplace">condições de compra e devolução</a>
              </span>
            </label>
            <div>
              <Button type="submit" loading={busy}>
                Pagar
              </Button>
            </div>
          </form>
        </>
      )}
    </div>
  );
}
