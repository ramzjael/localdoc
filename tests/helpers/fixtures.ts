import { deflateRawSync } from 'node:zlib';

export interface FileUploadPayload {
  name: string;
  mimeType: string;
  buffer: Buffer;
}

const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

function escapePdfLiteral(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

interface PdfTextRun {
  font: 'F1' | 'F2';
  size: number;
  x: number;
  y: number;
  text: string;
}

function renderPdfPageStream(runs: readonly PdfTextRun[], extraOps = ''): string {
  const ops: string[] = [];
  if (extraOps) {
    ops.push(extraOps);
  }
  for (const run of runs) {
    ops.push(
      `BT /${run.font} ${run.size} Tf 1 0 0 1 ${run.x} ${run.y} Tm (${escapePdfLiteral(run.text)}) Tj ET`,
    );
  }
  return ops.join('\n');
}

function buildPdfFromPageStreams(pageStreams: readonly string[]): Buffer {
  const chunks: Buffer[] = [];
  let byteLength = 0;

  const pushStr = (str: string): void => {
    const buf = Buffer.from(str, 'latin1');
    chunks.push(buf);
    byteLength += buf.length;
  };

  pushStr('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');

  const offsets: number[] = [0]; // Object 0 free entry

  const writeObject = (id: number, body: string): void => {
    offsets[id] = byteLength;
    pushStr(`${id} 0 obj\n${body}\nendobj\n`);
  };

  // 1: Catalog, 2: Pages, 3: Helvetica (/F1), 4: Helvetica-Bold (/F2)
  const firstPageObjId = 5;
  const pageObjIds: number[] = [];
  for (let i = 0; i < pageStreams.length; i++) {
    pageObjIds.push(firstPageObjId + i * 2);
  }

  writeObject(1, '<< /Type /Catalog /Pages 2 0 R >>');
  writeObject(
    2,
    `<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageStreams.length} >>`,
  );
  writeObject(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  writeObject(
    4,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
  );

  for (let i = 0; i < pageStreams.length; i++) {
    const pageObjId = firstPageObjId + i * 2;
    const streamObjId = pageObjId + 1;
    const streamContent = pageStreams[i] ?? '';
    const streamBytes = Buffer.byteLength(streamContent, 'latin1');

    writeObject(
      pageObjId,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${streamObjId} 0 R >>`,
    );
    writeObject(streamObjId, `<< /Length ${streamBytes} >>\nstream\n${streamContent}\nendstream`);
  }

  const xrefOffset = byteLength;
  const totalObjects = offsets.length;
  const xrefLines = [`xref\n0 ${totalObjects}\n0000000000 65535 f `];
  for (let id = 1; id < totalObjects; id++) {
    const offset = offsets[id] ?? 0;
    xrefLines.push(`${String(offset).padStart(10, '0')} 00000 n `);
  }
  pushStr(`${xrefLines.join('\n')}\n`);
  pushStr(
    `trailer\n<< /Size ${totalObjects} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`,
  );

  return Buffer.concat(chunks);
}

/**
 * Generates a deterministic 20-page PDF (> PDF_BATCH_SIZE = 15) with:
 * - Repeated running header & page-number footer on all 20 pages (stripped for token savings)
 * - H1 & H2 headings inferred by font size
 * - Aligned 3-column x 4-row table reconstructed as GFM table
 * - Bullet list items
 */
export function createMultiBatchPdfPayload(name = 'quarterly-report.pdf'): FileUploadPayload {
  const totalPages = 20;
  const repeatedHeader = 'ACME INTERNAL AUDIT REPORT - CONFIDENTIAL DO NOT DISTRIBUTE';
  const streams: string[] = [];

  for (let page = 1; page <= totalPages; page++) {
    const runs: PdfTextRun[] = [
      { font: 'F1', size: 9, x: 72, y: 758, text: repeatedHeader },
      { font: 'F1', size: 9, x: 270, y: 30, text: `Page ${page} of ${totalPages}` },
    ];

    if (page === 1) {
      runs.push(
        { font: 'F2', size: 22, x: 72, y: 680, text: 'Quarterly Operations Report' },
        {
          font: 'F1',
          size: 11,
          x: 72,
          y: 646,
          text: 'Executive summary of strictly local browser document processing.',
        },
        { font: 'F2', size: 16, x: 72, y: 604, text: 'Regional Breakdown' },
        // Aligned 3-column table
        { font: 'F2', size: 11, x: 72, y: 568, text: 'Region' },
        { font: 'F2', size: 11, x: 240, y: 568, text: 'Orders' },
        { font: 'F2', size: 11, x: 380, y: 568, text: 'Revenue' },

        { font: 'F1', size: 11, x: 72, y: 548, text: 'North' },
        { font: 'F1', size: 11, x: 240, y: 548, text: '120' },
        { font: 'F1', size: 11, x: 380, y: 548, text: '48000' },

        { font: 'F1', size: 11, x: 72, y: 528, text: 'South' },
        { font: 'F1', size: 11, x: 240, y: 528, text: '95' },
        { font: 'F1', size: 11, x: 380, y: 528, text: '38000' },

        { font: 'F1', size: 11, x: 72, y: 508, text: 'West' },
        { font: 'F1', size: 11, x: 240, y: 508, text: '140' },
        { font: 'F1', size: 11, x: 380, y: 508, text: '56000' },

        // Bullet list
        { font: 'F1', size: 11, x: 72, y: 462, text: '- Zero external network requests' },
        { font: 'F1', size: 11, x: 72, y: 442, text: '- Deterministic offline BPE token counter' },
      );
    } else {
      runs.push(
        { font: 'F2', size: 16, x: 72, y: 675, text: `Section ${page} Summary` },
        {
          font: 'F1',
          size: 11,
          x: 72,
          y: 642,
          text: `Batch extraction releases page resources cleanly after processing page ${page}.`,
        },
      );
    }

    streams.push(renderPdfPageStream(runs));
  }

  return {
    name,
    mimeType: 'application/pdf',
    buffer: buildPdfFromPageStreams(streams),
  };
}

/** Generates a valid 1-page PDF containing vector shapes only (zero text layer). */
export function createScannedPdfPayload(name = 'scanned-form.pdf'): FileUploadPayload {
  const vectorOnlyStream = '0.85 0.85 0.85 rg\n72 520 468 180 re\nf\n';
  return {
    name,
    mimeType: 'application/pdf',
    buffer: buildPdfFromPageStreams([vectorOnlyStream]),
  };
}

/**
 * Generates a 1-page PDF whose text content embeds raw HTML/Markdown XSS and tracking vectors
 * to verify DOMPurify sanitization inside MarkdownPane's rendered Preview mode.
 */
export function createXssPdfPayload(name = 'xss-vectors.pdf'): FileUploadPayload {
  const payloads = [
    'Security Audit Payload Document',
    '<script>window.__xssTriggered = true;</script>',
    '<img src="https://evil.example/steal.png" onerror="window.__xssTriggered = true">',
    '<svg onload="window.__xssTriggered = true"><circle r="4"/></svg>',
    '<style>body { background-image: url("https://evil.example/css-leak.png"); }</style>',
    '[Execute JS](javascript:window.__xssTriggered=true)',
    '<a href="javascript:window.__xssTriggered=true" onclick="window.__xssTriggered=true">Injected Anchor</a>',
    '<div class="fixed inset-0 z-50 bg-red-600" style="position:fixed;inset:0">UI Spoof Attempt</div>',
    '![Tracking Pixel](https://evil.example/tracker.png)',
    '[Trusted Spec](https://example.org/spec)',
  ];

  const runs: PdfTextRun[] = payloads.map((line, index) => ({
    font: index === 0 ? 'F2' : 'F1',
    size: index === 0 ? 18 : 10,
    x: 54,
    y: 700 - index * 36,
    text: line,
  }));

  return {
    name,
    mimeType: 'application/pdf',
    buffer: buildPdfFromPageStreams([renderPdfPageStream(runs)]),
  };
}

// ── Minimal Pure-Node PKZIP / OOXML (.docx) Builder ────────────────────────────

const CRC32_TABLE: Uint32Array = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(data: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    const byte = data[i] ?? 0;
    const lookup = CRC32_TABLE[(crc ^ byte) & 0xff] ?? 0;
    crc = lookup ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

interface ZipEntry {
  name: string;
  content: string;
}

function buildZipArchive(entries: readonly ZipEntry[]): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const rawBuf = Buffer.from(entry.content, 'utf8');
    const compressedBuf = deflateRawSync(rawBuf);
    const checksum = crc32(rawBuf);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0); // Local file header signature
    localHeader.writeUInt16LE(20, 4); // Version needed (2.0)
    localHeader.writeUInt16LE(0, 6); // Flags
    localHeader.writeUInt16LE(8, 8); // Compression: Deflate
    localHeader.writeUInt16LE(0, 10); // Mod time
    localHeader.writeUInt16LE(0, 12); // Mod date
    localHeader.writeUInt32LE(checksum, 14);
    localHeader.writeUInt32LE(compressedBuf.length, 18);
    localHeader.writeUInt32LE(rawBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, compressedBuf);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0); // Central directory signature
    centralHeader.writeUInt16LE(20, 4); // Version made by
    centralHeader.writeUInt16LE(20, 6); // Version needed
    centralHeader.writeUInt16LE(0, 8); // Flags
    centralHeader.writeUInt16LE(8, 10); // Compression: Deflate
    centralHeader.writeUInt16LE(0, 12); // Mod time
    centralHeader.writeUInt16LE(0, 14); // Mod date
    centralHeader.writeUInt32LE(checksum, 16);
    centralHeader.writeUInt32LE(compressedBuf.length, 20);
    centralHeader.writeUInt32LE(rawBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30); // Extra length
    centralHeader.writeUInt16LE(0, 32); // Comment length
    centralHeader.writeUInt16LE(0, 34); // Disk number
    centralHeader.writeUInt16LE(0, 36); // Internal attrs
    centralHeader.writeUInt32LE(0, 38); // External attrs
    centralHeader.writeUInt32LE(offset, 42); // Local header offset

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compressedBuf.length;
  }

  const centralDirBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDirBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDirBuf, eocd]);
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildDocxFromXml(
  documentBodyXml: string,
  hyperlinks: ReadonlyArray<{ id: string; target: string }> = [],
): Buffer {
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
  <Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>
</Types>`;

  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  const docRelsLinks = hyperlinks
    .map(
      (h) =>
        `  <Relationship Id="${escapeXml(h.id)}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${escapeXml(h.target)}" TargetMode="External"/>`,
    )
    .join('\n');

  const docRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
  <Relationship Id="rIdNumbering" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>
${docRelsLinks}
</Relationships>`;

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:style w:type="paragraph" w:styleId="Heading1">
    <w:name w:val="heading 1"/>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading2">
    <w:name w:val="heading 2"/>
  </w:style>
</w:styles>`;

  const numberingXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:abstractNum w:abstractNumId="0">
    <w:lvl w:ilvl="0">
      <w:numFmt w:val="bullet"/>
      <w:lvlText w:val="•"/>
    </w:lvl>
  </w:abstractNum>
  <w:num w:numId="1">
    <w:abstractNumId w:val="0"/>
  </w:num>
</w:numbering>`;

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
            xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <w:body>
${documentBodyXml}
  </w:body>
</w:document>`;

  return buildZipArchive([
    { name: '[Content_Types].xml', content: contentTypes },
    { name: '_rels/.rels', content: rootRels },
    { name: 'word/_rels/document.xml.rels', content: docRels },
    { name: 'word/styles.xml', content: stylesXml },
    { name: 'word/numbering.xml', content: numberingXml },
    { name: 'word/document.xml', content: documentXml },
  ]);
}

/** Generates a deterministic structured .docx with headings, bold/italic, bullet list, link, and table. */
export function createStructuredDocxPayload(name = 'architecture-notes.docx'): FileUploadPayload {
  const body = `
    <w:p>
      <w:pPr><w:pStyle w:val="Heading1"/></w:pPr>
      <w:r><w:t>LocalDoc Security Architecture</w:t></w:r>
    </w:p>
    <w:p>
      <w:r><w:t xml:space="preserve">All parsing stays </w:t></w:r>
      <w:r><w:rPr><w:b/></w:rPr><w:t>strictly local</w:t></w:r>
      <w:r><w:t xml:space="preserve"> with </w:t></w:r>
      <w:r><w:rPr><w:i/></w:rPr><w:t>zero telemetry</w:t></w:r>
      <w:r><w:t xml:space="preserve">. Read the </w:t></w:r>
      <w:hyperlink r:id="rIdSafeDoc">
        <w:r><w:t>privacy guide</w:t></w:r>
      </w:hyperlink>
      <w:r><w:t>.</w:t></w:r>
    </w:p>
    <w:p>
      <w:pPr><w:pStyle w:val="Heading2"/></w:pPr>
      <w:r><w:t>Core Guarantees</w:t></w:r>
    </w:p>
    <w:p>
      <w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr>
      <w:r><w:t>Isolated Web Workers</w:t></w:r>
    </w:p>
    <w:p>
      <w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr>
      <w:r><w:t>Sanitized HTML Previews</w:t></w:r>
    </w:p>
    <w:tbl>
      <w:tr>
        <w:tc><w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Format</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Engine</w:t></w:r></w:p></w:tc>
      </w:tr>
      <w:tr>
        <w:tc><w:p><w:r><w:t>PDF</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>pdfjs-dist</w:t></w:r></w:p></w:tc>
      </w:tr>
      <w:tr>
        <w:tc><w:p><w:r><w:t>Datasets</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>DuckDB-WASM</w:t></w:r></w:p></w:tc>
      </w:tr>
    </w:tbl>
  `;

  return {
    name,
    mimeType: DOCX_MIME,
    buffer: buildDocxFromXml(body, [{ id: 'rIdSafeDoc', target: 'https://example.org/privacy' }]),
  };
}

/**
 * Generates a .docx containing malicious `javascript:` and `data:text/html` OOXML hyperlinks
 * plus raw `<script>` / `onerror` text payloads to test anti-XSS sanitization in DocxPreview & MarkdownPane.
 */
export function createMaliciousDocxPayload(name = 'malicious-links.docx'): FileUploadPayload {
  const body = `
    <w:p>
      <w:pPr><w:pStyle w:val="Heading1"/></w:pPr>
      <w:r><w:t>Untrusted DOCX Payload</w:t></w:r>
    </w:p>
    <w:p>
      <w:hyperlink r:id="rIdJs">
        <w:r><w:t>Unsafe JavaScript Link</w:t></w:r>
      </w:hyperlink>
    </w:p>
    <w:p>
      <w:hyperlink r:id="rIdData">
        <w:r><w:t>Unsafe Data URI Link</w:t></w:r>
      </w:hyperlink>
    </w:p>
    <w:p>
      <w:hyperlink r:id="rIdSafe">
        <w:r><w:t>Safe External Link</w:t></w:r>
      </w:hyperlink>
    </w:p>
    <w:p>
      <w:r><w:t>&lt;script&gt;window.__xssTriggered = true;&lt;/script&gt;</w:t></w:r>
    </w:p>
    <w:p>
      <w:r><w:t>&lt;img src="https://evil.example/leak.png" onerror="window.__xssTriggered = true"&gt;</w:t></w:r>
    </w:p>
  `;

  return {
    name,
    mimeType: DOCX_MIME,
    buffer: buildDocxFromXml(body, [
      { id: 'rIdJs', target: 'javascript:window.__xssTriggered=true' },
      { id: 'rIdData', target: 'data:text/html,<script>window.__xssTriggered=true</script>' },
      { id: 'rIdSafe', target: 'https://example.org/safe-reference' },
    ]),
  };
}

// ── Deterministic Data Mode Fixtures (CSV, JSON, Parquet) ──────────────────────

/**
 * Generates a 60-row CSV dataset (> 50 default page size) across 4 regions:
 * - East: 15 rows, units = 10 each (150), revenue = 100 each (1500)
 * - North: 15 rows, units = 20 each (300), revenue = 200 each (3000)
 * - South: 15 rows, units = 30 each (450), revenue = 300 each (4500)
 * - West: 15 rows, units = 40 each (600), revenue = 400 each (6000)
 * Every 3rd row has an empty `coupon` cell (20 NULLs out of 60 rows).
 */
export function createSalesCsvPayload(name = 'regional-sales.csv'): FileUploadPayload {
  const regions = [
    { name: 'East', units: 10, revenue: 100 },
    { name: 'North', units: 20, revenue: 200 },
    { name: 'South', units: 30, revenue: 300 },
    { name: 'West', units: 40, revenue: 400 },
  ] as const;

  const lines = ['order_id,region,tier,units,revenue,coupon'];
  let orderId = 1;
  for (let i = 0; i < 15; i++) {
    for (const region of regions) {
      const tier = i % 2 === 0 ? 'Enterprise' : 'Standard';
      const coupon = orderId % 3 === 0 ? '' : 'SAVE10';
      lines.push(`${orderId},${region.name},${tier},${region.units},${region.revenue},${coupon}`);
      orderId++;
    }
  }

  return {
    name,
    mimeType: 'text/csv',
    buffer: Buffer.from(`${lines.join('\n')}\n`, 'utf8'),
  };
}

/** Generates a 20-row JSON dataset for SQL aggregation and Markdown row-limit tests. */
export function createEventsJsonPayload(name = 'service-events.json'): FileUploadPayload {
  const services = ['auth', 'billing', 'search', 'storage'] as const;
  const records = Array.from({ length: 20 }, (_, idx) => {
    const service = services[idx % services.length] ?? 'auth';
    return {
      event_id: idx + 1,
      service,
      latency_ms: (idx % 4 + 1) * 15,
      ok: idx % 5 !== 0,
    };
  });

  return {
    name,
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(records, null, 2), 'utf8'),
  };
}

/**
 * Valid 477-byte uncompressed Apache Parquet dataset with 4 rows:
 *   ('SKU-101', 'Madrid', 42), ('SKU-102', 'Berlin', 18),
 *   ('SKU-103', 'Madrid', 30), ('SKU-104', 'Berlin', 50)
 */
const PARQUET_FIXTURE_BASE64 =
  'UEFSMRUAFWQVZCwVCBUAFQYVBgAAAgAAAAgBBwAAAFNLVS0xMDEHAAAAU0tVLTEwMgcAAABTS1UtMTAzBwAAAFNLVS0xMDQVBBUoFShMFQQVAAAABgAAAE1hZHJpZAYAAABCZXJsaW4VABUeFR4sFQgVEBUGFQYAAAIAAAAIAQICAAIBAgACARUAFSwVLCwVCBUAFQYVBgAAAgAAAAgBKgAAABIAAAAeAAAAMgAAABUCGUw1ABgNZHVja2RiX3NjaGVtYRUGABUMJQIYA3NrdSUAABUMJQIYCXdhcmVob3VzZSUAABUCJQIYBXN0b2NrJSIAFggZHBk8JgAcFQwZFQAZGANza3UVABYIFoYBFoYBJgg8GAdTS1UtMTA0GAdTS1UtMTAxFgAoB1NLVS0xMDQYB1NLVS0xMDEAAAAmABwVDBklABAZGAl3YXJlaG91c2UVABYIFoIBFoIBJrYBJo4BHBgGTWFkcmlkGAZCZXJsaW4WABYEGAZNYWRyaWQYBkJlcmxpbgAAACYAHBUCGRUAGRgFc3RvY2sVABYIFk4WTiaQAjwYBDIAAAAYBBIAAAAWACgEMgAAABgEEgAAAAAAABaAjAkWCCYIACgGRHVja0RCACYBAABQQVIx';

export function createInventoryParquetPayload(
  name = 'warehouse-stock.parquet',
): FileUploadPayload {
  return {
    name,
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(PARQUET_FIXTURE_BASE64, 'base64'),
  };
}
