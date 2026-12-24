"use client";

import {
  Alert,
  Badge,
  Button,
  ErrorState,
  Input,
  LoadingState,
  PageHeader,
  Select,
  Textarea,
} from "@verasjuris/ui";
import { ORDER_STAGE } from "@verasjuris/validation";
import { useEffect, useState, type FormEvent } from "react";
import { cents } from "../../../../components/market/quote-form";
import { hubError, isApiFailure, money } from "../../../../lib/integration-hub";
import { marketAdmin, type Coupon, type MarketAdmin } from "../../../../lib/market-admin";

const TABS = [
  ["orders", "Pedidos"],
  ["disputes", "Disputas"],
  ["services", "Anúncios"],
  ["categories", "Categorias"],
  ["coupons", "Cupons"],
] as const;
const day = (iso: string) => new Date(iso).toLocaleDateString("pt-BR");
type Run = (action: () => ReturnType<typeof marketAdmin.all>) => Promise<boolean>;

export default function AdminMarketplacePage() {
  const [data, setData] = useState<MarketAdmin | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<(typeof TABS)[number][0]>("orders");
  useEffect(() => {
    void marketAdmin
      .all()
      .then((res) => (isApiFailure(res) ? setError(hubError(res)) : setData(res)));
  }, []);
  if (!data) {
    return error ? (
      <ErrorState title="Não foi possível carregar">{error}</ErrorState>
    ) : (
      <LoadingState label="Carregando marketplace" />
    );
  }
  const run: Run = async (action) => {
    setError(null);
    const res = await action();
    if (isApiFailure(res)) {
      setError(hubError(res));
      return false;
    }
    setData(res);
    return true;
  };
  const open = data.disputes.filter((item) => !item.resolution).length;
  return (
    <div className="vj-stack">
      <PageHeader
        title="Marketplace"
        description="O texto dos pedidos e as conversas não aparecem aqui, por sigilo profissional."
      />
      <dl className="vj-figures">
        <div>
          <dt>Profissionais no ar</dt>
          <dd>{data.sellers.active}</dd>
        </div>
        <div>
          <dt>Esperando conferência</dt>
          <dd>{data.sellers.pending}</dd>
        </div>
        <div>
          <dt>Pedidos</dt>
          <dd>{data.orders.length}</dd>
        </div>
        <div>
          <dt>Disputas abertas</dt>
          <dd>{open}</dd>
        </div>
      </dl>
      <p>
        <a href="/admin/parceiros">Conferir profissionais</a> ·{" "}
        <a href="/admin/repasses">Repasses e comissões</a>
      </p>
      <nav className="vj-market-tabs" aria-label="Seções">
        {TABS.map(([key, label]) => (
          <button
            key={key}
            type="button"
            className="vj-chat-switch"
            aria-pressed={tab === key}
            onClick={() => setTab(key)}
          >
            {label}
          </button>
        ))}
      </nav>
      {error ? <Alert tone="error" title={error} /> : null}
      {tab === "orders" ? (
        <Orders data={data} run={run} />
      ) : tab === "disputes" ? (
        <Disputes data={data} run={run} />
      ) : tab === "services" ? (
        <Services data={data} run={run} />
      ) : tab === "categories" ? (
        <Categories data={data} run={run} />
      ) : (
        <Coupons />
      )}
    </div>
  );
}

function Orders({ data, run }: { data: MarketAdmin; run: Run }) {
  const [open, setOpen] = useState<string | null>(null);
  if (!data.orders.length) return <p className="vj-meta">Nenhum pedido ainda.</p>;
  return (
    <ul className="vj-rows">
      {data.orders.map((item) => {
        const stage = ORDER_STAGE[item.status as keyof typeof ORDER_STAGE];
        const paid = !["pending_contract", "pending_payment"].includes(item.status);
        return (
          <li key={item.id}>
            <div>
              <strong>{money(item.amountCents)}</strong>
              <p className="vj-meta">
                {item.client} e {item.partner}, {day(item.createdAt)}. Código {item.id.slice(0, 8)}
              </p>
              <span className={`vj-state vj-state-${stage?.tone ?? "neutral"}`}>
                {stage?.text ?? item.status}
              </span>
              {item.financialStatus === "refund_requested" ? (
                <Badge tone="warning">Devolução pedida</Badge>
              ) : null}
              {item.reason ? <p>{item.reason}</p> : null}
            </div>
            {paid && item.financialStatus !== "refunded" ? (
              <Button
                variant="secondary"
                onClick={() => setOpen(open === item.id ? null : item.id)}
              >
                Devolver
              </Button>
            ) : null}
            {open === item.id ? (
              <form
                className="vj-stack vj-form-narrow"
                onSubmit={async (event) => {
                  event.preventDefault();
                  const form = new FormData(event.currentTarget);
                  if (!window.confirm("Devolver o dinheiro ao cliente? Não dá para desfazer."))
                    return;
                  const amountCents = cents(form.get("value"));
                  const ok = await run(() =>
                    marketAdmin.refund(item.id, {
                      reason: form.get("reason"),
                      ...(amountCents ? { amountCents } : {}),
                    }),
                  );
                  if (ok) setOpen(null);
                }}
              >
                <label className="vj-stack" htmlFor="dv-valor">
                  Valor em R$ (vazio devolve tudo)
                  <Input id="dv-valor" name="value" inputMode="decimal" />
                </label>
                <label className="vj-stack" htmlFor="dv-motivo">
                  Motivo
                  <Input id="dv-motivo" name="reason" required minLength={5} maxLength={500} />
                </label>
                <div>
                  <Button type="submit" variant="danger">
                    Devolver
                  </Button>
                </div>
              </form>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

function Disputes({ data, run }: { data: MarketAdmin; run: Run }) {
  if (!data.disputes.length) return <p className="vj-meta">Nenhuma disputa.</p>;
  return (
    <>
      {data.disputes.map((item) => {
        const order = data.orders.find((one) => one.id === item.engagementId);
        return (
          <article key={item.id} className="vj-card vj-stack">
            <h2 className="vj-card-title">
              {order ? `${money(order.amountCents)}, ${order.client} e ${order.partner}` : "Pedido"}
            </h2>
            <p className="vj-meta">
              Aberta por {item.openedBy.toLowerCase()} em {day(item.createdAt)}
            </p>
            <p className="vj-prewrap">{item.description}</p>
            {item.resolution ? (
              <Alert tone="info" title="Decidida">
                {item.resolution}
              </Alert>
            ) : (
              <form
                className="vj-stack vj-form-narrow"
                onSubmit={(event) => {
                  event.preventDefault();
                  const form = new FormData(event.currentTarget);
                  if (!window.confirm("Registrar esta decisão? Os dois lados são avisados."))
                    return;
                  const refundCents = cents(form.get("refund"));
                  void run(() =>
                    marketAdmin.decide(item.id, {
                      outcome: form.get("outcome"),
                      resolution: form.get("resolution"),
                      ...(refundCents ? { refundCents } : {}),
                      confirm: true,
                    }),
                  );
                }}
              >
                <label className="vj-stack" htmlFor={`d-${item.id}`}>
                  Decisão
                  <Select id={`d-${item.id}`} name="outcome">
                    <option value="partner">Pagar o profissional</option>
                    <option value="client">Devolver tudo ao cliente</option>
                    <option value="split">Devolver uma parte</option>
                  </Select>
                </label>
                <label className="vj-stack" htmlFor={`v-${item.id}`}>
                  Valor a devolver em R$ (só para uma parte)
                  <Input id={`v-${item.id}`} name="refund" inputMode="decimal" />
                </label>
                <label className="vj-stack" htmlFor={`t-${item.id}`}>
                  Explicação para os dois lados
                  <Textarea
                    id={`t-${item.id}`}
                    name="resolution"
                    required
                    minLength={20}
                    rows={3}
                  />
                </label>
                <div>
                  <Button type="submit">Decidir</Button>
                </div>
              </form>
            )}
          </article>
        );
      })}
    </>
  );
}

function Services({ data, run }: { data: MarketAdmin; run: Run }) {
  if (!data.services.length) return <p className="vj-meta">Nenhum anúncio ainda.</p>;
  return (
    <ul className="vj-rows">
      {data.services.map((item) => (
        <li key={item.id}>
          <div>
            <a href={`/marketplace-juridico/${item.id}`}>{item.title}</a>
            <p className="vj-meta">
              {item.partner}, {item.category}
            </p>
            <Badge tone={item.hiddenReason ? "error" : item.active ? "success" : "neutral"}>
              {item.hiddenReason ? "Retirado" : item.active ? "No ar" : "Pausado"}
            </Badge>
            {item.hiddenReason ? <p>{item.hiddenReason}</p> : null}
          </div>
          <Button
            variant="secondary"
            onClick={() => {
              if (item.hiddenReason) return void run(() => marketAdmin.hide(item.id, null));
              const reason = window.prompt("Motivo, que o profissional vai ler:");
              if (reason?.trim()) void run(() => marketAdmin.hide(item.id, reason.trim()));
            }}
          >
            {item.hiddenReason ? "Voltar ao ar" : "Retirar do ar"}
          </Button>
        </li>
      ))}
    </ul>
  );
}

function Categories({ data, run }: { data: MarketAdmin; run: Run }) {
  const [open, setOpen] = useState<string | null>(null);
  const editing = data.categories.find((item) => item.id === open);
  return (
    <>
      <form
        key={open ?? "new"}
        className="vj-card vj-stack vj-form-narrow"
        onSubmit={async (event) => {
          event.preventDefault();
          const target = event.currentTarget;
          const form = new FormData(target);
          const ok = await run(() =>
            marketAdmin.category(open, {
              name: form.get("name"),
              description: form.get("description"),
              parentId: form.get("parent") || null,
              regulated: form.get("regulated") === "on",
              active: form.get("active") === "on",
            }),
          );
          if (ok) {
            target.reset();
            setOpen(null);
          }
        }}
      >
        <h2 className="vj-card-title">{editing ? "Editar categoria" : "Nova categoria"}</h2>
        <label className="vj-stack" htmlFor="c-nome">
          Nome
          <Input
            id="c-nome"
            name="name"
            required
            minLength={3}
            maxLength={80}
            defaultValue={editing?.name}
          />
        </label>
        <label className="vj-stack" htmlFor="c-texto">
          Descrição (opcional)
          <Input
            id="c-texto"
            name="description"
            maxLength={300}
            defaultValue={editing?.description ?? ""}
          />
        </label>
        <label className="vj-stack" htmlFor="c-pai">
          Dentro de
          <Select id="c-pai" name="parent" defaultValue={editing?.parentId ?? ""}>
            <option value="">Categoria principal</option>
            {data.categories
              .filter((item) => !item.parentId && item.id !== open)
              .map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
          </Select>
        </label>
        <label className="vj-check">
          <input type="checkbox" name="regulated" defaultChecked={editing?.regulated ?? true} />
          Serviço de advocacia (sem preço e sem cupom na vitrine, regra da OAB)
        </label>
        <label className="vj-check">
          <input type="checkbox" name="active" defaultChecked={editing?.active ?? true} />
          Aparece no site
        </label>
        <div className="vj-inline-actions">
          <Button type="submit">Salvar</Button>
          {editing ? (
            <Button variant="ghost" onClick={() => setOpen(null)}>
              Cancelar
            </Button>
          ) : null}
        </div>
      </form>
      <ul className="vj-rows">
        {data.categories.map((item) => (
          <li key={item.id}>
            <div>
              {item.parentId ? "↳ " : ""}
              <strong>{item.name}</strong>{" "}
              {item.active ? null : <Badge tone="neutral">Oculta</Badge>}
            </div>
            <Button
              variant="ghost"
              onClick={() => {
                setOpen(item.id);
                window.scrollTo({ top: 0 });
              }}
            >
              Editar
            </Button>
          </li>
        ))}
      </ul>
    </>
  );
}

function Coupons() {
  const [items, setItems] = useState<Coupon[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const show = (res: Awaited<ReturnType<typeof marketAdmin.coupons>>) => {
    if (isApiFailure(res)) {
      setError(hubError(res));
      return false;
    }
    setError(null);
    setItems(res.items);
    return true;
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: carrega uma vez.
  useEffect(() => void marketAdmin.coupons().then(show), []);
  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const target = event.currentTarget;
    const form = new FormData(target);
    const number = (key: string) => (form.get(key) ? Number(form.get(key)) : undefined);
    const amountCents = cents(form.get("amount"));
    const ok = show(
      await marketAdmin.addCoupon({
        code: form.get("code"),
        ...(number("percent") ? { percent: number("percent") } : {}),
        ...(amountCents ? { amountCents } : {}),
        minCents: cents(form.get("min")) ?? 0,
        ...(number("uses") ? { maxUses: number("uses") } : {}),
        ...(form.get("until") ? { validUntil: form.get("until") } : {}),
      }),
    );
    if (ok) target.reset();
  }
  return (
    <>
      {error ? <Alert tone="error" title={error} /> : null}
      <form className="vj-card vj-stack" onSubmit={(event) => void add(event)}>
        <h2 className="vj-card-title">Novo cupom</h2>
        <p className="vj-meta">
          Vale para produtos e serviços que não são de advocacia. O desconto sai do valor da venda.
        </p>
        <div className="vj-filters">
          <label htmlFor="u-codigo">
            Código
            <Input id="u-codigo" name="code" required minLength={4} maxLength={20} />
          </label>
          <label htmlFor="u-pct">
            Desconto em %
            <Input id="u-pct" name="percent" type="number" min={1} max={90} />
          </label>
          <label htmlFor="u-valor">
            ou em R$
            <Input id="u-valor" name="amount" inputMode="decimal" />
          </label>
          <label htmlFor="u-min">
            Compra mínima em R$
            <Input id="u-min" name="min" inputMode="decimal" />
          </label>
          <label htmlFor="u-usos">
            Limite de usos
            <Input id="u-usos" name="uses" type="number" min={1} />
          </label>
          <label htmlFor="u-ate">
            Vale até
            <Input id="u-ate" name="until" type="date" />
          </label>
        </div>
        <div>
          <Button type="submit">Criar cupom</Button>
        </div>
      </form>
      <ul className="vj-rows">
        {items?.map((item) => (
          <li key={item.id}>
            <div>
              <strong translate="no">{item.code}</strong>{" "}
              {item.percent ? `${item.percent}%` : money(item.amountCents ?? 0)}
              <p className="vj-meta">
                Usado {item.usedCount}
                {item.maxUses ? ` de ${item.maxUses}` : ""} vezes
                {item.validUntil ? `, até ${day(item.validUntil)}` : ""}
              </p>
            </div>
            <Button
              variant="secondary"
              onClick={() => void marketAdmin.toggleCoupon(item.id, !item.active).then(show)}
            >
              {item.active ? "Desligar" : "Ligar"}
            </Button>
          </li>
        ))}
      </ul>
    </>
  );
}
