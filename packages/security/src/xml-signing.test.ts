import { createHash, createVerify, X509Certificate } from "node:crypto";
import { describe, expect, it } from "vitest";
import { makeTestCertificate } from "./testing.js";
import { signXmlEnveloped } from "./xml-signing.js";

const certificate = {
  pfxBase64: makeTestCertificate("ICP-Brasil", new Date("2040-01-01")),
  password: "senha",
};
const xml = '<eSocial xmlns="http://exemplo/v1"><a><b>José 1</b></a></eSocial>';

describe("assinatura XML", () => {
  it("confere resumo e assinatura com a chave do próprio certificado", () => {
    const signed = signXmlEnveloped(xml, certificate);
    const tag = (name: string) => new RegExp(`<${name}>([^<]+)</${name}>`).exec(signed)![1]!;
    expect(signed.replace(/<Signature [\s\S]*<\/Signature>/, "")).toBe(xml);
    expect(tag("DigestValue")).toBe(createHash("sha256").update(xml).digest("base64"));
    const info = /<SignedInfo>([\s\S]*)<\/SignedInfo>/.exec(signed)![1]!;
    const { publicKey } = new X509Certificate(Buffer.from(tag("X509Certificate"), "base64"));
    const verifier = createVerify("RSA-SHA256").update(
      `<SignedInfo xmlns="http://www.w3.org/2000/09/xmldsig#">${info}</SignedInfo>`,
    );
    expect(verifier.verify(publicKey, tag("SignatureValue"), "base64")).toBe(true);
  });

  it("recusa XML fora da forma canônica e certificado vencido", () => {
    expect(() => signXmlEnveloped("<a><b/></a>", certificate)).toThrow(/não pode ser assinada/);
    expect(() => signXmlEnveloped(xml, certificate, { now: new Date("2041-01-01") })).toThrow(
      /prazo de validade/,
    );
  });
});
