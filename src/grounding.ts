/**
 * Automated Deterministic Factuality Verification & Hallucination Audit Pipeline.
 * Audits web search results against candidate LLM responses in sub-10ms with zero external API calls.
 */

import { createGroundedResult, createSearchResult, GroundedResult, SearchResult } from "./types.js";

export interface ExternalGroundingVerifier {
  verify(
    sources: string | string[],
    response: string,
    options?: number | { groundingThreshold?: number },
  ): {
    isGrounded: boolean;
    groundingScore: number;
    violations: Array<{ message: string } | string>;
    sanitizedResponse?: () => string;
  };
}

export interface AuditOptions {
  threshold?: number;
  /** Optional external verifier (e.g., `new Verifier()` from `groundanchor`). */
  verifier?: ExternalGroundingVerifier;
}

const NEGATIONS = ["not", "never", "cannot", "no longer", "unsupported", "prohibited"];
const NUM_PATTERN = /(\$?\d+(?:\.\d+)?%?|\b\d{4}\b)/g;

/** Deterministic Factuality Auditor and Certification Pipeline. */
export class GroundingAuditor {
  static auditResponse(
    sources: SearchResult[] | string[] | string,
    candidateAnswer: string,
    thresholdOrOptions: number | AuditOptions = 0.75,
  ): GroundedResult {
    const startMs = performance.now();
    const threshold =
      typeof thresholdOrOptions === "number" ? thresholdOrOptions : (thresholdOrOptions.threshold ?? 0.75);
    const verifier = typeof thresholdOrOptions === "object" ? thresholdOrOptions.verifier : undefined;

    const sourceTexts: string[] = [];
    const searchResults: SearchResult[] = [];

    if (typeof sources === "string") {
      sourceTexts.push(sources);
      searchResults.push(createSearchResult({ title: "Direct Source", url: "", snippet: sources, sourceEngine: "direct", score: 1.0 }));
    } else if (Array.isArray(sources)) {
      for (const item of sources) {
        if (typeof item === "string") {
          sourceTexts.push(item);
          searchResults.push(createSearchResult({ title: "Source Passage", url: "", snippet: item, sourceEngine: "direct", score: 1.0 }));
        } else {
          searchResults.push(item);
          sourceTexts.push(`${item.title}\n${item.snippet}`);
        }
      }
    }

    if (verifier) {
      try {
        const report = verifier.verify(sourceTexts, candidateAnswer, { groundingThreshold: threshold });
        const violations = report.violations.map((v) => (typeof v === "string" ? v : v.message));
        const sanitized = report.sanitizedResponse ? report.sanitizedResponse() : candidateAnswer;
        return createGroundedResult({
          query: "",
          candidateAnswer,
          certifiedAnswer: sanitized,
          isGrounded: report.isGrounded,
          groundingScore: report.groundingScore,
          violations,
          sources: searchResults,
          auditLatencyMs: performance.now() - startMs,
        });
      } catch {
        // Fall through to native deterministic auditor if external verifier throws
      }
    }

    const combinedSource = sourceTexts.join("\n\n");
    const native = GroundingAuditor.nativeDeterministicAudit(combinedSource, candidateAnswer, threshold);

    return createGroundedResult({
      query: "",
      candidateAnswer,
      certifiedAnswer: native.sanitizedOutput,
      isGrounded: native.isGrounded,
      groundingScore: native.score,
      violations: native.violations,
      sources: searchResults,
      auditLatencyMs: performance.now() - startMs,
    });
  }

  static nativeDeterministicAudit(
    sourceText: string,
    candidateAnswer: string,
    threshold: number,
  ): { isGrounded: boolean; score: number; violations: string[]; sanitizedOutput: string } {
    const violations: string[] = [];
    const sanitizedLines: string[] = [];

    const sourceNumbers = new Set(sourceText.match(NUM_PATTERN) ?? []);
    const sourceLower = sourceText.toLowerCase();
    const sourceHasNeg = NEGATIONS.some((neg) => sourceLower.includes(neg));

    const lines = candidateAnswer.split(/\r?\n/);
    let totalClaims = 0;
    let groundedClaims = 0;

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) {
        sanitizedLines.push(line);
        continue;
      }

      totalClaims += 1;
      const lineNumbers = trimmed.match(NUM_PATTERN) ?? [];
      let hasNumericalDrift = false;

      for (const num of lineNumbers) {
        if (!sourceNumbers.has(num)) {
          hasNumericalDrift = true;
          violations.push(`Numerical Drift: Value '${num}' in answer not found in source evidence.`);
        }
      }

      const lineLower = trimmed.toLowerCase();
      const lineHasNeg = NEGATIONS.some((neg) => lineLower.includes(neg));
      const headWords = lineLower.split(/\s+/).slice(0, 4);

      if (lineHasNeg !== sourceHasNeg && headWords.some((w) => w && sourceLower.includes(w))) {
        if (lineHasNeg && !sourceHasNeg) {
          violations.push(
            `Polarity Inversion: Negation detected in answer but absent in source: '${trimmed.slice(0, 50)}...'`,
          );
        } else {
          violations.push(
            `Polarity Inversion: Source contains restriction/negation omitted in answer: '${trimmed.slice(0, 50)}...'`,
          );
        }
      }

      if (hasNumericalDrift) {
        sanitizedLines.push(`[Ungrounded: ${trimmed}]`);
      } else {
        groundedClaims += 1;
        sanitizedLines.push(line);
      }
    }

    const score = totalClaims > 0 ? groundedClaims / Math.max(1, totalClaims) : 1.0;
    const isGrounded = score >= threshold && violations.length === 0;
    return {
      isGrounded,
      score,
      violations,
      sanitizedOutput: sanitizedLines.join("\n"),
    };
  }
}
