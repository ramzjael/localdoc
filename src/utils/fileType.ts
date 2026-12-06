export type DocumentFormat = 'pdf' | 'docx';

export type DataFileFormat = 'csv' | 'json' | 'parquet';

export type DetectedFileKind = 'pdf' | 'docx' | 'legacy-doc' | 'data' | 'unsupported';

export interface FileMetadataLike {
  readonly name: string;
  readonly type?: string;
}

const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const LEGACY_DOC_MIME = 'application/msword';

const CSV_MIMES = new Set(['text/csv', 'text/tab-separated-values', 'application/csv']);
const JSON_MIMES = new Set(['application/json', 'application/ld+json', 'application/x-ndjson']);
const PARQUET_MIMES = new Set(['application/vnd.apache.parquet', 'application/parquet']);

/** Detects the specific structured dataset format (CSV/TSV, JSON/NDJSON, or Parquet), or null. */
export function detectDataFormat(file: FileMetadataLike): DataFileFormat | null {
  const name = file.name.trim().toLowerCase();
  const mime = (file.type ?? '').trim().toLowerCase();

  if (PARQUET_MIMES.has(mime) || /\.parquet$/i.test(name)) {
    return 'parquet';
  }

  if (JSON_MIMES.has(mime) || /\.(?:json|jsonl|ndjson)$/i.test(name)) {
    return 'json';
  }

  if (CSV_MIMES.has(mime) || /\.(?:csv|tsv)$/i.test(name)) {
    return 'csv';
  }

  return null;
}

/**
 * Automatically detects the logical LocalDoc file category from filename extension and MIME type.
 * Pure utility with zero DOM dependencies.
 */
export function detectFileKind(file: FileMetadataLike): DetectedFileKind {
  const name = file.name.trim().toLowerCase();
  const mime = (file.type ?? '').trim().toLowerCase();

  if (mime === 'application/pdf' || /\.pdf$/i.test(name)) {
    return 'pdf';
  }

  if (mime === DOCX_MIME || /\.docx$/i.test(name)) {
    return 'docx';
  }

  if (mime === LEGACY_DOC_MIME || /\.doc$/i.test(name)) {
    return 'legacy-doc';
  }

  if (detectDataFormat(file) !== null) {
    return 'data';
  }

  return 'unsupported';
}

/** Formats a readable file type string combining detected format and browser MIME metadata. */
export function formatDetectedFileType(file: FileMetadataLike): string {
  const kind = detectFileKind(file);
  const rawMime = (file.type ?? '').trim();

  switch (kind) {
    case 'pdf':
      return rawMime ? `PDF (${rawMime})` : 'PDF';
    case 'docx':
      return rawMime && rawMime !== DOCX_MIME ? `DOCX (${rawMime})` : 'DOCX (OOXML document)';
    case 'legacy-doc':
      return rawMime ? `Legacy Word .doc (${rawMime})` : 'Legacy Word .doc';
    case 'data': {
      const dataFormat = detectDataFormat(file);
      const label = dataFormat ? dataFormat.toUpperCase() : 'DATA';
      return rawMime ? `${label} (${rawMime})` : label;
    }
    case 'unsupported':
      return rawMime || 'unknown';
  }
}
