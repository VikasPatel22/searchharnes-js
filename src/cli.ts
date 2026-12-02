import { SearchHarnes } from "./harness.js";
import { FastScraper } from "./scraper.js";
import { SearchEngineName } from "./search.js";

function readFlag(argv: string[], name: string): string | undefined {
  const idx = argv.indexOf(name);
  if (idx !== -1 && idx + 1 < argv.length) return argv[idx + 1];
  return undefined;
}

export async function main(argv: string[] = process.argv.slice(2)): Promise<number> {
  if (argv.length === 0 || argv[0] === "--help" || argv[0] === "-h") {
    console.log(
      "Usage:\n" +
        '  searchharnes search "query" [--max 5] [--engine auto] [--json]\n' +
        '  searchharnes scrape "https://..." [--budget 2000] [--json]\n' +
        '  searchharnes crawl "https://..." [--depth 1] [--pages 5] [--json]\n' +
        '  searchharnes audit "query" --answer "candidate text" [--threshold 0.75] [--json]\n' +
        "  searchharnes benchmark",
    );
    return argv.length === 0 ? 1 : 0;
  }

  const command = argv[0];
  const jsonOut = argv.includes("--json");
  const web = new SearchHarnes();

  if (command === "search") {
    const query = argv[1];
    if (!query || query.startsWith("--")) {
      console.error("Error: Missing search query.");
      return 1;
    }
    const maxResults = Number(readFlag(argv, "--max") ?? 5);
    const engine = (readFlag(argv, "--engine") ?? "auto") as SearchEngineName;
    const t0 = performance.now();
    const results = await web.search(query, maxResults, engine);
    const elapsed = performance.now() - t0;

    if (jsonOut) {
      console.log(JSON.stringify({ query, results, elapsedMs: Number(elapsed.toFixed(2)) }, null, 2));
      return 0;
    }
    console.log(`Found ${results.length} results in ${elapsed.toFixed(1)}ms:\n`);
    results.forEach((r, idx) => {
      console.log(`[${idx + 1}] ${r.title}`);
      console.log(`    URL:     ${r.url}`);
      console.log(`    Snippet: ${r.snippet.slice(0, 180)}${r.snippet.length > 180 ? "..." : ""}`);
      console.log(`    Engine:  ${r.sourceEngine}\n`);
    });
    return 0;
  }

  if (command === "scrape") {
    const url = argv[1];
    if (!url || url.startsWith("--")) {
      console.error("Error: Missing target URL.");
      return 1;
    }
    const budget = Number(readFlag(argv, "--budget") ?? 2000);
    const res = await web.scrape(url, { tokenBudget: budget });
    if (jsonOut) {
      console.log(JSON.stringify(res, null, 2));
      return 0;
    }
    console.log(`Scraped '${res.title}' (${res.statusCode}, ~${res.tokenEstimate} tokens)\n`);
    console.log(res.markdown.slice(0, 2500));
    return 0;
  }

  if (command === "crawl") {
    const url = argv[1];
    if (!url || url.startsWith("--")) {
      console.error("Error: Missing starting URL.");
      return 1;
    }
    const maxDepth = Number(readFlag(argv, "--depth") ?? 1);
    const maxPages = Number(readFlag(argv, "--pages") ?? 5);
    const res = await web.crawl(url, { maxDepth, maxPages });
    if (jsonOut) {
      console.log(JSON.stringify(res, null, 2));
      return 0;
    }
    console.log(`Crawl complete: ${res.totalPages} pages in ${res.durationS.toFixed(2)}s`);
    res.pages.forEach((p, idx) => {
      console.log(`[${idx + 1}] ${p.title} (~${p.tokenEstimate} tokens) - ${p.url}`);
    });
    return 0;
  }

  if (command === "audit") {
    const query = argv[1];
    const answer = readFlag(argv, "--answer");
    if (!query || query.startsWith("--") || !answer) {
      console.error("Error: Usage: searchharnes audit <query> --answer <text>");
      return 1;
    }
    const threshold = Number(readFlag(argv, "--threshold") ?? 0.75);
    const res = await web.groundedSearch(query, answer, 5, threshold);
    if (jsonOut) {
      console.log(JSON.stringify(res, null, 2));
      return res.isGrounded ? 0 : 1;
    }
    console.log(`Status:          ${res.isGrounded ? "CERTIFIED GROUNDED" : "HALLUCINATION / DRIFT DETECTED"}`);
    console.log(`Grounding Score: ${(res.groundingScore * 100).toFixed(1)}%`);
    console.log(`Audit Latency:   ${res.auditLatencyMs.toFixed(2)}ms`);
    if (res.violations.length > 0) {
      console.log(`Violations (${res.violations.length}):`);
      for (const v of res.violations) console.log(`  - ${v}`);
    }
    console.log(`\nCertified Output:\n${res.certifiedAnswer}`);
    return res.isGrounded ? 0 : 1;
  }

  if (command === "benchmark") {
    const sampleHtml = `
      <!DOCTYPE html>
      <html>
        <head><title>Test Page</title><script>var x = 1;</script></head>
        <body>
          <nav><a href="/home">Home</a></nav>
          <article>
            <h1>Neural Formant Synthesis</h1>
            <p>The acoustic pitch is modulated by <b>harmonic ratios</b>.</p>
            <pre><code class="language-typescript">export function synth(f0 = 440): number { return f0; }</code></pre>
            <table>
              <tr><th>Param</th><th>Value</th></tr>
              <tr><td>Sample Rate</td><td>24,000 Hz</td></tr>
            </table>
          </article>
          <footer><p>Copyright 2026</p></footer>
        </body>
      </html>
    `;
    const tParse = performance.now();
    for (let i = 0; i < 1000; i++) {
      FastScraper.scrapeHtml(sampleHtml, "https://example.com");
    }
    const parseMs = (performance.now() - tParse) / 1000;

    const sources = "The baseline speed is 24,000 Hz and accuracy is 99.8%.";
    const cand = "The speed is 24,000 Hz and accuracy is 99.8%.";
    const tAudit = performance.now();
    for (let i = 0; i < 1000; i++) {
      web.audit(sources, cand);
    }
    const auditMs = (performance.now() - tAudit) / 1000;

    console.log(`HTML -> Markdown Parse Latency: ${parseMs.toFixed(3)} ms/doc`);
    console.log(`Deterministic Audit Latency:    ${auditMs.toFixed(3)} ms/audit`);
    return 0;
  }

  console.error(`Error: Unknown command '${command}'`);
  return 1;
}

if (typeof require !== "undefined" && require.main === module) {
  main().then(
    (code) => process.exit(code),
    (err) => {
      console.error(err);
      process.exit(1);
    },
  );
}
