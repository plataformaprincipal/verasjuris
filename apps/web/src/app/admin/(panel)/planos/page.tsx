"use client";

import {
  Alert,
  Button,
  ErrorState,
  FormField,
  Input,
  LoadingState,
  PageHeader,
  Textarea,
} from "@verasjuris/ui";
import { useEffect, useState } from "react";
import { hubError, isApiFailure, money } from "../../../../lib/integration-hub";
import { financeAdmin, type AdminProduct } from "../../../../lib/store";

const GROUPS = [
  ["plan", "Planos"],
  ["ai_credit_pack", "Créditos"],
  ["addon", "Adicionais"],
  ["ai_module", "Módulos de IA"],
  ["strategic", "Strategic Intelligence"],
  ["practice", "GestaoJuris, jurimetria e fixador"],
  ["case_kit", "Kits do Conte seu caso"],
  ["study", "Entendimentos e faculdades"],
  ["marketplace_fee", "Marketplace"],
  ["service", "Serviços"],
  ["api_package", "API"],
  ["white_label", "Marca própria"],
  ["enterprise", "Grandes empresas"],
] as const;
const LIMITS: Record<string, string> = {
  seats: "Usuários",
  "clients.active": "Clientes ativos",
  "matters.active": "Casos",
  "processes.active": "Processos",
  "processes.monitored": "Monitoramentos",
  "storage.gb": "Armazenamento (GB)",
  "ai.credits_monthly": "Créditos de IA por mês",
  "api.calls_monthly": "Consultas da API por mês",
  "api.rate_minute": "Consultas por minuto",
  "kit.simples": "Kits Simples",
  "kit.completo": "Kits Completos",
  "kit.empresarial": "Kits Empresariais",
  "listen.minutes": "Fixador: minutos por mês",
  "listen.once": "Fixador: encontros",
  "judge.report": "Relatórios de juiz",
  "insights.areas": "Áreas de entendimentos",
  "service.sessions": "Encontros incluídos",
  "marketplace.sponsored": "Anúncios em destaque",
  "ai.light_ops_monthly": "Créditos de IA por mês",
};

const SITUATION = (item: AdminProduct) =>
  !item.active
    ? { tone: "neutral", text: "Oculto" }
    : item.status !== "homologated"
      ? { tone: "neutral", text: "Em breve" }
      : item.proposal
        ? { tone: "success", text: "Sob proposta" }
        : (item.monthlyCents ?? item.oneTimeCents) === 0
          ? { tone: "success", text: "Grátis, ativo" }
          : { tone: "success", text: "À venda" };

export default function AdminProductsPage() {
  const [items, setItems] = useState<AdminProduct[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void financeAdmin.products().then((res) => {
      if (isApiFailure(res)) setError(hubError(res));
      else setItems(res.items);
    });
  }, []);
  if (!items) {
    return error ? (
      <ErrorState title="Não foi possível carregar">{error}</ErrorState>
    ) : (
      <LoadingState label="Carregando planos" />
    );
  }
  return (
    <div className="vj-hub">
      <PageHeader
        title="Planos e preços"
        description="Preço novo vale para compras novas. Quem já assina continua no preço contratado."
      />
      {GROUPS.map(([type, label]) => {
        const group = items
          .filter((item) => item.type === type)
          .sort(
            (a, b) =>
              (a.monthlyCents ?? a.oneTimeCents ?? 0) - (b.monthlyCents ?? b.oneTimeCents ?? 0),
          );
        return group.length === 0 ? null : (
          <section key={type} className="vj-card vj-stack" aria-labelledby={`g-${type}`}>
            <h2 id={`g-${type}`} className="vj-card-title">
              {label}
            </h2>
            {group.map((item) => (
              <details key={item.sku}>
                <summary>
                  {item.name}: {money(item.monthlyCents ?? item.oneTimeCents ?? 0)}
                  {item.monthlyCents !== null ? " por mês" : ""}{" "}
                  <span className={`vj-state vj-state-${SITUATION(item).tone}`}>
                    {SITUATION(item).text}
                  </span>
                </summary>
                <ProductForm item={item} onSaved={setItems} />
              </details>
            ))}
          </section>
        );
      })}
    </div>
  );
}

const text = (cents: number | null) =>
  cents === null ? "" : (cents / 100).toFixed(2).replace(".", ",");
const cents = (value: string) =>
  Math.round(Number(value.replace(/\./g, "").replace(",", ".")) * 100);

function ProductForm({
  item,
  onSaved,
}: {
  item: AdminProduct;
  onSaved: (items: AdminProduct[]) => void;
}) {
  const [form, setForm] = useState({
    monthly: text(item.monthlyCents),
    yearly: text(item.yearlyCents),
    oneTime: text(item.oneTimeCents),
    description: item.description,
    active: item.active,
    limits: item.limits,
  });
  const [state, setState] = useState<{ busy: boolean; ok?: boolean; error?: string }>({
    busy: false,
  });
  const id = (name: string) => `${item.sku}-${name}`;
  const price = (key: "monthly" | "yearly" | "oneTime", label: string) => (
    <FormField id={id(key)} label={label}>
      <Input
        id={id(key)}
        inputMode="decimal"
        required
        value={form[key]}
        onChange={(e) => setForm({ ...form, [key]: e.target.value })}
      />
    </FormField>
  );
  return (
    <form
      className="vj-stack vj-form-narrow"
      onSubmit={(event) => {
        event.preventDefault();
        setState({ busy: true });
        void financeAdmin
          .saveProduct(item.sku, {
            ...(item.monthlyCents !== null ? { monthlyCents: cents(form.monthly) } : {}),
            ...(item.yearlyCents !== null ? { yearlyCents: cents(form.yearly) } : {}),
            ...(item.oneTimeCents !== null ? { oneTimeCents: cents(form.oneTime) } : {}),
            description: form.description,
            active: form.active,
            limits: form.limits,
          })
          .then((res) => {
            if (isApiFailure(res)) setState({ busy: false, error: hubError(res) });
            else {
              setState({ busy: false, ok: true });
              onSaved(res.items);
            }
          });
      }}
    >
      {state.error ? <Alert tone="error" title={state.error} /> : null}
      {state.ok ? <Alert tone="success" title="Salvo" /> : null}
      {item.monthlyCents !== null ? price("monthly", "Preço mensal (R$)") : null}
      {item.yearlyCents !== null ? price("yearly", "Preço anual (R$)") : null}
      {item.oneTimeCents !== null ? price("oneTime", "Preço (R$)") : null}
      {item.pixNetCents !== null && item.pixNetCents > 0 ? (
        <p className="vj-hint">
          Depois das taxas estimadas: {money(item.pixNetCents)} no Pix,{" "}
          {money(item.cardNetCents ?? 0)} no cartão.
        </p>
      ) : null}
      <FormField id={id("description")} label="Descrição">
        <Textarea
          id={id("description")}
          rows={2}
          maxLength={500}
          value={form.description}
          onChange={(e) => setForm({ ...form, description: e.target.value })}
        />
      </FormField>
      {Object.entries(form.limits)
        .filter(([key]) => LIMITS[key])
        .map(([key, value]) => (
          <FormField key={key} id={id(key)} label={LIMITS[key]!}>
            <Input
              id={id(key)}
              type="number"
              min={0}
              value={value}
              onChange={(e) =>
                setForm({ ...form, limits: { ...form.limits, [key]: Number(e.target.value) } })
              }
            />
          </FormField>
        ))}
      <label className="vj-check">
        <input
          type="checkbox"
          checked={form.active}
          onChange={(e) => setForm({ ...form, active: e.target.checked })}
        />
        Mostrar na loja
      </label>
      <div className="vj-form-actions">
        <Button type="submit" loading={state.busy}>
          Salvar
        </Button>
      </div>
    </form>
  );
}
