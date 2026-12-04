import { TODAY } from "./demo";
import type { RangeKey } from "./metrics";
import { rangeOf } from "./metrics";

const DAY_MS = 86_400_000;

export type UpsellCategory =
  | "Maintenance"
  | "Tyres"
  | "Brakes"
  | "Diagnostics"
  | "Air conditioning"
  | "Battery";

export type InteractionOutcome = "accepted" | "declined" | "ignored" | "pending";
export type RecommendationSort = "acceptance-high" | "acceptance-low" | "shown" | "value";

export interface DemoExample {
  customer: string;
  assistant: string;
  response: string;
}

export interface RecommendationDefinition {
  id: string;
  category: UpsellCategory;
  originalService: string;
  recommendedService: string;
  recommendationText: string;
  estimatedValuePerAcceptance: number;
  priority: number;
  enabled: boolean;
  relevance: number;
  baseline: boolean;
  example: DemoExample;
}

export interface RecommendationInteraction {
  conversationId: string;
  recommendationId: string;
  timestamp: string;
  customerResponse: string;
  outcome: InteractionOutcome;
}

export interface RecommendationMetrics extends RecommendationDefinition {
  timesShown: number;
  timesAccepted: number;
  timesDeclined: number;
  timesIgnored: number;
  timesPending: number;
  acceptanceRate: number;
  estimatedAdditionalValue: number;
  weeklyAcceptance: number[];
}

export interface RecommendationOverrides {
  [id: string]: Partial<Pick<RecommendationDefinition, "recommendationText" | "priority" | "enabled">>;
}

export interface ScoreWeights {
  relevance: number;
  acceptance: number;
  value: number;
}

export interface ScoredRecommendation extends RecommendationMetrics {
  baselineScore: number;
  previewScore: number;
}

export interface RecommendationFilter {
  query: string;
  category: UpsellCategory | "All";
}

export const DEFAULT_SCORE_WEIGHTS: ScoreWeights = {
  relevance: 0.7,
  acceptance: 0.2,
  value: 0.1,
};

const RECOMMENDATION_SEEDS: (RecommendationDefinition & {
  weeklyShown: number;
  acceptanceChance: number;
  declineChance: number;
})[] = [
  {
    id: "mot-interim",
    category: "Maintenance",
    originalService: "MOT",
    recommendedService: "Interim service",
    recommendationText: "If your MOT is due soon, we could also do an interim service in the same visit.",
    estimatedValuePerAcceptance: 189,
    priority: 4,
    enabled: true,
    relevance: 0.96,
    baseline: true,
    weeklyShown: 8,
    acceptanceChance: 0.35,
    declineChance: 0.3,
    example: {
      customer: "I'd like to book an MOT.",
      assistant: "If your MOT is due soon, we could also do an interim service in the same visit.",
      response: "Yes, that sounds good.",
    },
  },
  {
    id: "tyres-alignment",
    category: "Tyres",
    originalService: "Tyre replacement",
    recommendedService: "Wheel alignment check",
    recommendationText: "When replacing your tyres, it is worth checking the wheel alignment to help prevent uneven wear.",
    estimatedValuePerAcceptance: 35,
    priority: 4,
    enabled: true,
    relevance: 0.98,
    baseline: true,
    weeklyShown: 7,
    acceptanceChance: 0.15,
    declineChance: 0.38,
    example: {
      customer: "I need two new tyres.",
      assistant: "We could also check the wheel alignment to help your new tyres wear evenly.",
      response: "No thanks, just the tyres.",
    },
  },
  {
    id: "brake-inspection-fluid",
    category: "Brakes",
    originalService: "Brake inspection",
    recommendedService: "Brake fluid check",
    recommendationText: "A brake fluid check can help the team assess the fluid before recommending any work.",
    estimatedValuePerAcceptance: 25,
    priority: 3,
    enabled: true,
    relevance: 0.9,
    baseline: true,
    weeklyShown: 6,
    acceptanceChance: 0.46,
    declineChance: 0.28,
    example: {
      customer: "Can you inspect the brakes?",
      assistant: "We can also check the brake fluid and let you know if it needs attention.",
      response: "Please add that to the request.",
    },
  },
  {
    id: "interim-mot",
    category: "Maintenance",
    originalService: "Interim service",
    recommendedService: "MOT",
    recommendationText: "If your MOT is due soon, we could arrange it during the same visit.",
    estimatedValuePerAcceptance: 55,
    priority: 3,
    enabled: true,
    relevance: 0.82,
    baseline: true,
    weeklyShown: 6,
    acceptanceChance: 0.39,
    declineChance: 0.31,
    example: {
      customer: "I'd like an interim service.",
      assistant: "If your MOT is due soon, we could arrange it during the same visit.",
      response: "I'll check the date first.",
    },
  },
  {
    id: "full-service-mot",
    category: "Maintenance",
    originalService: "Full service",
    recommendedService: "MOT",
    recommendationText: "If your MOT is due, we could arrange both during the same visit.",
    estimatedValuePerAcceptance: 55,
    priority: 3,
    enabled: true,
    relevance: 0.84,
    baseline: true,
    weeklyShown: 5,
    acceptanceChance: 0.33,
    declineChance: 0.32,
    example: {
      customer: "Can I book a full service?",
      assistant: "If your MOT is due, we could arrange both during the same visit.",
      response: "No, the MOT is not due yet.",
    },
  },
  {
    id: "full-service-aircon",
    category: "Air conditioning",
    originalService: "Full service",
    recommendedService: "Air conditioning check",
    recommendationText: "We could also check how well the air conditioning is cooling while the car is in.",
    estimatedValuePerAcceptance: 30,
    priority: 2,
    enabled: true,
    relevance: 0.68,
    baseline: true,
    weeklyShown: 4,
    acceptanceChance: 0.22,
    declineChance: 0.3,
    example: {
      customer: "My car is booked for a full service.",
      assistant: "We could also check how well the air conditioning is cooling while the car is in.",
      response: "No, thank you.",
    },
  },
  {
    id: "diagnostics-health",
    category: "Diagnostics",
    originalService: "Diagnostics",
    recommendedService: "Battery health check",
    recommendationText: "If useful, the team can check the battery health during the diagnostic visit.",
    estimatedValuePerAcceptance: 20,
    priority: 2,
    enabled: false,
    relevance: 0.72,
    baseline: false,
    weeklyShown: 3,
    acceptanceChance: 0.28,
    declineChance: 0.33,
    example: {
      customer: "The warning light came on.",
      assistant: "The team can check the battery health during the diagnostic visit if useful.",
      response: "Could you include that check?",
    },
  },
  {
    id: "battery-system-check",
    category: "Battery",
    originalService: "Battery replacement",
    recommendedService: "Charging system check",
    recommendationText: "The team can check the charging system while replacing the battery.",
    estimatedValuePerAcceptance: 22,
    priority: 2,
    enabled: true,
    relevance: 0.7,
    baseline: false,
    weeklyShown: 3,
    acceptanceChance: 0.19,
    declineChance: 0.35,
    example: {
      customer: "My battery needs replacing.",
      assistant: "The team can check the charging system while replacing the battery.",
      response: "That would be useful, thanks.",
    },
  },
  {
    id: "mot-oil",
    category: "Maintenance",
    originalService: "MOT",
    recommendedService: "Oil and filter change",
    recommendationText: "If the service is due, the team can discuss an oil and filter change.",
    estimatedValuePerAcceptance: 45,
    priority: 1,
    enabled: false,
    relevance: 0.42,
    baseline: false,
    weeklyShown: 0,
    acceptanceChance: 0,
    declineChance: 0,
    example: {
      customer: "I'd like to book an MOT.",
      assistant: "If the service is due, the team can discuss an oil and filter change.",
      response: "I will decide later.",
    },
  },
];

export const DEMO_RECOMMENDATIONS: readonly RecommendationDefinition[] = RECOMMENDATION_SEEDS.map(
  ({ weeklyShown: _weeklyShown, acceptanceChance: _acceptanceChance, declineChance: _declineChance, ...item }) => item,
);

function outcomeFor(seed: (typeof RECOMMENDATION_SEEDS)[number], week: number, index: number): InteractionOutcome {
  const roll = (week * 37 + index * 17 + seed.id.length * 11) % 100;
  if (roll < seed.acceptanceChance * 100) return "accepted";
  if (roll < (seed.acceptanceChance + seed.declineChance) * 100) return "declined";
  if (roll < (seed.acceptanceChance + seed.declineChance + 0.04) * 100) return "pending";
  return "ignored";
}

function responseFor(outcome: InteractionOutcome): string {
  if (outcome === "accepted") return "Yes, please add that to my request.";
  if (outcome === "declined") return "No thanks.";
  if (outcome === "pending") return "I need to think about it.";
  return "";
}

function generateInteractions(): RecommendationInteraction[] {
  const interactions: RecommendationInteraction[] = [];
  for (const seed of RECOMMENDATION_SEEDS) {
    for (let week = 0; week < 52; week++) {
      const variation = ((week * 5 + seed.id.length * 3) % 5) - 2;
      const shown = Math.max(0, seed.weeklyShown + variation);
      for (let index = 0; index < shown; index++) {
        const outcome = outcomeFor(seed, week, index);
        const dayOffset = week * 7 + ((index * 13 + seed.id.length * 7) % 7);
        const timestamp = new Date(TODAY.getTime() - dayOffset * DAY_MS - index * 60_000).toISOString();
        interactions.push({
          conversationId: `demo-${seed.id}-${week}-${index}`,
          recommendationId: seed.id,
          timestamp,
          customerResponse: responseFor(outcome),
          outcome,
        });
      }
    }
  }
  return interactions;
}

export const DEMO_INTERACTIONS: readonly RecommendationInteraction[] = generateInteractions();

export function aggregateRecommendations(
  range: RangeKey,
  overrides: RecommendationOverrides = {},
  previous = false,
): RecommendationMetrics[] {
  const days = rangeOf(range).days;
  const from = previous ? days : 0;
  const to = from + days;
  const visible = DEMO_INTERACTIONS.filter((interaction) => {
    const age = Math.floor((TODAY.getTime() - Date.parse(interaction.timestamp)) / DAY_MS);
    return age >= from && age < to;
  });

  return DEMO_RECOMMENDATIONS.map((definition) => {
    const interactions = visible.filter((item) => item.recommendationId === definition.id);
    const timesAccepted = interactions.filter((item) => item.outcome === "accepted").length;
    const timesDeclined = interactions.filter((item) => item.outcome === "declined").length;
    const timesIgnored = interactions.filter((item) => item.outcome === "ignored").length;
    const timesPending = interactions.filter((item) => item.outcome === "pending").length;
    const timesShown = interactions.length;
    const weeklyAcceptance = Array.from({ length: 8 }, (_, index) => {
      const week = 7 - index;
      const events = DEMO_INTERACTIONS.filter((item) => {
        if (item.recommendationId !== definition.id) return false;
        const age = Math.floor((TODAY.getTime() - Date.parse(item.timestamp)) / DAY_MS);
        return age >= week * 7 && age < (week + 1) * 7;
      });
      return events.length ? events.filter((item) => item.outcome === "accepted").length / events.length : 0;
    });
    const override = overrides[definition.id];
    return {
      ...definition,
      ...override,
      timesShown,
      timesAccepted,
      timesDeclined,
      timesIgnored,
      timesPending,
      acceptanceRate: timesShown ? timesAccepted / timesShown : 0,
      estimatedAdditionalValue: timesAccepted * definition.estimatedValuePerAcceptance,
      weeklyAcceptance,
    };
  });
}

export function upsellingSummary(rows: readonly RecommendationMetrics[]) {
  const shown = rows.reduce((total, row) => total + row.timesShown, 0);
  const accepted = rows.reduce((total, row) => total + row.timesAccepted, 0);
  const declined = rows.reduce((total, row) => total + row.timesDeclined, 0);
  return {
    shown,
    accepted,
    declined,
    acceptanceRate: shown ? accepted / shown : 0,
    estimatedAdditionalValue: rows.reduce((total, row) => total + row.estimatedAdditionalValue, 0),
  };
}

export function filterRecommendations(
  rows: readonly RecommendationMetrics[],
  filter: RecommendationFilter,
): RecommendationMetrics[] {
  const query = filter.query.trim().toLocaleLowerCase("en-GB");
  return rows.filter((row) => {
    if (filter.category !== "All" && row.category !== filter.category) return false;
    if (!query) return true;
    return [row.originalService, row.recommendedService, row.recommendationText, row.category]
      .some((value) => value.toLocaleLowerCase("en-GB").includes(query));
  });
}

export function sortRecommendations(
  rows: readonly RecommendationMetrics[],
  sort: RecommendationSort,
): RecommendationMetrics[] {
  const value = (row: RecommendationMetrics) => {
    if (sort === "acceptance-high" || sort === "acceptance-low") return row.acceptanceRate;
    if (sort === "value") return row.estimatedAdditionalValue;
    return row.timesShown;
  };
  const direction = sort === "acceptance-low" ? 1 : -1;
  return [...rows].sort((a, b) => direction * (value(a) - value(b)) || a.recommendedService.localeCompare(b.recommendedService));
}

export function scoreRecommendations(
  rows: readonly RecommendationMetrics[],
  weights: ScoreWeights = DEFAULT_SCORE_WEIGHTS,
): ScoredRecommendation[] {
  const maxValue = Math.max(1, ...rows.map((row) => row.estimatedValuePerAcceptance));
  return rows.map((row) => ({
    ...row,
    baselineScore: row.relevance * row.priority,
    previewScore:
      100 *
      (weights.relevance * row.relevance +
        weights.acceptance * row.acceptanceRate +
        weights.value * (row.estimatedValuePerAcceptance / maxValue)),
  }));
}

export function recommendationTrend(recommendationId: string, weeks = 8) {
  return Array.from({ length: weeks }, (_, index) => {
    const week = weeks - index - 1;
    const events = DEMO_INTERACTIONS.filter((item) => {
      if (item.recommendationId !== recommendationId) return false;
      const age = Math.floor((TODAY.getTime() - Date.parse(item.timestamp)) / DAY_MS);
      return age >= week * 7 && age < (week + 1) * 7;
    });
    const previousEvents = DEMO_INTERACTIONS.filter((item) => {
      if (item.recommendationId !== recommendationId) return false;
      const age = Math.floor((TODAY.getTime() - Date.parse(item.timestamp)) / DAY_MS);
      return age >= (week + 1) * 7 && age < (week + 2) * 7;
    });
    const rate = (items: RecommendationInteraction[]) =>
      items.length ? items.filter((item) => item.outcome === "accepted").length / items.length : 0;
    const weekStart = new Date(TODAY.getTime() - (week * 7 + 6) * DAY_MS);
    const label = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format(weekStart);
    return {
      label,
      span: `Week of ${label}`,
      current: rate(events),
      previous: rate(previousEvents),
      shown: events.length,
      accepted: events.filter((item) => item.outcome === "accepted").length,
    };
  });
}
