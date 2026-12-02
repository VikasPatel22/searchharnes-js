/**
 * Concurrent Domain & Documentation Crawler for AI Agents.
 * Recursively discovers and converts documentation pages into structured Markdown within domain bounds.
 */

import { FastScraper } from "./scraper.js";
import { createCrawlResult, CrawlResult, ScrapeResult } from "./types.js";

const BINARY_EXTENSIONS = [
  ".png", ".jpg", ".jpeg", ".gif", ".svg", ".webp",
  ".pdf", ".zip", ".tar", ".gz", ".mp4", ".mp3", ".wav",
  ".exe", ".dmg", ".iso", ".css", ".js",
];

export interface DomainCrawlerOptions {
  maxDepth?: number;
  maxPages?: number;
  tokenBudgetPerPage?: number;
  maxWorkers?: number;
  timeoutMs?: number;
}

/** Bounded recursive breadth-first crawler for documentation and website directories. */
export class DomainCrawler {
  readonly maxDepth: number;
  readonly maxPages: number;
  readonly tokenBudgetPerPage: number;
  readonly maxWorkers: number;
  readonly timeoutMs: number;

  constructor(options: DomainCrawlerOptions = {}) {
    this.maxDepth = options.maxDepth ?? 1;
    this.maxPages = options.maxPages ?? 8;
    this.tokenBudgetPerPage = options.tokenBudgetPerPage ?? 1500;
    this.maxWorkers = options.maxWorkers ?? 4;
    this.timeoutMs = options.timeoutMs ?? 8000;
  }

  /** Execute breadth-first crawl starting at `startUrl` within domain bounds. */
  async crawl(startUrl: string): Promise<CrawlResult> {
    const startMs = performance.now();
    const targetDomain = new URL(startUrl).hostname.toLowerCase();

    const visited = new Set<string>([this.normalizeUrl(startUrl)]);
    const results: ScrapeResult[] = [];
    const queue: Array<[string, number]> = [[startUrl, 0]];

    while (queue.length > 0 && results.length < this.maxPages) {
      const batch: Array<[string, number]> = [];
      while (
        queue.length > 0 &&
        batch.length < this.maxWorkers &&
        results.length + batch.length < this.maxPages
      ) {
        const item = queue.shift()!;
        if (item[1] <= this.maxDepth) batch.push(item);
      }

      if (batch.length === 0) break;

      const settled = await Promise.allSettled(
        batch.map(async ([url, depth]) => {
          const scrapeRes = await FastScraper.scrapeUrl(url, {
            tokenBudget: this.tokenBudgetPerPage,
            timeoutMs: this.timeoutMs,
          });
          return { url, depth, scrapeRes };
        }),
      );

      for (const item of settled) {
        if (item.status !== "fulfilled") continue;
        const { depth, scrapeRes } = item.value;
        if (scrapeRes.statusCode !== 200) continue;

        results.push(scrapeRes);

        if (depth < this.maxDepth) {
          for (const childLink of scrapeRes.links) {
            const norm = this.normalizeUrl(childLink);
            if (!norm) continue;
            try {
              const parsedChild = new URL(norm);
              if (parsedChild.hostname.toLowerCase() !== targetDomain) continue;
              if (this.isBinaryLink(norm) || visited.has(norm)) continue;
              visited.add(norm);
              queue.push([norm, depth + 1]);
            } catch {
              continue;
            }
          }
        }
      }
    }

    return createCrawlResult({
      startUrl,
      pages: results,
      totalPages: results.length,
      durationS: (performance.now() - startMs) / 1000,
    });
  }

  /** Strip query fragments and trailing slashes for deduplication. */
  normalizeUrl(rawUrl: string): string {
    try {
      const parsed = new URL(rawUrl);
      const clean = `${parsed.protocol}//${parsed.host}${parsed.pathname}`;
      return clean.replace(/\/+$/, "");
    } catch {
      return rawUrl.split("#")[0].split("?")[0].replace(/\/+$/, "");
    }
  }

  /** Return true for non-HTML binary/media/asset extensions. */
  isBinaryLink(url: string): boolean {
    const lower = url.toLowerCase();
    return BINARY_EXTENSIONS.some((ext) => lower.endsWith(ext));
  }
}
