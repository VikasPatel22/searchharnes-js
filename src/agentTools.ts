/**
 * AI Agent Tool Definitions & Function Calling Adapters for searchharnes.
 * Drop-in tool schemas compatible with OpenAI, Anthropic, Gemini, and FrontierHarness agents.
 */

import { DomainCrawler } from "./crawler.js";
import { AuditOptions, GroundingAuditor } from "./grounding.js";
import { FastScraper } from "./scraper.js";
import { SearchOrchestrator } from "./search.js";

export interface AgentToolSchema {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: {
      type: "object";
      properties: Record<string, unknown>;
      required: string[];
    };
  };
}

export const AGENT_TOOL_SCHEMAS: AgentToolSchema[] = [
  {
    type: "function",
    function: {
      name: "web_search",
      description:
        "Search the live web for real-time information, documentation, and technical articles with zero subscription fees.",
      parameters: {
        type: "object",
        properties: {
          query: {
            type: "string",
            description: "The search query string (e.g. 'TypeScript satisfies operator documentation')",
          },
          max_results: {
            type: "integer",
            description: "Maximum number of search results to return (default: 5)",
            default: 5,
          },
          engine: {
            type: "string",
            description: "Search engine to use: 'auto', 'duckduckgo', 'searxng', 'wikipedia' (default: 'auto')",
            enum: ["auto", "duckduckgo", "searxng", "wikipedia"],
            default: "auto",
          },
        },
        required: ["query"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "web_scrape",
      description:
        "Fetch any webpage and extract clean, token-efficient GitHub Flavored Markdown (stripping scripts, ads, cookie banners, and navbars).",
      parameters: {
        type: "object",
        properties: {
          url: {
            type: "string",
            description: "The target website URL to scrape (e.g. 'https://nodejs.org/api/')",
          },
          token_budget: {
            type: "integer",
            description: "Maximum token limit for the extracted markdown to avoid context pollution (default: 2000)",
            default: 2000,
          },
        },
        required: ["url"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "web_crawl",
      description:
        "Recursively crawl documentation links within a website domain and return structured Markdown pages.",
      parameters: {
        type: "object",
        properties: {
          start_url: {
            type: "string",
            description: "The root URL to begin crawling from",
          },
          max_depth: {
            type: "integer",
            description: "Maximum link depth to traverse (default: 1)",
            default: 1,
          },
          max_pages: {
            type: "integer",
            description: "Maximum total pages to scrape (default: 5)",
            default: 5,
          },
        },
        required: ["start_url"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "grounded_search",
      description:
        "Search the web and audit an LLM candidate response against retrieved sources to detect numerical drift and polarity inversions.",
      parameters: {
        type: "object",
        properties: {
          query: {
            type: "string",
            description: "The search query to verify against",
          },
          candidate_answer: {
            type: "string",
            description: "The candidate LLM answer to audit for numerical drift and hallucinations",
          },
          threshold: {
            type: "number",
            description: "Minimum grounding score threshold (default: 0.75)",
            default: 0.75,
          },
        },
        required: ["query", "candidate_answer"],
      },
    },
  },
];

export interface ExecuteToolOptions {
  searchEngine?: SearchOrchestrator;
  verifier?: AuditOptions["verifier"];
}

/** Execute an agent tool by name and return a serializable JSON object. */
export async function executeAgentTool(
  name: string,
  args: Record<string, unknown>,
  options: ExecuteToolOptions = {},
): Promise<Record<string, unknown>> {
  const orchestrator = options.searchEngine ?? new SearchOrchestrator();

  if (name === "web_search") {
    const query = String(args.query ?? "");
    const maxResults = Number(args.max_results ?? 5);
    const engine = String(args.engine ?? "auto");
    const results = await orchestrator.search(query, maxResults, engine);
    return {
      query,
      results_count: results.length,
      results: results.map((r) => (r.toJSON ? r.toJSON() : r)),
    };
  }

  if (name === "web_scrape") {
    const url = String(args.url ?? "");
    const budget = args.token_budget !== undefined ? Number(args.token_budget) : 2000;
    const res = await FastScraper.scrapeUrl(url, { tokenBudget: budget });
    return res.toJSON ? res.toJSON() : (res as unknown as Record<string, unknown>);
  }

  if (name === "web_crawl") {
    const startUrl = String(args.start_url ?? "");
    const depth = Number(args.max_depth ?? 1);
    const pages = Number(args.max_pages ?? 5);
    const crawler = new DomainCrawler({ maxDepth: depth, maxPages: pages });
    const res = await crawler.crawl(startUrl);
    return res.toJSON ? res.toJSON() : (res as unknown as Record<string, unknown>);
  }

  if (name === "grounded_search") {
    const query = String(args.query ?? "");
    const candidate = String(args.candidate_answer ?? "");
    const threshold = Number(args.threshold ?? 0.75);
    const searchRes = await orchestrator.search(query, 5);
    const auditRes = GroundingAuditor.auditResponse(searchRes, candidate, {
      threshold,
      verifier: options.verifier,
    });
    auditRes.query = query;
    return auditRes.toJSON ? auditRes.toJSON() : (auditRes as unknown as Record<string, unknown>);
  }

  return { error: `Unknown tool name '${name}'` };
}
