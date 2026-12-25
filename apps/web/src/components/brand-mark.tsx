"use client";

import { useBrand } from "./brand";

/** Assinatura oficial, tirada do Manual da Marca, ou a da empresa com marca própria. */
export function BrandMark({ variant = "positive" }: { variant?: "positive" | "negative" }) {
  const { brand } = useBrand();
  const negative = variant === "negative";
  if (brand) {
    return (
      <span className="vj-own-brand">
        {brand.logoUrl ? (
          <span className="vj-logo-plate">
            {/* biome-ignore lint/performance/noImgElement: arquivo pequeno, servido pela API. */}
            <img src={brand.logoUrl} alt={brand.name} />
          </span>
        ) : (
          <strong>{brand.name}</strong>
        )}
      </span>
    );
  }
  return (
    <span className={`vj-logo${negative ? " vj-logo-negative" : ""}`}>
      {/* biome-ignore lint/performance/noImgElement: arquivo pequeno e fixo, sem redimensionar. */}
      <img
        className="vj-logo-light"
        src={negative ? "/brand/logo-negativa.png" : "/brand/logo-positiva.png"}
        alt="VerasJuris"
        width={160}
        height={negative ? 36 : 33}
      />
    </span>
  );
}
