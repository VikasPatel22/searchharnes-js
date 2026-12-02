/**
 * Zero-dependency SAX-style HTML tokenizer and entity decoder.
 * Handles void tags, quoted attributes, comments, and raw <script>/<style> bodies safely.
 */

export interface HtmlSaxHandler {
  onStartTag?: (tag: string, attrs: Record<string, string>) => void;
  onEndTag?: (tag: string) => void;
  onText?: (text: string) => void;
}

const VOID_TAGS = new Set([
  "area", "base", "br", "col", "embed", "hr", "img", "input",
  "link", "meta", "param", "source", "track", "wbr",
]);

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  mdash: "—",
  ndash: "–",
  rsquo: "’",
  lsquo: "‘",
  ldquo: "“",
  rdquo: "”",
  hellip: "…",
  copy: "©",
  reg: "®",
  trade: "™",
};

/** Decodes common named and numeric HTML entities. */
export function decodeHtmlEntities(input: string): string {
  if (!input.includes("&")) return input;
  return input.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (full, body: string) => {
    if (body.startsWith("#x") || body.startsWith("#X")) {
      const code = Number.parseInt(body.slice(2), 16);
      return Number.isNaN(code) ? full : String.fromCodePoint(code);
    }
    if (body.startsWith("#")) {
      const code = Number.parseInt(body.slice(1), 10);
      return Number.isNaN(code) ? full : String.fromCodePoint(code);
    }
    return NAMED_ENTITIES[body] ?? full;
  });
}

function parseAttributes(rawAttrs: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRegex = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
  let match: RegExpExecArray | null;
  while ((match = attrRegex.exec(rawAttrs)) !== null) {
    const key = match[1].toLowerCase();
    const val = match[2] ?? match[3] ?? match[4] ?? "";
    attrs[key] = decodeHtmlEntities(val);
  }
  return attrs;
}

/**
 * Finds the end index `>` of an opening/closing tag starting right after `<`,
 * respecting quoted attribute strings so `>` inside quotes doesn't prematurely end the tag.
 */
function findTagEnd(html: string, start: number): number {
  let quote: string | null = null;
  for (let i = start; i < html.length; i++) {
    const ch = html[i];
    if (quote) {
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === ">") {
      return i;
    }
  }
  return -1;
}

/** Streams HTML tokens into SAX callbacks with zero external dependencies. */
export function parseHtml(html: string, handler: HtmlSaxHandler): void {
  let cursor = 0;
  const len = html.length;

  while (cursor < len) {
    const lt = html.indexOf("<", cursor);
    if (lt === -1) {
      const tail = html.slice(cursor);
      if (tail) handler.onText?.(decodeHtmlEntities(tail));
      break;
    }

    if (lt > cursor) {
      const textChunk = html.slice(cursor, lt);
      handler.onText?.(decodeHtmlEntities(textChunk));
    }

    // HTML comments <!-- ... -->
    if (html.startsWith("<!--", lt)) {
      const endComment = html.indexOf("-->", lt + 4);
      cursor = endComment === -1 ? len : endComment + 3;
      continue;
    }

    // DOCTYPE or processing instruction <!...> / <?...>
    if (html[lt + 1] === "!" || html[lt + 1] === "?") {
      const gt = findTagEnd(html, lt + 2);
      cursor = gt === -1 ? len : gt + 1;
      continue;
    }

    const gt = findTagEnd(html, lt + 1);
    if (gt === -1) {
      handler.onText?.(decodeHtmlEntities(html.slice(lt)));
      break;
    }

    const rawTag = html.slice(lt + 1, gt).trim();
    cursor = gt + 1;
    if (!rawTag) continue;

    // Closing tag
    if (rawTag.startsWith("/")) {
      const tagName = rawTag.slice(1).trim().split(/\s+/)[0]?.toLowerCase();
      if (tagName) handler.onEndTag?.(tagName);
      continue;
    }

    const selfClosing = rawTag.endsWith("/");
    const cleanBody = selfClosing ? rawTag.slice(0, -1).trim() : rawTag;
    const spaceIdx = cleanBody.search(/\s/);
    const tagName = (spaceIdx === -1 ? cleanBody : cleanBody.slice(0, spaceIdx)).toLowerCase();
    const attrSlice = spaceIdx === -1 ? "" : cleanBody.slice(spaceIdx + 1);
    const attrs = attrSlice ? parseAttributes(attrSlice) : {};

    handler.onStartTag?.(tagName, attrs);

    if (tagName === "script" || tagName === "style") {
      const closeNeedle = `</${tagName}>`;
      const closeIdx = html.toLowerCase().indexOf(closeNeedle, cursor);
      if (closeIdx !== -1) {
        cursor = closeIdx + closeNeedle.length;
      } else {
        cursor = len;
      }
      handler.onEndTag?.(tagName);
      continue;
    }

    if (selfClosing || VOID_TAGS.has(tagName)) {
      handler.onEndTag?.(tagName);
    }
  }
}
