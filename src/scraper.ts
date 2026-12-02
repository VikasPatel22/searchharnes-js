/**
 * High-Performance In-Memory HTML-to-Markdown Scraper for AI Agents.
 * Converts noisy HTML into clean, token-efficient GitHub Flavored Markdown.
 */

import { parseHtml } from "./htmlParser.js";
import { createScrapeResult, ScrapeResult } from "./types.js";

const DEFAULT_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

const DISCARD_TAGS = new Set([
  "script", "style", "noscript", "svg", "iframe", "canvas",
  "form", "button", "input", "select", "textarea",
]);

const NOISE_CONTAINERS = new Set(["nav", "footer", "aside"]);
const NOISE_TOKENS = ["cookie", "banner", "modal", "popup", "ad-", "ad_"];

export interface ScrapeUrlOptions {
  tokenBudget?: number | null;
  timeoutMs?: number;
  useJinaFallback?: boolean;
}

function resolveUrl(baseUrl: string, href: string): string {
  if (!href) return "";
  if (!baseUrl) return href;
  try {
    return new URL(href, baseUrl).toString();
  } catch {
    return href;
  }
}

function convertHtmlToMarkdown(htmlContent: string, baseUrl: string): {
  title: string;
  markdown: string;
  links: string[];
  headings: string[];
} {
  const output: string[] = [];
  let title = "";
  const links: string[] = [];
  const headings: string[] = [];

  const tagStack: string[] = [];
  const discardStack: string[] = [];
  let inTitle = false;
  let inPre = false;
  let inCode = false;
  let currentLinkUrl = "";
  let currentLinkText: string[] = [];

  let inTable = false;
  let inRow = false;
  let isHeaderRow = false;
  let currentTableHeaders: string[] = [];
  let currentTableRow: string[] = [];
  let tableRows: string[][] = [];

  function renderTable(): void {
    if (currentTableHeaders.length === 0 && tableRows.length === 0) return;
    const colCount = currentTableHeaders.length > 0 ? currentTableHeaders.length : (tableRows[0]?.length ?? 0);
    if (colCount === 0) return;

    const headers =
      currentTableHeaders.length > 0
        ? currentTableHeaders
        : Array.from({ length: colCount }, (_, i) => `Col ${i + 1}`);

    const lines: string[] = ["\n"];
    lines.push(`| ${headers.join(" | ")} |`);
    lines.push(`| ${headers.map(() => "---").join(" | ")} |`);

    for (const row of tableRows) {
      const padded = row.slice(0, headers.length);
      while (padded.length < headers.length) padded.push("");
      lines.push(`| ${padded.join(" | ")} |`);
    }
    lines.push("\n");
    output.push(lines.join("\n"));
  }

  parseHtml(htmlContent, {
    onStartTag(tag, attrs) {
      if (discardStack.length > 0) {
        discardStack.push(tag);
        return;
      }

      const tagClass = (attrs.class ?? "").toLowerCase();
      const tagId = (attrs.id ?? "").toLowerCase();
      const isNoise = NOISE_TOKENS.some((tok) => tagClass.includes(tok) || tagId.includes(tok));

      if (DISCARD_TAGS.has(tag) || NOISE_CONTAINERS.has(tag) || isNoise) {
        discardStack.push(tag);
        return;
      }

      tagStack.push(tag);

      if (tag === "title") {
        inTitle = true;
      } else if (/^h[1-6]$/.test(tag)) {
        const level = Number.parseInt(tag[1], 10);
        output.push(`\n\n${"#".repeat(level)} `);
      } else if (tag === "p") {
        output.push("\n\n");
      } else if (tag === "br") {
        output.push("\n");
      } else if (tag === "hr") {
        output.push("\n\n---\n\n");
      } else if (tag === "strong" || tag === "b") {
        output.push("**");
      } else if (tag === "em" || tag === "i") {
        output.push("*");
      } else if (tag === "code") {
        if (inPre) {
          const clsName = attrs.class ?? "";
          if (clsName.includes("language-")) {
            const lang = clsName.split("language-").pop()?.split(/\s+/)[0] ?? "";
            if (output.length > 0 && output[output.length - 1] === "\n\n```\n") {
              output[output.length - 1] = `\n\n\`\`\`${lang}\n`;
            }
          }
        } else {
          output.push("`");
          inCode = true;
        }
      } else if (tag === "pre") {
        inPre = true;
        const clsName = attrs.class ?? "";
        const lang = clsName.includes("language-")
          ? (clsName.split("language-").pop()?.split(/\s+/)[0] ?? "")
          : "";
        output.push(`\n\n\`\`\`${lang}\n`);
      } else if (tag === "blockquote") {
        output.push("\n\n> ");
      } else if (tag === "li") {
        output.push("\n- ");
      } else if (tag === "a") {
        const href = attrs.href ?? "";
        if (href) {
          const absUrl = resolveUrl(baseUrl, href);
          currentLinkUrl = absUrl;
          currentLinkText = [];
          links.push(absUrl);
        }
      } else if (tag === "table") {
        inTable = true;
        tableRows = [];
        currentTableHeaders = [];
      } else if (tag === "tr") {
        inRow = true;
        currentTableRow = [];
        isHeaderRow = false;
      } else if (tag === "th" && inRow) {
        isHeaderRow = true;
      }
    },

    onEndTag(tag) {
      if (discardStack.length > 0) {
        discardStack.pop();
        return;
      }

      if (tagStack.length > 0 && tagStack[tagStack.length - 1] === tag) {
        tagStack.pop();
      }

      if (tag === "title") {
        inTitle = false;
      } else if (/^h[1-6]$/.test(tag)) {
        output.push("\n");
      } else if (tag === "strong" || tag === "b") {
        output.push("**");
      } else if (tag === "em" || tag === "i") {
        output.push("*");
      } else if (tag === "code" && inCode) {
        output.push("`");
        inCode = false;
      } else if (tag === "pre") {
        output.push("\n```\n");
        inPre = false;
      } else if (tag === "a" && currentLinkUrl) {
        const anchorText = currentLinkText.join("").trim();
        if (anchorText) {
          output.push(`[${anchorText}](${currentLinkUrl})`);
        }
        currentLinkUrl = "";
        currentLinkText = [];
      } else if (tag === "tr" && inTable) {
        inRow = false;
        if (currentTableRow.length > 0) {
          if (isHeaderRow) {
            currentTableHeaders = [...currentTableRow];
          } else {
            tableRows.push([...currentTableRow]);
          }
        }
      } else if (tag === "table" && inTable) {
        inTable = false;
        renderTable();
      }
    },

    onText(text) {
      if (discardStack.length > 0) return;

      if (inTitle) {
        title += text;
        return;
      }

      if (currentLinkUrl) {
        currentLinkText.push(text);
        return;
      }

      if (inTable && inRow) {
        const cellText = text.replace(/\n/g, " ").trim();
        if (cellText) currentTableRow.push(cellText);
        return;
      }

      const top = tagStack[tagStack.length - 1];
      if (top && /^h[1-6]$/.test(top)) {
        const clean = text.trim();
        if (clean) headings.push(clean);
      }

      output.push(text);
    },
  });

  const raw = output.join("");
  const markdown = raw
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();

  return {
    title: title.trim() || headings[0] || "Untitled Webpage",
    markdown,
    links,
    headings,
  };
}

/** Zero-dependency local HTML-to-Markdown scraper for AI agents. */
export class FastScraper {
  /** Parse raw HTML string and return clean, token-budgeted Markdown. */
  static scrapeHtml(htmlContent: string, baseUrl = "", tokenBudget: number | null = null): ScrapeResult {
    const parsed = convertHtmlToMarkdown(htmlContent, baseUrl);
    let markdown = parsed.markdown;
    let tokenEstimate = Math.max(1, Math.floor(markdown.length / 4));

    if (tokenBudget !== null && tokenBudget !== undefined && tokenEstimate > tokenBudget) {
      const charLimit = tokenBudget * 4;
      let cutIdx = markdown.lastIndexOf("\n", charLimit);
      if (cutIdx === -1) cutIdx = charLimit;
      markdown = markdown.slice(0, cutIdx) + "\n\n[... truncated to fit token budget ...]";
      tokenEstimate = tokenBudget;
    }

    return createScrapeResult({
      url: baseUrl,
      title: parsed.title,
      markdown,
      tokenEstimate,
      charCount: markdown.length,
      statusCode: 200,
      links: parsed.links,
      headings: parsed.headings,
    });
  }

  /** Fetch URL over HTTP and convert to clean Markdown (with Jina Reader fallback for JS SPAs). */
  static async scrapeUrl(url: string, options: ScrapeUrlOptions = {}): Promise<ScrapeResult> {
    const tokenBudget = options.tokenBudget === undefined ? 2000 : options.tokenBudget;
    const timeoutMs = options.timeoutMs ?? 8000;
    const useJinaFallback = options.useJinaFallback ?? true;

    try {
      const resp = await fetch(url, {
        headers: {
          "User-Agent": DEFAULT_USER_AGENT,
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "en-US,en;q=0.9",
        },
        signal: AbortSignal.timeout(timeoutMs),
      });

      const htmlText = await resp.text();
      const result = FastScraper.scrapeHtml(htmlText, url, tokenBudget);
      result.statusCode = resp.status;

      if (result.markdown.length < 150 && useJinaFallback) {
        const jinaRes = await FastScraper.fetchJinaReader(url, timeoutMs);
        if (jinaRes) return jinaRes;
      }

      return result;
    } catch (err) {
      if (useJinaFallback) {
        const jinaRes = await FastScraper.fetchJinaReader(url, timeoutMs);
        if (jinaRes) return jinaRes;
      }
      const message = err instanceof Error ? err.message : String(err);
      return createScrapeResult({
        url,
        title: "Scrape Error",
        markdown: `Error scraping ${url}: ${message}`,
        tokenEstimate: 10,
        charCount: message.length,
        statusCode: 500,
        links: [],
        headings: [],
      });
    }
  }

  /** Free proxy fallback for dynamic JavaScript SPAs. */
  static async fetchJinaReader(url: string, timeoutMs = 8000): Promise<ScrapeResult | null> {
    try {
      const resp = await fetch(`https://r.jina.ai/${url}`, {
        headers: {
          "User-Agent": DEFAULT_USER_AGENT,
          Accept: "text/plain",
        },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!resp.ok) return null;
      const content = (await resp.text()).trim();
      if (!content) return null;
      return createScrapeResult({
        url,
        title: `Extracted via Reader: ${url}`,
        markdown: content,
        tokenEstimate: Math.max(1, Math.floor(content.length / 4)),
        charCount: content.length,
        statusCode: 200,
        links: [],
        headings: [],
      });
    } catch {
      return null;
    }
  }
}
