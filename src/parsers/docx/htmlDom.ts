/**
 * Pure TypeScript lightweight HTML fragment parser producing a minimal DOM-compatible tree
 * for Turndown. Zero browser, DOM, or Worker globals (`window`, `document`, `DOMParser`),
 * guaranteeing identical execution in Web Workers and Node.js CLI environments.
 */

const VOID_TAGS = new Set([
  'AREA',
  'BASE',
  'BR',
  'COL',
  'COMMAND',
  'EMBED',
  'HR',
  'IMG',
  'INPUT',
  'KEYGEN',
  'LINK',
  'META',
  'PARAM',
  'SOURCE',
  'TRACK',
  'WBR',
]);

const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: '\u00a0',
  ndash: '\u2013',
  mdash: '\u2014',
  lsquo: '\u2018',
  rsquo: '\u2019',
  ldquo: '\u201c',
  rdquo: '\u201d',
  hellip: '\u2026',
  bull: '\u2022',
  middot: '\u00b7',
  copy: '\u00a9',
  reg: '\u00ae',
  trade: '\u2122',
  deg: '\u00b0',
  plusmn: '\u00b1',
  times: '\u00d7',
  divide: '\u00f7',
  rarr: '\u2192',
  larr: '\u2190',
  uarr: '\u2191',
  darr: '\u2193',
  sect: '\u00a7',
  para: '\u00b6',
  euro: '\u20ac',
  pound: '\u00a3',
  yen: '\u00a5',
  cent: '\u00a2',
};

function safeCodePoint(cp: number): string {
  if (!Number.isFinite(cp) || cp <= 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) {
    return '\ufffd';
  }
  return String.fromCodePoint(cp);
}

/** Decodes numeric (`&#...;`, `&#x...;`) and common named HTML character references. */
export function decodeHtmlEntities(input: string): string {
  if (!input.includes('&')) return input;
  return input.replace(
    /&(?:#(\d+)|#x([0-9a-fA-F]+)|([a-zA-Z][a-zA-Z0-9]+));/g,
    (full, dec: string | undefined, hex: string | undefined, named: string | undefined) => {
      if (dec !== undefined) {
        return safeCodePoint(Number.parseInt(dec, 10));
      }
      if (hex !== undefined) {
        return safeCodePoint(Number.parseInt(hex, 16));
      }
      if (named !== undefined) {
        const mapped = NAMED_ENTITIES[named] ?? NAMED_ENTITIES[named.toLowerCase()];
        if (mapped !== undefined) return mapped;
      }
      return full;
    },
  );
}

function escapeHtmlText(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function escapeHtmlAttr(value: string): string {
  return escapeHtmlText(value).replace(/"/g, '&quot;');
}

export type LiteNode = LiteElement | LiteText;

export class LiteText {
  readonly nodeType = 3 as const;
  readonly nodeName = '#text' as const;
  data: string;
  parentNode: LiteElement | null = null;
  previousSibling: LiteNode | null = null;
  nextSibling: LiteNode | null = null;
  readonly childNodes: readonly LiteNode[] = [];

  constructor(data: string) {
    this.data = data;
  }

  get nodeValue(): string {
    return this.data;
  }

  set nodeValue(value: string) {
    this.data = value;
  }

  get textContent(): string {
    return this.data;
  }

  get firstChild(): null {
    return null;
  }

  cloneNode(): LiteText {
    return new LiteText(this.data);
  }
}

export class LiteElement {
  readonly nodeType = 1 as const;
  readonly nodeName: string;
  readonly attributes: Map<string, string>;
  childNodes: LiteNode[] = [];
  parentNode: LiteElement | null = null;
  previousSibling: LiteNode | null = null;
  nextSibling: LiteNode | null = null;

  constructor(tagName: string, attributes?: ReadonlyMap<string, string>) {
    this.nodeName = tagName.toUpperCase();
    this.attributes = attributes ? new Map(attributes) : new Map();
  }

  get nodeValue(): null {
    return null;
  }

  get firstChild(): LiteNode | null {
    return this.childNodes[0] ?? null;
  }

  get lastChild(): LiteNode | null {
    return this.childNodes[this.childNodes.length - 1] ?? null;
  }

  get children(): LiteElement[] {
    const elements: LiteElement[] = [];
    for (const child of this.childNodes) {
      if (child.nodeType === 1) {
        elements.push(child);
      }
    }
    return elements;
  }

  get lastElementChild(): LiteElement | null {
    for (let i = this.childNodes.length - 1; i >= 0; i--) {
      const child = this.childNodes[i];
      if (child && child.nodeType === 1) {
        return child;
      }
    }
    return null;
  }

  get textContent(): string {
    let out = '';
    for (const child of this.childNodes) {
      out += child.textContent;
    }
    return out;
  }

  get className(): string {
    return this.getAttribute('class') ?? '';
  }

  get type(): string {
    return this.getAttribute('type') ?? '';
  }

  get checked(): boolean {
    return this.hasAttribute('checked');
  }

  /** Direct rows belonging to this TABLE in standard HTML table order (thead -> body -> tfoot). */
  get rows(): LiteElement[] {
    if (this.nodeName !== 'TABLE') return [];
    const headRows: LiteElement[] = [];
    const bodyRows: LiteElement[] = [];
    const footRows: LiteElement[] = [];

    for (const child of this.childNodes) {
      if (child.nodeType !== 1) continue;
      if (child.nodeName === 'TR') {
        bodyRows.push(child);
      } else if (child.nodeName === 'THEAD') {
        for (const sub of child.childNodes) {
          if (sub.nodeType === 1 && sub.nodeName === 'TR') headRows.push(sub);
        }
      } else if (child.nodeName === 'TBODY') {
        for (const sub of child.childNodes) {
          if (sub.nodeType === 1 && sub.nodeName === 'TR') bodyRows.push(sub);
        }
      } else if (child.nodeName === 'TFOOT') {
        for (const sub of child.childNodes) {
          if (sub.nodeType === 1 && sub.nodeName === 'TR') footRows.push(sub);
        }
      }
    }

    return [...headRows, ...bodyRows, ...footRows];
  }

  get outerHTML(): string {
    const tag = this.nodeName.toLowerCase();
    let attrs = '';
    for (const [key, val] of this.attributes) {
      attrs += ` ${key}="${escapeHtmlAttr(val)}"`;
    }
    if (VOID_TAGS.has(this.nodeName)) {
      return `<${tag}${attrs}>`;
    }
    let inner = '';
    for (const child of this.childNodes) {
      inner += child.nodeType === 3 ? escapeHtmlText(child.data) : child.outerHTML;
    }
    return `<${tag}${attrs}>${inner}</${tag}>`;
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name.toLowerCase()) ?? null;
  }

  hasAttribute(name: string): boolean {
    return this.attributes.has(name.toLowerCase());
  }

  appendChild<T extends LiteNode>(child: T): T {
    if (child.parentNode) {
      child.parentNode.removeChild(child);
    }
    const prev = this.childNodes[this.childNodes.length - 1] ?? null;
    if (prev) {
      prev.nextSibling = child;
    }
    child.previousSibling = prev;
    child.nextSibling = null;
    child.parentNode = this;
    this.childNodes.push(child);
    return child;
  }

  removeChild<T extends LiteNode>(child: T): T {
    const idx = this.childNodes.indexOf(child);
    if (idx === -1) return child;
    const prev = child.previousSibling;
    const next = child.nextSibling;
    if (prev) prev.nextSibling = next;
    if (next) next.previousSibling = prev;
    this.childNodes.splice(idx, 1);
    child.parentNode = null;
    child.previousSibling = null;
    child.nextSibling = null;
    return child;
  }

  getElementsByTagName(tagName: string): LiteElement[] {
    const target = tagName.toUpperCase();
    const matchAll = target === '*';
    const matches: LiteElement[] = [];

    const visit = (parent: LiteElement): void => {
      for (const child of parent.childNodes) {
        if (child.nodeType === 1) {
          if (matchAll || child.nodeName === target) {
            matches.push(child);
          }
          visit(child);
        }
      }
    };

    visit(this);
    return matches;
  }

  cloneNode(deep = false): LiteElement {
    const copy = new LiteElement(this.nodeName, this.attributes);
    if (deep) {
      for (const child of this.childNodes) {
        copy.appendChild(child.nodeType === 3 ? child.cloneNode() : child.cloneNode(true));
      }
    }
    return copy;
  }
}

function isAsciiAlpha(code: number): boolean {
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
}

function isTagNameChar(code: number): boolean {
  return (
    isAsciiAlpha(code) ||
    (code >= 48 && code <= 57) ||
    code === 45 || // -
    code === 58 || // :
    code === 95 // _
  );
}

function isWhitespaceChar(ch: string): boolean {
  return ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f';
}

interface ParsedOpenTag {
  tagName: string;
  attributes: Map<string, string>;
  selfClosing: boolean;
  nextIndex: number;
}

function parseOpenTag(html: string, startLt: number): ParsedOpenTag | null {
  const len = html.length;
  let i = startLt + 1;
  if (i >= len || !isAsciiAlpha(html.charCodeAt(i))) {
    return null;
  }

  const nameStart = i;
  while (i < len && isTagNameChar(html.charCodeAt(i))) {
    i++;
  }
  const tagName = html.slice(nameStart, i).toUpperCase();
  const attributes = new Map<string, string>();
  let selfClosing = false;

  while (i < len) {
    while (i < len && isWhitespaceChar(html[i]!)) {
      i++;
    }
    if (i >= len) return null;

    const ch = html[i]!;
    if (ch === '>') {
      return { tagName, attributes, selfClosing, nextIndex: i + 1 };
    }
    if (ch === '/' && html[i + 1] === '>') {
      selfClosing = true;
      return { tagName, attributes, selfClosing, nextIndex: i + 2 };
    }
    if (ch === '/') {
      i++;
      continue;
    }

    const attrStart = i;
    while (
      i < len &&
      !isWhitespaceChar(html[i]!) &&
      html[i] !== '=' &&
      html[i] !== '>' &&
      html[i] !== '/'
    ) {
      i++;
    }
    const attrName = html.slice(attrStart, i).toLowerCase();
    if (!attrName) {
      i++;
      continue;
    }

    while (i < len && isWhitespaceChar(html[i]!)) {
      i++;
    }

    let attrValue = '';
    if (html[i] === '=') {
      i++;
      while (i < len && isWhitespaceChar(html[i]!)) {
        i++;
      }
      const quote = html[i];
      if (quote === '"' || quote === "'") {
        i++;
        const valStart = i;
        const closeQuote = html.indexOf(quote, i);
        if (closeQuote === -1) {
          attrValue = decodeHtmlEntities(html.slice(valStart));
          i = len;
        } else {
          attrValue = decodeHtmlEntities(html.slice(valStart, closeQuote));
          i = closeQuote + 1;
        }
      } else {
        const valStart = i;
        while (
          i < len &&
          !isWhitespaceChar(html[i]!) &&
          html[i] !== '>' &&
          !(html[i] === '/' && html[i + 1] === '>')
        ) {
          i++;
        }
        attrValue = decodeHtmlEntities(html.slice(valStart, i));
      }
    }

    attributes.set(attrName, attrValue);
  }

  return null;
}

function appendDecodedText(parent: LiteElement, rawSlice: string): void {
  if (!rawSlice) return;
  const decoded = decodeHtmlEntities(rawSlice);
  if (!decoded) return;
  const last = parent.lastChild;
  if (last && last.nodeType === 3) {
    last.data += decoded;
  } else {
    parent.appendChild(new LiteText(decoded));
  }
}

function applyImplicitAutoClose(stack: LiteElement[], openingTag: string): void {
  const top = stack[stack.length - 1];
  if (!top || stack.length <= 1) return;

  if (openingTag === 'LI' && top.nodeName === 'LI') {
    stack.pop();
    return;
  }
  if ((openingTag === 'TD' || openingTag === 'TH') && (top.nodeName === 'TD' || top.nodeName === 'TH')) {
    stack.pop();
    return;
  }
  if (openingTag === 'TR') {
    while (stack.length > 1) {
      const current = stack[stack.length - 1]!;
      if (
        current.nodeName === 'TABLE' ||
        current.nodeName === 'THEAD' ||
        current.nodeName === 'TBODY' ||
        current.nodeName === 'TFOOT'
      ) {
        break;
      }
      if (current.nodeName === 'TR' || current.nodeName === 'TD' || current.nodeName === 'TH') {
        stack.pop();
      } else {
        break;
      }
    }
  }
}

/**
 * Parses an HTML fragment into a root `<x-turndown>` LiteElement tree suitable for
 * passing directly to `TurndownService.prototype.turndown()`.
 */
export function parseHtmlFragment(html: string): LiteElement {
  const root = new LiteElement('X-TURNDOWN');
  if (!html) return root;

  const stack: LiteElement[] = [root];
  const len = html.length;
  let pos = 0;

  while (pos < len) {
    const lt = html.indexOf('<', pos);
    const currentParent = stack[stack.length - 1]!;

    if (lt === -1) {
      appendDecodedText(currentParent, html.slice(pos));
      break;
    }

    if (lt > pos) {
      appendDecodedText(currentParent, html.slice(pos, lt));
      pos = lt;
    }

    // HTML comment: <!-- ... -->
    if (html.startsWith('<!--', pos)) {
      const endComment = html.indexOf('-->', pos + 4);
      pos = endComment === -1 ? len : endComment + 3;
      continue;
    }

    // CDATA section: <![CDATA[ ... ]]>
    if (html.startsWith('<![CDATA[', pos)) {
      const endCdata = html.indexOf(']]>', pos + 9);
      if (endCdata === -1) {
        appendDecodedText(currentParent, html.slice(pos + 9));
        break;
      }
      const textContent = html.slice(pos + 9, endCdata);
      if (textContent) currentParent.appendChild(new LiteText(textContent));
      pos = endCdata + 3;
      continue;
    }

    // Declarations / processing instructions: <!DOCTYPE ...> or <?xml ...?>
    if (html.startsWith('<!', pos) || html.startsWith('<?', pos)) {
      const gt = html.indexOf('>', pos + 2);
      pos = gt === -1 ? len : gt + 1;
      continue;
    }

    // Closing tag: </tag>
    if (html.startsWith('</', pos)) {
      const gt = html.indexOf('>', pos + 2);
      if (gt === -1) {
        appendDecodedText(currentParent, html.slice(pos));
        break;
      }
      const rawTag = html.slice(pos + 2, gt).trim().toUpperCase();
      if (rawTag) {
        for (let i = stack.length - 1; i >= 1; i--) {
          if (stack[i]!.nodeName === rawTag) {
            stack.length = i;
            break;
          }
        }
      }
      pos = gt + 1;
      continue;
    }

    // Opening tag: <tag ...>
    const openTag = parseOpenTag(html, pos);
    if (!openTag) {
      appendDecodedText(currentParent, '<');
      pos += 1;
      continue;
    }

    applyImplicitAutoClose(stack, openTag.tagName);
    const parentAfterClose = stack[stack.length - 1]!;
    const element = new LiteElement(openTag.tagName, openTag.attributes);
    parentAfterClose.appendChild(element);
    pos = openTag.nextIndex;

    if (openTag.selfClosing || VOID_TAGS.has(openTag.tagName)) {
      continue;
    }

    // Raw text elements whose inner content must not be parsed as child HTML tags
    if (openTag.tagName === 'SCRIPT' || openTag.tagName === 'STYLE') {
      const closePattern = new RegExp(`</${openTag.tagName}\\s*>`, 'i');
      const rest = html.slice(pos);
      const match = closePattern.exec(rest);
      if (!match) {
        pos = len;
      } else {
        const rawInner = rest.slice(0, match.index);
        if (rawInner) element.appendChild(new LiteText(rawInner));
        pos += match.index + match[0].length;
      }
      continue;
    }

    stack.push(element);
  }

  return root;
}
