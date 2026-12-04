export type DocumentFormat = 'pdf' | 'docx';

export type DetectedFileKind = 'pdf' | 'docx' | 'legacy-doc' | 'data' | 'unsupported';

export interface FileMetadataLike {
  readonly name: string;
  readonly type?: string;
}

const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const LEGACY_DOC_MIME = 'application/msword';

const DATA_MIMES = new Set([
  'text/csv',
  'text/tab-separated-values',
  'application/csv',
  'application/json',
  'application/ld+json',
  'application/x-ndjson',
  'application/vnd.apache.parquet',
  'application/parquet',
]);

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

  if (DATA_MIMES.has(mime) || /\.(?:csv|tsv|json|jsonl|ndjson|parquet)$/i.test(name)) {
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
    case 'data':
      return rawMime || 'Structured data file';
    case 'unsupported':
      return rawMime || 'unknown';
  }
}
