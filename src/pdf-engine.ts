import { GlobalWorkerOptions } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

GlobalWorkerOptions.workerSrc = workerUrl;

export function pdfDensity(width: number, height: number, density: number, pixelBudget: number) {
  return Math.min(Math.max(1, density), 4096 / width, 4096 / height, Math.sqrt(pixelBudget / (width * height)));
}
