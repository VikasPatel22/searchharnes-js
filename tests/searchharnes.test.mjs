import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import http from "node:http";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import * as esm from "../dist/esm/index.js";

const require = createRequire(import.meta.url);
const cjs = require("../dist/cjs/index.js");

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLI_PATH = path.resolve(__dirname, "../dist/cjs/cli.js");

test("dual ESM and CJS builds expose identical runtime exports", () => {
  for (const key of [
    "SearchHarnes",
    "WebHarness",
    "FastScraper",
    "DomainCrawler",
    "GroundingAuditor",
    "SearchOrchestrator",
    "DDGEngine",
    "SearXNGEngine",
    "WikipediaEngine",
    "parseDuckDuckGoHtml",
    "parseHtml",
    "decodeHtmlEntities",
    "AGENT_TOOL_SCHEMAS",
    "executeAgentTool",
  ]) {
    assert.ok(key in esm, `Missing ESM export: ${key}`);
    assert.ok(key in cjs, `Missing CJS export: ${key}`);
  }
  assert.equal(esm.WebHarness, esm.SearchHarnes);
});

test("FastScraper converts HTML with formatting, code blocks, links, entities, and strips scripts/noise", () => {
  const html = `
    <!DOCTYPE html>
    <html>
      <head>
        <title>Test &amp; Docs Page</title>
        <style>.ad { display: none; }</style>
        <script>if (1 < 2 && 3 > 1) { console.log("alert(1)"); }</script>
      </head>
      <body>
        <nav><a href="/menu">Menu</a></nav>
        <div class="cookie-banner">Accept cookies</div>
        <article>
          <h1>Main Title</h1>
          <h2>Subtitle &quot;Alpha&quot;</h2>
          <p>This is a paragraph with <b>bold</b> and <i>italic</i> words.</p>
          <p>Visit <a href="/docs">Documentation</a> today.</p>
          <pre><code class="language-ts">const x = 1 &lt; 2;</code></pre>
          <ul>
            <li>Item 1</li>
            <li>Item 2</li>
          </ul>
        </article>
        <footer><p>Footer copyright</p></footer>
      </body>
    </html>
  `;

  const res = esm.FastScraper.scrapeHtml(html, "https://example.com");
  assert.equal(res.title, "Test & Docs Page");
  assert.ok(res.markdown.includes("# Main Title"));
  assert.ok(res.markdown.includes('## Subtitle "Alpha"'));
  assert.ok(res.markdown.includes("**bold**"));
  assert.ok(res.markdown.includes("*italic*"));
  assert.ok(res.markdown.includes("[Documentation](https://example.com/docs)"));
  assert.ok(res.markdown.includes("```ts"));
  assert.ok(res.markdown.includes("const x = 1 < 2;"));
  assert.ok(res.markdown.includes("- Item 1"));
  assert.ok(!res.markdown.includes("alert(1)"));
  assert.ok(!res.markdown.includes("Accept cookies"));
  assert.ok(!res.markdown.includes("Menu"));
  assert.ok(!res.markdown.includes("Footer copyright"));
});

test("FastScraper renders GFM tables and enforces token budgets", () => {
  const tableHtml = `
    <table>
      <tr><th>Metric</th><th>Score</th></tr>
      <tr><td>Recall</td><td>99.8%</td></tr>
      <tr><td>Latency</td><td>8.5ms</td></tr>
    </table>
  `;
  const tableRes = esm.FastScraper.scrapeHtml(tableHtml);
  assert.ok(tableRes.markdown.includes("| Metric | Score |"));
  assert.ok(tableRes.markdown.includes("| --- | --- |"));
  assert.ok(tableRes.markdown.includes("| Recall | 99.8% |"));
  assert.ok(tableRes.markdown.includes("| Latency | 8.5ms |"));

  const longHtml = `<p>${"Super long paragraph text word. ".repeat(300)}</p>`;
  const budgeted = esm.FastScraper.scrapeHtml(longHtml, "", 50);
  assert.ok(budgeted.tokenEstimate <= 50);
  assert.ok(budgeted.markdown.includes("[... truncated to fit token budget ...]"));
});

test("parseDuckDuckGoHtml extracts un-redirected uddg links and snippets", () => {
  const ddgHtml = `
    <div class="result">
      <h2 class="result__title">
        <a class="result__a" href="https://duckduckgo.com/l/?uddg=https%3A%2F%2Fnodejs.org%2Fen%2Fdocs">Node.js Docs</a>
      </h2>
      <a class="result__snippet" href="https://duckduckgo.com/l/?uddg=https%3A%2F%2Fnodejs.org%2Fen%2Fdocs">Official documentation for Node.js runtime.</a>
    </div>
  `;
  const results = esm.parseDuckDuckGoHtml(ddgHtml, 5);
  assert.equal(results.length, 1);
  assert.equal(results[0].title, "Node.js Docs");
  assert.equal(results[0].url, "https://nodejs.org/en/docs");
  assert.equal(results[0].sourceEngine, "duckduckgo");
  assert.ok(results[0].snippet.includes("Official documentation"));
});

test("DomainCrawler URL helpers and local HTTP BFS crawl obey domain & binary filters", async () => {
  const crawler = new esm.DomainCrawler({ maxDepth: 1, maxPages: 4 });
  assert.equal(crawler.isBinaryLink("https://example.com/asset.png"), true);
  assert.equal(crawler.isBinaryLink("https://example.com/doc.pdf"), true);
  assert.equal(crawler.isBinaryLink("https://example.com/guide/async"), false);
  assert.equal(crawler.normalizeUrl("https://example.com/path/?ref=abc#sec"), "https://example.com/path");

  const server = http.createServer((req, res) => {
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    if (req.url === "/docs") {
      res.end(`
        <html><head><title>Docs Home</title></head><body>
          <h1>Docs Root</h1>
          <p>Welcome to the root page with enough text so no remote fallback triggers during crawl testing.</p>
          <a href="/docs/guide">Guide</a>
          <a href="/logo.png">Logo</a>
          <a href="https://external.example.invalid/out">External</a>
        </body></html>
      `);
    } else if (req.url === "/docs/guide") {
      res.end(`
        <html><head><title>Guide Page</title></head><body>
          <h1>Guide</h1>
          <p>Detailed guide page content with sufficient length to verify clean Markdown extraction over loopback HTTP.</p>
        </body></html>
      `);
    } else {
      res.statusCode = 404;
      res.end("Not Found");
    }
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const addr = server.address();
    const baseUrl = `http://127.0.0.1:${addr.port}/docs`;
    const crawlRes = await crawler.crawl(baseUrl);
    assert.equal(crawlRes.totalPages, 2);
    const titles = crawlRes.pages.map((p) => p.title).sort();
    assert.deepEqual(titles, ["Docs Home", "Guide Page"]);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("GroundingAuditor detects numerical drift, polarity inversion, and supports external verifier plugin", () => {
  const web = new esm.SearchHarnes();
  const source = "The quarterly revenue was $14.2 million and net profit was $3.8 million.";

  const good = web.audit(source, "Revenue reached $14.2 million with a profit of $3.8 million.");
  assert.equal(good.isGrounded, true);
  assert.equal(good.groundingScore, 1.0);
  assert.equal(good.violations.length, 0);

  const bad = web.audit(source, "The quarterly revenue was $99.9 million.");
  assert.equal(bad.isGrounded, false);
  assert.ok(bad.violations.some((v) => v.includes("Numerical Drift") && v.includes("$99.9")));
  assert.ok(bad.certifiedAnswer.includes("[Ungrounded:"));

  const pol = web.audit(
    "The library is prohibited in production healthcare environments.",
    "The library is permitted in production healthcare environments.",
  );
  assert.equal(pol.isGrounded, false);
  assert.ok(pol.violations.some((v) => v.includes("Polarity")));

  const mockVerifier = {
    verify() {
      return {
        isGrounded: false,
        groundingScore: 0.25,
        violations: [{ message: "Plugin detected contradiction" }],
        sanitizedResponse: () => "Verified portion only.",
      };
    },
  };
  const pluginAudit = web.audit("Some source.", "Some wrong claim.", { verifier: mockVerifier });
  assert.equal(pluginAudit.isGrounded, false);
  assert.equal(pluginAudit.groundingScore, 0.25);
  assert.equal(pluginAudit.certifiedAnswer, "Verified portion only.");
  assert.deepEqual(pluginAudit.violations, ["Plugin detected contradiction"]);
});

test("Agent tool schemas and CLI benchmark command execute cleanly", async () => {
  assert.equal(esm.AGENT_TOOL_SCHEMAS.length, 4);
  const names = esm.AGENT_TOOL_SCHEMAS.map((t) => t.function.name);
  assert.deepEqual(names, ["web_search", "web_scrape", "web_crawl", "grounded_search"]);

  const unknown = await esm.executeAgentTool("nonexistent_tool", {});
  assert.ok("error" in unknown);

  const benchOut = execFileSync(process.execPath, [CLI_PATH, "benchmark"], { encoding: "utf8" });
  assert.ok(benchOut.includes("HTML -> Markdown Parse Latency"));
  assert.ok(benchOut.includes("Deterministic Audit Latency"));
});
