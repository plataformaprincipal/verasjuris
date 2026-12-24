/** Assinatura oficial, tirada do Manual da Marca. */
export function BrandMark({ variant = "positive" }: { variant?: "positive" | "negative" }) {
  const negative = variant === "negative";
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
