import { createHash } from "node:crypto";
import { AppError } from "@verasjuris/types";
import forge from "node-forge";
import { openCertificate } from "./pdf-signing.js";

const DSIG = "http://www.w3.org/2000/09/xmldsig#";
const C14N = "http://www.w3.org/TR/2001/REC-xml-c14n-20010315";

/**
 * XMLDSig enveloped (RSA-SHA256, C14N inclusiva), como pedem o eSocial e os fiscos.
 * O XML precisa já estar em forma canônica: sem declaração, comentário, espaço entre tags
 * ou tag autofechada. É o caso das mensagens montadas pela Central.
 */
export function signXmlEnveloped(
  xml: string,
  certificate: { pfxBase64: string; password: string },
  options: { now?: Date } = {},
): string {
  const close = /<\/([A-Za-z][\w.-]*)>$/.exec(xml);
  if (!close || !xml.startsWith(`<${close[1]}`) || /<\?|<!--|\/>|>\s+</.test(xml)) {
    throw new AppError("VALIDATION_ERROR", "A mensagem não pode ser assinada neste formato.");
  }
  openCertificate(certificate.pfxBase64, certificate.password, options);
  const p12 = forge.pkcs12.pkcs12FromAsn1(
    forge.asn1.fromDer(
      forge.util.createBuffer(Buffer.from(certificate.pfxBase64, "base64").toString("binary")),
    ),
    false,
    certificate.password,
  );
  const bags = (type: string) => p12.getBags({ bagType: type })[type] ?? [];
  const key = [...bags(forge.pki.oids.pkcs8ShroudedKeyBag!), ...bags(forge.pki.oids.keyBag!)].find(
    (bag) => bag.key,
  )!.key as forge.pki.rsa.PrivateKey;
  const own = bags(forge.pki.oids.certBag!)
    .flatMap((bag) => bag.cert ?? [])
    .find((cert) => (cert.publicKey as forge.pki.rsa.PublicKey).n.equals(key.n))!;

  const digest = createHash("sha256").update(xml, "utf8").digest("base64");
  const content =
    `<CanonicalizationMethod Algorithm="${C14N}"></CanonicalizationMethod>` +
    `<SignatureMethod Algorithm="http://www.w3.org/2001/04/xmldsig-more#rsa-sha256"></SignatureMethod>` +
    `<Reference URI=""><Transforms>` +
    `<Transform Algorithm="${DSIG}enveloped-signature"></Transform>` +
    `<Transform Algorithm="${C14N}"></Transform></Transforms>` +
    `<DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"></DigestMethod>` +
    `<DigestValue>${digest}</DigestValue></Reference>`;
  // Na forma canônica, SignedInfo carrega o namespace que herda de Signature.
  const hash = forge.md.sha256.create();
  hash.update(`<SignedInfo xmlns="${DSIG}">${content}</SignedInfo>`, "utf8");
  const signature = forge.util.encode64(key.sign(hash));
  const x509 = forge.util.encode64(forge.asn1.toDer(forge.pki.certificateToAsn1(own)).getBytes());
  const block =
    `<Signature xmlns="${DSIG}"><SignedInfo>${content}</SignedInfo>` +
    `<SignatureValue>${signature}</SignatureValue>` +
    `<KeyInfo><X509Data><X509Certificate>${x509}</X509Certificate></X509Data></KeyInfo></Signature>`;
  return `${xml.slice(0, -close[0].length)}${block}${close[0]}`;
}
