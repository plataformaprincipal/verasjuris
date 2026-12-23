import forge from "node-forge";

/** Certificado autoassinado para testes. Senha: "senha". */
export function makeTestCertificate(organization: string, notAfter: Date): string {
  const keys = forge.pki.rsa.generateKeyPair(1024);
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = "0a";
  cert.validity.notBefore = new Date("2020-01-01");
  cert.validity.notAfter = notAfter;
  cert.setSubject([{ name: "commonName", value: "ADVOGADA TESTE:12345678909" }]);
  cert.setIssuer([
    { name: "organizationName", value: organization },
    { name: "commonName", value: "AC Teste" },
  ]);
  cert.sign(keys.privateKey, forge.md.sha256.create());
  const p12 = forge.pkcs12.toPkcs12Asn1(keys.privateKey, [cert], "senha", { algorithm: "3des" });
  return Buffer.from(forge.asn1.toDer(p12).getBytes(), "binary").toString("base64");
}
