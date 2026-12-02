/** Data models and helper constructors for searchharnes. */

export interface SearchResult {
  title: string;
  url: string;
  snippet: string;
  sourceEngine: string;
  score: number;
  toJSON?: () => Record<string, unknown>;
}

export interface ScrapeResult {
  url: string;
  title: string;
  markdown: string;
  tokenEstimate: number;
  charCount: number;
  statusCode: number;
  links: string[];
  headings: string[];
  toJSON?: () => Record<string, unknown>;
}

export interface CrawlResult {
  startUrl: string;
  pages: ScrapeResult[];
  totalPages: number;
  durationS: number;
  toJSON?: () => Record<string, unknown>;
}

export interface GroundedResult {
  query: string;
  candidateAnswer: string;
  certifiedAnswer: string;
  isGrounded: boolean;
  groundingScore: number;
  violations: string[];
  sources: SearchResult[];
  auditLatencyMs: number;
  toJSON?: () => Record<string, unknown>;
}

export function createSearchResult(input: Omit<SearchResult, "toJSON">): SearchResult {
  return {
    ...input,
    toJSON() {
      return {
        title: this.title,
        url: this.url,
        snippet: this.snippet,
        source_engine: this.sourceEngine,
        score: this.score,
      };
    },
  };
}

export function createScrapeResult(input: Omit<ScrapeResult, "toJSON">): ScrapeResult {
  return {
    ...input,
    toJSON() {
      return {
        url: this.url,
        title: this.title,
        markdown: this.markdown,
        token_estimate: this.tokenEstimate,
        char_count: this.charCount,
        status_code: this.statusCode,
        links_count: this.links.length,
        headings_count: this.headings.length,
      };
    },
  };
}

export function createCrawlResult(input: Omit<CrawlResult, "toJSON">): CrawlResult {
  return {
    ...input,
    toJSON() {
      return {
        start_url: this.startUrl,
        total_pages: this.totalPages,
        duration_s: Number(this.durationS.toFixed(3)),
        pages: this.pages.map((p) => (p.toJSON ? p.toJSON() : p)),
      };
    },
  };
}

export function createGroundedResult(input: Omit<GroundedResult, "toJSON">): GroundedResult {
  return {
    ...input,
    toJSON() {
      return {
        query: this.query,
        certified_answer: this.certifiedAnswer,
        is_grounded: this.isGrounded,
        grounding_score: Number(this.groundingScore.toFixed(4)),
        violations: this.violations,
        violations_count: this.violations.length,
        sources: this.sources.map((s) => (s.toJSON ? s.toJSON() : s)),
        audit_latency_ms: Number(this.auditLatencyMs.toFixed(2)),
      };
    },
  };
}
