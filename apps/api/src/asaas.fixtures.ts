// biome-ignore lint/suspicious/noExplicitAny: respostas de teste, sem forma fixa.
export type Json = Record<string, any>;
type Charge = Json & { id: string; subscription?: string };

/** Asaas de mentira: guarda o que foi pedido, para conferir que nada é cobrado em dobro. */
export function fakeAsaas() {
  const state = {
    payments: new Map<string, Charge>(),
    subscriptions: new Map<string, Json>(),
    webhooks: [] as Json[],
    refunds: [] as Json[],
    account: "APPROVED",
    failNext: false,
  };
  let seq = 0;
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  const fetchImpl = (async (url: string | URL, init?: RequestInit) => {
    const { pathname } = new URL(String(url));
    const path = pathname.replace("/v3", "");
    const method = init?.method ?? "GET";
    const body = init?.body ? (JSON.parse(String(init.body)) as Json) : {};
    if (path === "/myAccount/status") {
      return json({ general: state.account, bankAccountInfo: "APPROVED" });
    }
    if (path === "/pix/addressKeys") return json({ totalCount: 1, data: [{}] });
    if (path === "/webhooks") {
      if (method === "POST") state.webhooks.push({ id: "wh_1", ...body });
      return json({ data: state.webhooks });
    }
    if (path === "/customers") return json(method === "GET" ? { data: [] } : { id: "cus_1" });
    if (state.failNext && method === "POST") {
      state.failNext = false;
      return json({ errors: [{ description: "Cliente bloqueado" }] }, 400);
    }
    if (path === "/payments" && method === "POST") {
      const charge = {
        status: "PENDING",
        invoiceUrl: "https://asaas/i",
        ...body,
        id: `pay_${++seq}`,
      };
      state.payments.set(charge.id, charge);
      return json(charge);
    }
    if (path === "/subscriptions" && method === "POST") {
      const id = `sub_${++seq}`;
      state.subscriptions.set(id, { ...body, id });
      state.payments.set(`pay_${++seq}`, {
        id: `pay_${seq}`,
        subscription: id,
        status: "PENDING",
        value: body.value,
        dueDate: body.nextDueDate,
        invoiceUrl: "https://asaas/i",
        externalReference: body.externalReference,
      });
      return json({ id });
    }
    const sub = path.match(/^\/subscriptions\/([^/]+)(\/payments)?$/);
    if (sub) {
      if (sub[2]) {
        return json({
          data: [...state.payments.values()].filter((p) => p.subscription === sub[1]),
        });
      }
      const current = state.subscriptions.get(sub[1]!)!;
      if (method === "DELETE") current.deleted = true;
      if (method === "PUT") Object.assign(current, body);
      return json(current);
    }
    if (path.endsWith("/pixQrCode")) return json({ payload: "00020126PIX", encodedImage: "aW1n" });
    if (path.endsWith("/refund")) {
      state.refunds.push({ path, ...body });
      return json({ id: path.split("/")[2], status: "REFUNDED" });
    }
    const pay = path.match(/^\/payments\/([^/]+)$/);
    if (pay) return json(state.payments.get(pay[1]!));
    return json({ errors: [{ description: `sem rota ${method} ${path}` }] }, 404);
  }) as typeof fetch;
  return { state, fetchImpl };
}
