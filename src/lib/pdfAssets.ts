import type { PdfAssetUrls } from '../workers/protocol';

/** Absolute same-origin URLs of the pdfjs runtime assets copied to public/pdfjs/. */
export function getPdfAssetUrls(): PdfAssetUrls {
  const base = new URL(`${import.meta.env.BASE_URL}pdfjs/`, window.location.href).href;
  return {
    cMapUrl: `${base}cmaps/`,
    standardFontDataUrl: `${base}standard_fonts/`,
    wasmUrl: `${base}wasm/`,
  };
}
