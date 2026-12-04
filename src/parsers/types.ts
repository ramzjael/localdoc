/**
 * Shared pure types for the document-to-Markdown reconstruction engine.
 * Zero DOM, Worker, or framework dependencies so both the browser worker and Node CLI share them.
 */

/** Minimal structural shape of a pdf.js TextItem (decoupled from pdfjs-dist imports). */
export interface PdfRawTextItem {
  str: string;
  dir?: string;
  transform: readonly number[];
  width: number;
  height: number;
  fontName: string;
  hasEOL?: boolean;
}

/** Minimal structural shape of a pdf.js TextMarkedContent entry. */
export interface PdfRawMarkedContent {
  type: string;
  id?: string;
}

/** Minimal structural shape of pdf.js TextStyle metadata. */
export interface PdfRawTextStyle {
  ascent?: number;
  descent?: number;
  vertical?: boolean;
  fontFamily?: string;
}

/** Minimal structural shape of pdf.js page.getTextContent() output. */
export interface PdfRawTextContent {
  items: ReadonlyArray<PdfRawTextItem | PdfRawMarkedContent>;
  styles?: Readonly<Record<string, PdfRawTextStyle>>;
}

/** Minimal structural shape of pdf.js page.getViewport({ scale: 1 }). */
export interface PdfViewportGeometry {
  width: number;
  height: number;
  transform: readonly number[];
}

/** Normalized text element in top-down page coordinates (origin at top-left, in points). */
export interface NormalizedTextItem {
  text: string;
  /** Left X coordinate in points from the left edge of the page. */
  x: number;
  /** Baseline Y coordinate in points from the top edge of the page. */
  y: number;
  width: number;
  height: number;
  fontSize: number;
  fontName: string;
  isBold: boolean;
  hasLeadingSpace: boolean;
  hasTrailingSpace: boolean;
}

/** Compact horizontal span of words on the same baseline within a single column or cell. */
export interface TextSpan {
  text: string;
  x: number;
  endX: number;
  y: number;
  width: number;
  height: number;
  fontSize: number;
  fontName: string;
  isBold: boolean;
}

/** Reconstructed visual line within a single reading region or column. */
export interface TextLine {
  text: string;
  x: number;
  endX: number;
  y: number;
  width: number;
  height: number;
  fontSize: number;
  fontName: string;
  isBold: boolean;
  cells: TextSpan[];
}

/** Vertical margin zone eligible for repeated running header/footer detection. */
export type MarginZone = 'top' | 'bottom';

/** Lightweight per-page representation retained across batches (~50 spans/page). */
export interface CompactPageData {
  pageNumber: number;
  pageWidth: number;
  pageHeight: number;
  spans: TextSpan[];
  hasText: boolean;
}

/** Semantic block produced by layout and table reconstruction. */
export type MarkdownBlock =
  | { kind: 'heading'; level: 1 | 2 | 3 | 4; text: string }
  | { kind: 'paragraph'; text: string; continuesPrev?: boolean }
  | { kind: 'list'; ordered: boolean; items: string[] }
  | { kind: 'table'; headers: string[]; alignments: Array<'left' | 'right'>; rows: string[][] };

/** Token counting and compression metrics for the processed document. */
export interface TokenStats {
  tokensRaw: number;
  tokensClean: number;
  /** ((tokensRaw - tokensClean) / tokensRaw) * 100, or 0 when tokensRaw === 0. */
  savingsPercent: number;
  encoding: string;
}
