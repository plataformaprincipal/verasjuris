import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PDFDocument } from "pdf-lib";
import { beforeAll, describe, expect, it } from "vitest";
import { makeTestCertificate as makePfx } from "./testing.js";
import { isPdfSigned, openCertificate, signPdf } from "./pdf-signing.js";

describe("assinatura de PDF", () => {
  let pdf: Uint8Array;
  let pfx: string;
  beforeAll(async () => {
    const document = await PDFDocument.create();
    document.addPage().drawText("Peticao");
    pdf = await document.save();
    pfx = makePfx("ICP-Brasil", new Date("2040-01-01"));
  });

  it("assina, preserva assinatura existente e identifica o titular", async () => {
    const certificate = openCertificate(pfx, "senha");
    expect(certificate.summary.subject).toBe("ADVOGADA TESTE:12345678909");
    expect(isPdfSigned(pdf)).toBe(false);
    const signed = await signPdf(pdf, certificate, { reason: "Peticionamento" });
    expect(isPdfSigned(signed)).toBe(true);
    expect((await signPdf(signed, certificate, { reason: "x" })).equals(signed)).toBe(true);

    // Conferência independente do conteúdo assinado, com o OpenSSL.
    const text = signed.toString("latin1");
    const [, a, b, c, d] = /\/ByteRange\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)/.exec(text)!;
    const [start, first, second, length] = [a, b, c, d].map(Number) as [
      number,
      number,
      number,
      number,
    ];
    const content = Buffer.concat([
      signed.subarray(start, start + first),
      signed.subarray(second, second + length),
    ]);
    const hex = text.slice(start + first + 1, second - 1);
    const folder = mkdtempSync(path.join(tmpdir(), "vj-sign-"));
    const der = Buffer.from(hex, "hex");
    const size = der.readUInt16BE(2) + 4; // SEQUENCE com comprimento em 2 bytes (0x82).
    writeFileSync(path.join(folder, "s.der"), der.subarray(0, size));
    writeFileSync(path.join(folder, "c.bin"), content);
    const result = execFileSync(
      "openssl",
      [
        "cms",
        "-verify",
        "-noverify",
        "-binary",
        "-inform",
        "DER",
        "-in",
        "s.der",
        "-content",
        "c.bin",
        "-out",
        "o.bin",
      ],
      { cwd: folder, stdio: "pipe" },
    );
    expect(result).toBeDefined();
  });

  it("recusa senha errada, certificado vencido e emissor fora da ICP-Brasil", () => {
    expect(() => openCertificate(pfx, "errada")).toThrow(/senha/);
    expect(() => openCertificate(makePfx("ICP-Brasil", new Date("2021-01-01")), "senha")).toThrow(
      /validade/,
    );
    expect(() => openCertificate(makePfx("Outra", new Date("2040-01-01")), "senha")).toThrow(
      /ICP-Brasil/,
    );
  });
});
