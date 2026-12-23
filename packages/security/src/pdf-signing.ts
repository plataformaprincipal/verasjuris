import { pdflibAddPlaceholder } from "@signpdf/placeholder-pdf-lib";
import { P12Signer } from "@signpdf/signer-p12";
import { SignPdf } from "@signpdf/signpdf";
import { AppError } from "@verasjuris/types";
import forge from "node-forge";
import { PDFDocument } from "pdf-lib";

/**
 * Assinatura de PDF com certificado A1 (PKCS#7 destacado, SHA-256).
 * O certificado existe só na memória durante a chamada: não é gravado nem registrado.
 */

export type CertificateSummary = {
  /** Titular como consta no certificado (ICP-Brasil: "NOME:CPF"). */
  subject: string;
  issuer: string;
  serialNumber: string;
  validFrom: string;
  validTo: string;
};

export type SigningCertificate = { pfx: Buffer; password: string; summary: CertificateSummary };

const invalid = (message: string) => new AppError("VALIDATION_ERROR", message);

export function openCertificate(
  pfxBase64: string,
  password: string,
  options: { now?: Date; requireIcpBrasil?: boolean } = {},
): SigningCertificate {
  const pfx = Buffer.from(pfxBase64, "base64");
  let certificates: forge.pki.Certificate[];
  let privateKey: forge.pki.rsa.PrivateKey | undefined;
  try {
    const p12 = forge.pkcs12.pkcs12FromAsn1(
      forge.asn1.fromDer(forge.util.createBuffer(pfx.toString("binary"))),
      false,
      password,
    );
    const bags = (type: string) => p12.getBags({ bagType: type })[type] ?? [];
    certificates = bags(forge.pki.oids.certBag!).flatMap((bag) => bag.cert ?? []);
    const keys = [...bags(forge.pki.oids.pkcs8ShroudedKeyBag!), ...bags(forge.pki.oids.keyBag!)];
    privateKey = keys.find((bag) => bag.key)?.key as forge.pki.rsa.PrivateKey | undefined;
  } catch {
    throw invalid("Não foi possível abrir o certificado. Confira o arquivo .pfx e a senha.");
  }
  const own = certificates.find((cert) => {
    const publicKey = cert.publicKey as forge.pki.rsa.PublicKey;
    return privateKey !== undefined && publicKey.n?.equals(privateKey.n);
  });
  if (!own) throw invalid("O arquivo não contém o certificado com a chave privada.");

  const now = options.now ?? new Date();
  if (now < own.validity.notBefore || now > own.validity.notAfter) {
    throw invalid("O certificado está fora do prazo de validade.");
  }
  if (options.requireIcpBrasil ?? true) {
    const organization = String(own.issuer.getField("O")?.value ?? "");
    if (organization !== "ICP-Brasil") throw invalid("Use um certificado ICP-Brasil.");
  }
  const name = (entity: forge.pki.Certificate["subject"]) =>
    forge.util.decodeUtf8(String(entity.getField("CN")?.value ?? ""));
  return {
    pfx,
    password,
    summary: {
      subject: safeName(() => name(own.subject), own.subject),
      issuer: safeName(() => name(own.issuer), own.issuer),
      serialNumber: own.serialNumber,
      validFrom: own.validity.notBefore.toISOString(),
      validTo: own.validity.notAfter.toISOString(),
    },
  };
}

function safeName(read: () => string, entity: forge.pki.Certificate["subject"]): string {
  try {
    return read();
  } catch {
    return String(entity.getField("CN")?.value ?? "");
  }
}

export const isPdf = (bytes: Uint8Array) =>
  Buffer.from(bytes.subarray(0, 1024)).toString("latin1").includes("%PDF-");

/** Presença de assinatura; a validade jurídica é conferida pelo tribunal ou pelo Validar (ITI). */
export function isPdfSigned(bytes: Uint8Array): boolean {
  const text = Buffer.from(bytes).toString("latin1");
  return /\/ByteRange\s*\[\s*0\s+\d+\s+\d+\s+\d+\s*\]/.test(text) && text.includes("/Contents");
}

export async function signPdf(
  bytes: Uint8Array,
  certificate: SigningCertificate,
  options: { reason: string; now?: Date },
): Promise<Buffer> {
  if (!isPdf(bytes)) throw invalid("Só arquivos PDF podem ser assinados.");
  if (isPdfSigned(bytes)) return Buffer.from(bytes); // Regravar destruiria a assinatura existente.
  const signingTime = options.now ?? new Date();
  let prepared: Uint8Array;
  try {
    const document = await PDFDocument.load(bytes, { updateMetadata: false });
    pdflibAddPlaceholder({
      pdfDoc: document,
      reason: options.reason,
      contactInfo: "",
      name: certificate.summary.subject,
      location: "Brasil",
      signingTime,
      signatureLength: 16_384,
      widgetRect: [0, 0, 0, 0],
    });
    prepared = await document.save({ useObjectStreams: false });
  } catch {
    throw invalid("Este PDF não pôde ser preparado para assinatura. Exporte-o de novo como PDF.");
  }
  const signer = new P12Signer(certificate.pfx, { passphrase: certificate.password });
  return new SignPdf().sign(Buffer.from(prepared), signer, signingTime);
}
