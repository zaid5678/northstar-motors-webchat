import { describe, expect, it } from "vitest";
import {
  DEFAULT_SCORE_WEIGHTS,
  DEMO_RECOMMENDATIONS,
  aggregateRecommendations,
  filterRecommendations,
  recommendationTrend,
  scoreRecommendations,
  sortRecommendations,
  upsellingSummary,
} from "../src/data/upselling";

describe("upselling demo data", () => {
  it("derives summary cards and rows from the same interactions", () => {
    const rows = aggregateRecommendations("30d");
    const summary = upsellingSummary(rows);

    expect(rows).toHaveLength(DEMO_RECOMMENDATIONS.length);
    expect(summary.shown).toBe(rows.reduce((total, row) => total + row.timesShown, 0));
    expect(summary.accepted).toBe(rows.reduce((total, row) => total + row.timesAccepted, 0));
    expect(summary.declined).toBe(rows.reduce((total, row) => total + row.timesDeclined, 0));
    expect(summary.acceptanceRate).toBe(summary.accepted / summary.shown);
    expect(summary.estimatedAdditionalValue).toBe(
      rows.reduce((total, row) => total + row.estimatedAdditionalValue, 0),
    );
  });

  it("represents recommendations with no interactions without dividing by zero", () => {
    const recommendation = aggregateRecommendations("30d").find((row) => row.id === "mot-oil")!;

    expect(recommendation.timesShown).toBe(0);
    expect(recommendation.acceptanceRate).toBe(0);
    expect(recommendation.estimatedAdditionalValue).toBe(0);
    expect(recommendationTrend("mot-oil")).toHaveLength(8);
  });

  it("filters by category and searches both enquiry and recommendation text", () => {
    const rows = aggregateRecommendations("30d");

    expect(filterRecommendations(rows, { query: "alignment", category: "Tyres" }).map((row) => row.id))
      .toEqual(["tyres-alignment"]);
    expect(filterRecommendations(rows, { query: "brakes", category: "All" }).length).toBeGreaterThan(0);
  });

  it("sorts acceptance, display volume and potential value in either direction", () => {
    const rows = aggregateRecommendations("30d");
    const byAcceptance = sortRecommendations(rows, "acceptance-high");
    const byVolume = sortRecommendations(rows, "shown");
    const byValue = sortRecommendations(rows, "value");

    expect(byAcceptance[0].acceptanceRate).toBeGreaterThanOrEqual(byAcceptance[1].acceptanceRate);
    expect(byVolume[0].timesShown).toBeGreaterThanOrEqual(byVolume[1].timesShown);
    expect(byValue[0].estimatedAdditionalValue).toBeGreaterThanOrEqual(byValue[1].estimatedAdditionalValue);
    expect(sortRecommendations(rows, "acceptance-low")[0].acceptanceRate)
      .toBeLessThanOrEqual(sortRecommendations(rows, "acceptance-low")[1].acceptanceRate);
  });

  it("keeps customer relevance as the largest influence in the preview score", () => {
    const row = aggregateRecommendations("30d").find((item) => item.id === "mot-interim")!;
    const scored = scoreRecommendations([row], DEFAULT_SCORE_WEIGHTS)[0];

    expect(DEFAULT_SCORE_WEIGHTS.relevance).toBeGreaterThan(DEFAULT_SCORE_WEIGHTS.acceptance);
    expect(DEFAULT_SCORE_WEIGHTS.relevance).toBeGreaterThan(DEFAULT_SCORE_WEIGHTS.value);
    expect(scored.baselineScore).toBe(row.relevance * row.priority);
    expect(scored.previewScore).toBeGreaterThan(0);
  });
});
