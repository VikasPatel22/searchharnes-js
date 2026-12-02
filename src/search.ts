/**
 * Subscription-Free, Zero-Dependency Web Search Engine for AI Agents.
 * Supports DuckDuckGo, SearXNG, and Wikipedia with automatic cascade failover.
 */

import { parseHtml } from "./htmlParser.js";
import { createSearchResult, SearchResult } from "./types.js";

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

export const SEARXNG_INSTANCES = [
  "https://searx.be",
  "https://search.ononoki.org",
  "https://searxng.site",
];

export type SearchEngineName = "auto" | "duckduckgo" | "searxng" | "wikipedia";

function extractCleanDdgUrl(rawHref: string): string {
  if (rawHref.includes("uddg=")) {
    try {
      const url = new URL(rawHref, "https://html.duckduckgo.com");
      const uddg = url.searchParams.get("uddg");
      if (uddg) return uddg;
    } catch {
      // fallback below
    }
  }
  if (rawHref.startsWith("//")) return `https:${rawHref}`;
  return rawHref;
}

/** Parses DuckDuckGo HTML search page into structured SearchResult items. */
export function parseDuckDuckGoHtml(html: string, maxResults = 5): SearchResult[] {
  const results: SearchResult[] = [];
  let inTitle = false;
  let inSnippet = false;
  let titleBuf: string[] = [];
  let snippetBuf: string[] = [];
  let currentUrl = "";

  parseHtml(html, {
    onStartTag(tag, attrs) {
      const cls = attrs.class ?? "";
      const href = attrs.href ?? "";

      if (tag === "a" && cls.includes("result__url")) {
        currentUrl = extractCleanDdgUrl(href);
      }
      if (tag === "a" && cls.includes("result__snippet")) {
        inSnippet = true;
        if (!currentUrl && href) currentUrl = extractCleanDdgUrl(href);
      }
      if (tag === "a" && (cls.includes("result__title") || cls.includes("result__a"))) {
        inTitle = true;
        if (href) currentUrl = extractCleanDdgUrl(href);
      }
      if (tag === "td" && cls.includes("result-snippet")) {
        inSnippet = true;
      }
    },
    onEndTag(tag) {
      if (tag === "a" && inTitle) inTitle = false;
      if ((tag === "a" || tag === "td" || tag === "div") && inSnippet) {
        inSnippet = false;
        const title = titleBuf.join("").replace(/\s+/g, " ").trim();
        const snippet = snippetBuf.join("").replace(/\s+/g, " ").trim();
        if (title && currentUrl) {
          results.push(
            createSearchResult({
              title,
              url: currentUrl,
              snippet,
              sourceEngine: "duckduckgo",
              score: 1.0,
            }),
          );
          titleBuf = [];
          snippetBuf = [];
          currentUrl = "";
        }
      }
    },
    onText(text) {
      if (inTitle) titleBuf.push(text);
      else if (inSnippet) snippetBuf.push(text);
    },
  });

  return results.slice(0, maxResults);
}

/** DuckDuckGo Free Search Engine. */
export class DDGEngine {
  static async search(query: string, maxResults = 5, timeoutMs = 6000): Promise<SearchResult[]> {
    try {
      const body = new URLSearchParams({ q: query, b: "" }).toString();
      const resp = await fetch("https://html.duckduckgo.com/html/", {
        method: "POST",
        body,
        headers: {
          "User-Agent": USER_AGENT,
          "Content-Type": "application/x-www-form-urlencoded",
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          Referer: "https://html.duckduckgo.com/",
        },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!resp.ok) return [];
      const html = await resp.text();
      return parseDuckDuckGoHtml(html, maxResults);
    } catch {
      return [];
    }
  }
}

/** Public Distributed SearXNG Meta-Search Engine. */
export class SearXNGEngine {
  static async search(query: string, maxResults = 5, timeoutMs = 6000): Promise<SearchResult[]> {
    const encoded = encodeURIComponent(query);
    for (const baseUrl of SEARXNG_INSTANCES) {
      try {
        const resp = await fetch(`${baseUrl}/search?q=${encoded}&format=json&language=auto`, {
          headers: {
            "User-Agent": USER_AGENT,
            Accept: "application/json",
          },
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (!resp.ok) continue;
        const data = (await resp.json()) as {
          results?: Array<{ title?: string; url?: string; content?: string }>;
        };
        const items = data.results ?? [];
        const results: SearchResult[] = [];
        for (const item of items.slice(0, maxResults)) {
          const title = (item.title ?? "").trim();
          const url = (item.url ?? "").trim();
          const snippet = (item.content ?? "").trim();
          if (title && url) {
            results.push(
              createSearchResult({
                title,
                url,
                snippet,
                sourceEngine: "searxng",
                score: 1.0,
              }),
            );
          }
        }
        if (results.length > 0) return results;
      } catch {
        continue;
      }
    }
    return [];
  }
}

/** Wikipedia Free Knowledge API Engine. */
export class WikipediaEngine {
  static async search(query: string, maxResults = 3, timeoutMs = 5000): Promise<SearchResult[]> {
    const encoded = encodeURIComponent(query);
    const endpoint = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encoded}&format=json&utf8=1`;
    try {
      const resp = await fetch(endpoint, {
        headers: { "User-Agent": `SearchHarnes/0.1.0 (${USER_AGENT})` },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!resp.ok) return [];
      const data = (await resp.json()) as {
        query?: { search?: Array<{ title?: string; snippet?: string }> };
      };
      const items = data.query?.search ?? [];
      return items.slice(0, maxResults).map((item) => {
        const title = item.title ?? "";
        const cleanSnippet = (item.snippet ?? "").replace(/<[^>]+>/g, "");
        const pageUrl = `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, "_"))}`;
        return createSearchResult({
          title,
          url: pageUrl,
          snippet: cleanSnippet,
          sourceEngine: "wikipedia",
          score: 1.0,
        });
      });
    } catch {
      return [];
    }
  }
}

/** Central Search Controller with Automatic Failover Cascade. */
export class SearchOrchestrator {
  readonly defaultEngine: SearchEngineName;
  readonly timeoutMs: number;

  constructor(defaultEngine: SearchEngineName = "auto", timeoutMs = 6000) {
    this.defaultEngine = defaultEngine;
    this.timeoutMs = timeoutMs;
  }

  async search(
    query: string,
    maxResults = 5,
    engine?: SearchEngineName | string,
  ): Promise<SearchResult[]> {
    const eng = (engine ?? this.defaultEngine).toLowerCase().trim();

    if (eng === "duckduckgo") {
      const res = await DDGEngine.search(query, maxResults, this.timeoutMs);
      if (res.length > 0) return res;
    }

    if (eng === "searxng") {
      const res = await SearXNGEngine.search(query, maxResults, this.timeoutMs);
      if (res.length > 0) return res;
    }

    if (eng === "wikipedia") {
      return WikipediaEngine.search(query, maxResults, this.timeoutMs);
    }

    // "auto" cascade: DDG -> SearXNG -> Wikipedia
    const ddg = await DDGEngine.search(query, maxResults, this.timeoutMs);
    if (ddg.length > 0) return ddg;

    const sx = await SearXNGEngine.search(query, maxResults, this.timeoutMs);
    if (sx.length > 0) return sx;

    return WikipediaEngine.search(query, maxResults, this.timeoutMs);
  }
}
