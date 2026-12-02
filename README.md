# searchharnes

[![Version](https://img.shields.io/badge/version-v0.1.0-3178C6.svg)](https://github.com/VikasPatel22/searchharnes-js)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Zero Dependencies](https://img.shields.io/badge/dependencies-0-brightgreen.svg)](#)

Subscription-free web search, fast HTML-to-Markdown scraper, concurrent domain crawler, and deterministic grounding auditor for TypeScript & JavaScript AI agents.

**Zero runtime dependencies. Zero search API keys. Dual ESM + CommonJS.**

---

## Installation

```bash
# Install directly from GitHub (auto-compiles ESM + CJS)
npm install github:VikasPatel22/searchharnes-js

# Or clone to inspect, customize, and run tests
git clone https://github.com/VikasPatel22/searchharnes-js.git
cd searchharnes-js && npm install && npm test
```

---

## Quick Start

```ts
import { SearchHarnes, FastScraper, DomainCrawler } from "searchharnes";

const web = new SearchHarnes();

// 1. Subscription-free web search (auto failover: DuckDuckGo -> SearXNG -> Wikipedia)
const results = await web.search("TypeScript satisfies operator", 5);

// 2. Clean, token-budgeted HTML-to-Markdown scraping
const page = await web.scrape("https://nodejs.org/en", { tokenBudget: 2000 });
console.log(page.title, page.tokenEstimate, page.markdown);

// 3. In-memory HTML -> Markdown (<1ms)
const local = FastScraper.scrapeHtml("<h1>Hello</h1><p>World</p>");

// 4. Same-domain BFS documentation crawl
const docs = await web.crawl("https://example.com/docs", { maxDepth: 1, maxPages: 6 });

// 5. Deterministic grounding audit (optional `groundanchor` Verifier plugin supported)
const audit = web.audit(
  "Revenue hit $14.2 million with 99.8% uptime.",
  "Revenue reached $99.9 million.",
);
console.log(audit.isGrounded); // false
console.log(audit.violations); // ["Numerical Drift: Value '$99.9' in answer not found in source evidence."]
```

---

## Agent Function-Calling Tools

Drop `AGENT_TOOL_SCHEMAS` and `executeAgentTool` directly into OpenAI, Anthropic, Gemini, or `frontierharness` tool loops:

```ts
import { AGENT_TOOL_SCHEMAS, executeAgentTool } from "searchharnes";

// Pass AGENT_TOOL_SCHEMAS to your LLM client
const output = await executeAgentTool("web_search", {
  query: "Node.js native test runner",
  max_results: 3,
});
```

### Optional `groundanchor` Plugin Integration

```ts
import { Verifier } from "groundanchor";
import { SearchHarnes } from "searchharnes";

const web = new SearchHarnes({ verifier: new Verifier() });
const report = await web.groundedSearch("Q3 earnings", "Revenue hit $2.4B.");
```

---

## CLI

```bash
npx searchharnes search "Node.js test runner" --max 5 --engine auto --json
npx searchharnes scrape "https://example.com" --budget 2000
npx searchharnes crawl "https://example.com/docs" --depth 1 --pages 5
npx searchharnes audit "Node release" --answer "Node 22 shipped in 2024"
npx searchharnes benchmark
```

---

## License

MIT — [Vikas Patel](https://github.com/VikasPatel22/searchharnes-js)
