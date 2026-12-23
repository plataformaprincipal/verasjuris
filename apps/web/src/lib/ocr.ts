"use client";

import type { ApiFailure } from "./types";
import { isApiFailure } from "./crm";
import { hubRequest } from "./integration-hub";

/**
 * OCR no próprio aparelho (Tesseract em português). O arquivo não é enviado a terceiros
 * e não há custo. Serve para texto impresso; manuscrito não é reconhecido com segurança.
 */

const MAX_PAGES = 100;
const MAX_WIDTH = 2_400;

export type OcrPage = { pageNumber: number; text: string; confidence: number };
export type OcrProgress = { page: number; pages: number };

const asset = (name: string) => `${window.location.origin}/ocr/${name}`;

async function* pageImages(
  file: Blob,
): AsyncGenerator<{ pages: number; image: HTMLCanvasElement }> {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("canvas");
  if (file.type !== "application/pdf") {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_WIDTH / bitmap.width);
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    yield { pages: 1, image: canvas };
    return;
  }
  const pdfjs = (await import(
    /* webpackIgnore: true */ asset("pdf.min.mjs")
  )) as typeof import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = asset("pdf.worker.min.mjs");
  const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  try {
    if (pdf.numPages > MAX_PAGES) throw new OcrError(`O PDF passa de ${MAX_PAGES} páginas.`);
    for (let number = 1; number <= pdf.numPages; number += 1) {
      const page = await pdf.getPage(number);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: Math.min(3, MAX_WIDTH / base.width) });
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      await page.render({ canvasContext: context, viewport }).promise;
      page.cleanup();
      yield { pages: pdf.numPages, image: canvas };
    }
  } finally {
    await pdf.destroy();
  }
}

export class OcrError extends Error {}

let library: Promise<void> | null = null;
function loadLibrary(): Promise<void> {
  library ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = asset("tesseract.min.js");
    script.onload = () => resolve();
    script.onerror = () => {
      library = null;
      reject(new Error("tesseract"));
    };
    document.head.append(script);
  });
  return library;
}

export async function recognizeFile(
  file: Blob,
  onProgress: (progress: OcrProgress) => void,
): Promise<OcrPage[]> {
  await loadLibrary();
  const { createWorker } = (window as unknown as { Tesseract: typeof import("tesseract.js") })
    .Tesseract;
  const worker = await createWorker("por", 1, {
    workerPath: asset("worker.min.js"),
    corePath: asset("").replace(/\/$/, ""),
    langPath: asset("").replace(/\/$/, ""),
    workerBlobURL: false,
  });
  try {
    const out: OcrPage[] = [];
    for await (const { pages, image } of pageImages(file)) {
      onProgress({ page: out.length + 1, pages });
      const { data } = await worker.recognize(image);
      out.push({
        pageNumber: out.length + 1,
        text: data.text.slice(0, 60_000),
        confidence: Math.max(0, Math.min(100, Math.round(data.confidence))),
      });
    }
    return out;
  } finally {
    await worker.terminate();
  }
}

/** Baixa a versão guardada, reconhece o texto aqui e grava o resultado no documento. */
export async function ocrDocument(
  orgId: string,
  documentId: string,
  versionId: string,
  onProgress: (progress: OcrProgress) => void,
): Promise<{ confidence: number } | ApiFailure> {
  const base = `/organizations/${orgId}/documents/${documentId}/versions/${versionId}`;
  let pages: OcrPage[];
  try {
    const response = await fetch(`/api/v1${base}/download`, { credentials: "include" });
    if (!response.ok) throw new OcrError("Não foi possível abrir o arquivo.");
    pages = await recognizeFile(await response.blob(), onProgress);
  } catch (error) {
    return failure(
      error instanceof OcrError ? error.message : "Não foi possível ler a imagem neste aparelho.",
    );
  }
  if (pages.every((page) => page.text.trim() === "")) {
    return failure("Nenhum texto foi reconhecido. Tente uma imagem mais nítida.");
  }
  const saved = await hubRequest<{ run: unknown }>(`${base}/ocr`, "POST", { pages });
  if (isApiFailure(saved)) return saved;
  return {
    confidence: Math.round(pages.reduce((sum, page) => sum + page.confidence, 0) / pages.length),
  };
}

const failure = (message: string): ApiFailure => ({ error: { code: "OCR_FAILED", message } });
