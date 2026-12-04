import DOMPurify from 'dompurify';
import { Marked } from 'marked';

let hookRegistered = false;

function ensurePurifyHooks(): void {
  if (hookRegistered) return;
  hookRegistered = true;

  DOMPurify.addHook('afterSanitizeAttributes', (node) => {
    if (node.tagName === 'A') {
      node.setAttribute('rel', 'noopener noreferrer');
      node.setAttribute('target', '_blank');
      const href = node.getAttribute('href') ?? '';
      if (href && !/^(?:https?:|mailto:|#)/i.test(href)) {
        node.removeAttribute('href');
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

const ALLOWED_TAGS = [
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

const ALLOWED_ATTR = ['href', 'title', 'rel', 'target', 'class'];

/** Sanitizes arbitrary HTML safely before inserting into the DOM (anti-XSS + strict CSP). */
export function sanitizeHtml(dirtyHtml: string): string {
  ensurePurifyHooks();
  return DOMPurify.sanitize(dirtyHtml, {
    ALLOWED_TAGS,
    ALLOWED_ATTR,
    ALLOW_DATA_ATTR: false,
    FORBID_TAGS: ['script', 'style', 'iframe', 'object', 'embed', 'form', 'input', 'img', 'svg'],
    FORBID_ATTR: ['style', 'onerror', 'onload', 'onclick'],
  });
}

/** Renders GFM Markdown into sanitized HTML ready for preview display. */
export function renderSanitizedMarkdown(markdown: string): string {
  if (!markdown.trim()) return '';
  const rawHtml = markdownRenderer.parse(markdown, { async: false });
  return sanitizeHtml(rawHtml);
}
