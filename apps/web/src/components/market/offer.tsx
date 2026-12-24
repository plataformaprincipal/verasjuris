"use client";

import { Alert, Badge, Button, ErrorState, IconButton, LoadingState } from "@verasjuris/ui";
import { Heart, MessageCircle, Star } from "lucide-react";
import { useEffect, useState } from "react";
import { inbox } from "../../lib/inbox";
import { hubError, isApiFailure, money } from "../../lib/integration-hub";
import { DELIVERY, market, type Offer } from "../../lib/market";
import { mediaUrl } from "../../lib/media";
import { useOrgContext } from "../../lib/use-org-context";
import { RequireAuthCta } from "../require-auth-cta";
import { QuoteForm } from "./quote-form";

const Stars = ({ value }: { value: number }) => (
  <span role="img" aria-label={`${value} de 5`}>
    {[1, 2, 3, 4, 5].map((n) => (
      <Star key={n} size={16} aria-hidden="true" fill={n <= value ? "currentColor" : "none"} />
    ))}
  </span>
);

export function OfferView({ id }: { id: string }) {
  const { orgId, ready } = useOrgContext();
  const [offer, setOffer] = useState<Offer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void market
      .offer(id)
      .then((res) => (isApiFailure(res) ? setError(hubError(res)) : setOffer(res)));
  }, [id]);
  if (!offer) {
    return error ? (
      <ErrorState title="Oferta não disponível">{error}</ErrorState>
    ) : (
      <LoadingState label="Carregando oferta" />
    );
  }
  const signedIn = ready && Boolean(orgId);
  const back = `/marketplace-juridico/${id}`;
  return (
    <div className="vj-offer-page">
      <div className="vj-stack">
        {offer.imageMediaId ? (
          // biome-ignore lint/performance/noImgElement: foto enviada pelo profissional.
          <img src={mediaUrl(offer.imageMediaId)} alt="" className="vj-offer-photo" />
        ) : null}
        <p className="vj-meta">{offer.category.name}</p>
        <h1 className="vj-title">{offer.title}</h1>
        <p className="vj-prewrap">{offer.description ?? "Sem descrição."}</p>
        <dl className="vj-facts">
          <div>
            <dt>Atendimento</dt>
            <dd>{offer.kind === "product" ? "Arquivo digital" : DELIVERY[offer.deliveryMode]}</dd>
          </div>
          {offer.city || offer.state ? (
            <div>
              <dt>Local</dt>
              <dd>{[offer.city, offer.state].filter(Boolean).join(", ")}</dd>
            </div>
          ) : null}
          {offer.estimatedDuration ? (
            <div>
              <dt>Prazo</dt>
              <dd>{offer.estimatedDuration}</dd>
            </div>
          ) : null}
        </dl>
        <section className="vj-stack" aria-labelledby="avaliacoes">
          <h2 id="avaliacoes" className="vj-section-title">
            Avaliações
          </h2>
          {offer.reviews.length ? (
            offer.reviews.map((review) => (
              <article key={review.id} className="vj-review">
                <p>
                  <Stars value={review.rating} /> <strong>{review.author}</strong>{" "}
                  <span className="vj-meta">
                    {new Date(review.createdAt).toLocaleDateString("pt-BR")}
                  </span>
                </p>
                {review.comment ? <p>{review.comment}</p> : null}
              </article>
            ))
          ) : (
            <p className="vj-meta">Ainda sem avaliações.</p>
          )}
        </section>
        <details>
          <summary>Condições de compra, cancelamento e devolução</summary>
          <p className="vj-prewrap">{offer.policy}</p>
        </details>
      </div>

      <aside className="vj-card vj-stack">
        <p className="vj-offer-big">
          {offer.priceCents ? money(offer.priceCents) : "Peça um orçamento"}
        </p>
        <div>
          <strong>{offer.professional.name ?? "Profissional"}</strong>
          <p className="vj-meta">
            {offer.professional.oab ?? ""}
            {offer.professional.headline ? ` ${offer.professional.headline}` : ""}
          </p>
          {offer.professional.verified ? <Badge tone="success">OAB conferida</Badge> : null}
        </div>
        {error ? <Alert tone="error" title={error} /> : null}
        {!signedIn ? (
          <RequireAuthCta
            actionLabel={offer.canBuyNow ? "Comprar" : "Pedir orçamento"}
            title="Entre para continuar"
            message="Com a conta, você acompanha o pedido, conversa com o profissional e recebe os arquivos."
            redirectTo={back}
          />
        ) : asking ? (
          <QuoteForm
            offer={offer}
            orgId={orgId!}
            onDone={() => {
              window.location.href = "/app/marketplace?aba=orcamentos";
            }}
            onCancel={() => setAsking(false)}
          />
        ) : (
          <>
            {offer.canBuyNow ? (
              <Button
                loading={busy}
                onClick={async () => {
                  setBusy(true);
                  const res = await market.addToCart(orgId!, offer.id);
                  setBusy(false);
                  if (isApiFailure(res)) setError(hubError(res));
                  else window.location.href = "/app/carrinho";
                }}
              >
                Comprar
              </Button>
            ) : null}
            <Button
              variant={offer.canBuyNow ? "secondary" : "primary"}
              onClick={() => setAsking(true)}
            >
              Pedir orçamento
            </Button>
            <div className="vj-inline-actions">
              <IconButton
                label={offer.favorite ? "Tirar dos favoritos" : "Pôr nos favoritos"}
                aria-pressed={offer.favorite}
                onClick={async () => {
                  const res = await market.favorite(offer.id, !offer.favorite);
                  if (!isApiFailure(res)) setOffer({ ...offer, favorite: res.favorite });
                }}
              >
                <Heart
                  size={20}
                  aria-hidden="true"
                  fill={offer.favorite ? "currentColor" : "none"}
                />
              </IconButton>
              <IconButton
                label="Mandar mensagem"
                onClick={async () => {
                  const res = await inbox.direct(offer.professional.userId);
                  if (isApiFailure(res)) setError(hubError(res));
                  else window.location.href = `/app/mensagens?conversa=${res.thread.id}`;
                }}
              >
                <MessageCircle size={20} aria-hidden="true" />
              </IconButton>
            </div>
          </>
        )}
        <p className="vj-meta">
          O serviço é prestado pelo profissional. O VerasJuris recebe o pagamento e só repassa
          depois da entrega.
        </p>
      </aside>
    </div>
  );
}
