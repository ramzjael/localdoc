import DOMPurify from 'dompurify';
import { Marked } from 'marked';

const SAFE_DOCX_ID = /^docx-preview-[A-Za-z0-9_-]{1,110}$/;
const SAFE_DOCX_HASH = /^#docx-preview-[A-Za-z0-9_-]{1,110}$/;
const SAFE_INTERNAL_HASH = /^#[A-Za-z0-9_.:-]{1,120}$/;
const SAFE_SPAN_COUNT = /^[1-9]\d{0,2}$/;
const SAFE_CLASS_TOKEN = /^(?:md-table-wrap|text-(?:left|center|right)|language-[A-Za-z0-9_-]{1,40})$/;
/** Only inline local raster data URIs are permitted; external URLs and SVG data URIs are stripped. */
const SAFE_LOCAL_RASTER_DATA_URI =
  /^data:image\/(?:png|jpe?g|gif|webp);base64,[A-Za-z0-9+/=\s]+$/i;

let hookRegistered = false;

function ensurePurifyHooks(): void {
  if (hookRegistered) return;
  hookRegistered = true;

  DOMPurify.addHook('afterSanitizeAttributes', (node) => {
    if (node.hasAttribute('id')) {
      const id = (node.getAttribute('id') ?? '').trim();
      if (!SAFE_DOCX_ID.test(id)) {
        node.removeAttribute('id');
      }
    }

    if (node.hasAttribute('class')) {
      const safeClasses = (node.getAttribute('class') ?? '')
        .split(/\s+/)
        .filter((token) => SAFE_CLASS_TOKEN.test(token));
      if (safeClasses.length > 0) {
        node.setAttribute('class', safeClasses.join(' '));
      } else {
        node.removeAttribute('class');
      }
    }

    if (node.tagName === 'A') {
      const href = (node.getAttribute('href') ?? '').trim();
      if (/^(?:https?:|mailto:)/i.test(href)) {
        node.setAttribute('rel', 'noopener noreferrer');
        node.setAttribute('target', '_blank');
      } else if (SAFE_DOCX_HASH.test(href) || SAFE_INTERNAL_HASH.test(href)) {
        node.removeAttribute('target');
        node.removeAttribute('rel');
      } else {
        node.removeAttribute('href');
        node.removeAttribute('target');
        node.removeAttribute('rel');
      }
    }

    if (node.tagName === 'IMG') {
      const src = (node.getAttribute('src') ?? '').trim();
      if (!SAFE_LOCAL_RASTER_DATA_URI.test(src)) {
        node.removeAttribute('src');
        node.parentNode?.removeChild(node);
      } else {
        node.setAttribute('loading', 'lazy');
        node.setAttribute('decoding', 'async');
      }
    }

    if (node.tagName === 'TD' || node.tagName === 'TH') {
      const colspan = node.getAttribute('colspan');
      if (colspan !== null && !SAFE_SPAN_COUNT.test(colspan)) {
        node.removeAttribute('colspan');
      }
      const rowspan = node.getAttribute('rowspan');
      if (rowspan !== null && !SAFE_SPAN_COUNT.test(rowspan)) {
        node.removeAttribute('rowspan');
      }
    }
  });
}

const markdownRenderer = new Marked({
  gfm: true,
  breaks: false,
  renderer: {
    table(token) {
      let headerRows = '';
      let headerCells = '';
      for (const cell of token.header) {
        headerCells += this.tablecell(cell);
      }
      headerRows += this.tablerow({ text: headerCells });

      let bodyRows = '';
      for (const row of token.rows) {
        let cells = '';
        for (const cell of row) {
          cells += this.tablecell(cell);
        }
        bodyRows += this.tablerow({ text: cells });
      }

      const tbody = bodyRows ? `<tbody>${bodyRows}</tbody>` : '';
      return `<div class="md-table-wrap"><table><thead>${headerRows}</thead>${tbody}</table></div>\n`;
    },
    tablecell(token) {
      const content = this.parser.parseInline(token.tokens);
      const tag = token.header ? 'th' : 'td';
      const alignClass =
        token.align === 'right'
          ? ' class="text-right"'
          : token.align === 'center'
            ? ' class="text-center"'
            : '';
      return `<${tag}${alignClass}>${content}</${tag}>\n`;
    },
  },
});

const MARKDOWN_ALLOWED_TAGS = [
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'p',
  'br',
  'hr',
  'strong',
  'b',
  'em',
  'i',
  'del',
  's',
  'code',
  'pre',
  'blockquote',
  'ul',
  'ol',
  'li',
  'div',
  'table',
  'thead',
  'tbody',
  'tr',
  'th',
  'td',
  'a',
];

const DOCX_ALLOWED_TAGS = [
  ...MARKDOWN_ALLOWED_TAGS,
  'u',
  'sub',
  'sup',
  'span',
  'dl',
  'dt',
  'dd',
  'tfoot',
  'img',
];

const MARKDOWN_ALLOWED_ATTR = ['href', 'title', 'rel', 'target', 'class'];

const DOCX_ALLOWED_ATTR = [
  ...MARKDOWN_ALLOWED_ATTR,
  'id',
  'colspan',
  'rowspan',
  'src',
  'alt',
  'loading',
  'decoding',
];

const FORBIDDEN_ATTR = [
  'style',
  'onerror',
  'onload',
  'onclick',
  'onmouseover',
  'onfocus',
  'onblur',
  'srcset',
  'formaction',
  'xlink:href',
  'ping',
  'background',
];

const BASE_FORBIDDEN_TAGS = [
  'script',
  'style',
  'iframe',
  'object',
  'embed',
  'form',
  'input',
  'textarea',
  'select',
  'button',
  'svg',
  'math',
  'base',
  'link',
  'meta',
  'noscript',
  'template',
  'video',
  'audio',
  'source',
];

/** Sanitizes arbitrary HTML safely before inserting into the DOM (anti-XSS + strict CSP). */
export function sanitizeHtml(dirtyHtml: string): string {
  ensurePurifyHooks();
  return DOMPurify.sanitize(dirtyHtml, {
    ALLOWED_TAGS: MARKDOWN_ALLOWED_TAGS,
    ALLOWED_ATTR: MARKDOWN_ALLOWED_ATTR,
    ALLOW_DATA_ATTR: false,
    FORBID_TAGS: [...BASE_FORBIDDEN_TAGS, 'img'],
    FORBID_ATTR: FORBIDDEN_ATTR,
  });
}

/**
 * Sanitizes mammoth-generated DOCX HTML for the left-hand original document preview.
 * Strips all scripts, inline styles, event handlers, and external URLs while preserving
 * semantic headings, lists, tables (wrapped for scroll), footnotes, and embedded raster data URIs.
 */
export function sanitizeDocxHtml(dirtyHtml: string): string {
  if (!dirtyHtml.trim()) return '';
  ensurePurifyHooks();

  const fragment = DOMPurify.sanitize(dirtyHtml, {
    ALLOWED_TAGS: DOCX_ALLOWED_TAGS,
    ALLOWED_ATTR: DOCX_ALLOWED_ATTR,
    ALLOW_DATA_ATTR: false,
    FORBID_TAGS: BASE_FORBIDDEN_TAGS,
    FORBID_ATTR: FORBIDDEN_ATTR,
    RETURN_DOM_FRAGMENT: true,
  });

  if (!fragment) return '';

  for (const table of Array.from(fragment.querySelectorAll('table'))) {
    const parent = table.parentNode;
    if (!parent || (parent instanceof Element && parent.classList.contains('md-table-wrap'))) {
      continue;
    }
    const wrapper = document.createElement('div');
    wrapper.className = 'md-table-wrap';
    parent.insertBefore(wrapper, table);
    wrapper.appendChild(table);
  }

  const container = document.createElement('div');
  container.appendChild(fragment);
  return container.innerHTML;
}

/** Renders GFM Markdown into sanitized HTML ready for preview display. */
export function renderSanitizedMarkdown(markdown: string): string {
  if (!markdown.trim()) return '';
  const rawHtml = markdownRenderer.parse(markdown, { async: false });
  return sanitizeHtml(rawHtml);
}
