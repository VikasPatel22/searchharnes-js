/**
 * Master SearchHarnes Controller.
 * Unified orchestrator combining subscription-free web search, local HTML-to-Markdown scraping,
 * recursive domain crawling, and deterministic grounding verification for AI agents.
 */

import { AGENT_TOOL_SCHEMAS, AgentToolSchema, executeAgentTool } from "./agentTools.js";
import { DomainCrawler } from "./crawler.js";
import { AuditOptions, ExternalGroundingVerifier, GroundingAuditor } from "./grounding.js";
import { FastScraper } from "./scraper.js";
import { SearchEngineName, SearchOrchestrator } from "./search.js";
import { CrawlResult, GroundedResult, ScrapeResult, SearchResult } from "./types.js";

export interface SearchHarnesOptions {
  defaultEngine?: SearchEngineName;
  timeoutMs?: number;
  verifier?: ExternalGroundingVerifier;
}

/** Enterprise-grade, zero-dependency Web Search & Extraction Cockpit for AI Agents. */
export class SearchHarnes {
  readonly orchestrator: SearchOrchestrator;
  readonly timeoutMs: number;
  readonly verifier?: ExternalGroundingVerifier;

  constructor(options: SearchHarnesOptions = {}) {
    this.timeoutMs = options.timeoutMs ?? 6000;
    this.orchestrator = new SearchOrchestrator(options.defaultEngine ?? "auto", this.timeoutMs);
    this.verifier = options.verifier;
  }

  /** Search the live web with zero API keys and automatic engine cascade. */
  async search(query: string, maxResults = 5, engine?: SearchEngineName | string): Promise<SearchResult[]> {
    return this.orchestrator.search(query, maxResults, engine);
  }

  /** Fetch URL and extract clean, token-efficient GitHub Flavored Markdown. */
  async scrape(
    url: string,
    options: { tokenBudget?: number | null; useJinaFallback?: boolean } = {},
  ): Promise<ScrapeResult> {
    return FastScraper.scrapeUrl(url, {
      tokenBudget: options.tokenBudget === undefined ? 2000 : options.tokenBudget,
      timeoutMs: this.timeoutMs,
      useJinaFallback: options.useJinaFallback ?? true,
    });
  }

  /** Convert raw HTML string into clean Markdown in-memory (<1ms). */
  scrapeHtml(htmlContent: string, baseUrl = "", tokenBudget: number | null = null): ScrapeResult {
    return FastScraper.scrapeHtml(htmlContent, baseUrl, tokenBudget);
  }

  /** Recursively crawl documentation links within domain bounds. */
  async crawl(
    startUrl: string,
    options: { maxDepth?: number; maxPages?: number; tokenBudgetPerPage?: number; maxWorkers?: number } = {},
  ): Promise<CrawlResult> {
    const crawler = new DomainCrawler({
      maxDepth: options.maxDepth ?? 1,
      maxPages: options.maxPages ?? 6,
      tokenBudgetPerPage: options.tokenBudgetPerPage ?? 1500,
      maxWorkers: options.maxWorkers ?? 4,
      timeoutMs: this.timeoutMs,
    });
    return crawler.crawl(startUrl);
  }

  /** Audit an LLM candidate response against retrieved sources in sub-10ms. */
  audit(
    sources: SearchResult[] | string[] | string,
    candidateAnswer: string,
    thresholdOrOptions: number | AuditOptions = 0.75,
  ): GroundedResult {
    const opts: AuditOptions =
      typeof thresholdOrOptions === "number"
        ? { threshold: thresholdOrOptions, verifier: this.verifier }
        : { verifier: this.verifier, ...thresholdOrOptions };
    return GroundingAuditor.auditResponse(sources, candidateAnswer, opts);
  }

  /** Search the web and certify the candidate response against retrieved sources. */
  async groundedSearch(
    query: string,
    candidateAnswer: string,
    maxResults = 5,
    threshold = 0.75,
  ): Promise<GroundedResult> {
    const sources = await this.search(query, maxResults);
    const res = this.audit(sources, candidateAnswer, threshold);
    res.query = query;
    return res;
  }

  /** Return drop-in JSON function calling schemas for LLM agents. */
  getAgentTools(): AgentToolSchema[] {
    return AGENT_TOOL_SCHEMAS;
  }

  /** Execute a tool call by name and return a serializable JSON object. */
  async executeTool(name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
    return executeAgentTool(name, args, {
      searchEngine: this.orchestrator,
      verifier: this.verifier,
    });
  }
}

/** Alias for backward compatibility. */
export const WebHarness = SearchHarnes;
