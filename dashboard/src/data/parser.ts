import type { RecommendationMetrics, RecommendationDefinition, RecommendationInteraction } from "./upselling";

/**
 * Parses anonymised webchat markdown transcripts (such as anonymised-webchat-transcripts.md)
 * and extracts conversation interactions to feed the dashboard performance metrics.
 */
export function parseTranscriptMarkdown(markdown: string): {
  recommendations: RecommendationMetrics[];
  interactions: RecommendationInteraction[];
} {
  const sections = markdown.split(/^##\s+/m).filter(Boolean);
  const interactionList: RecommendationInteraction[] = [];
  const recommendationMap = new Map<string, { shown: number; accepted: number; declined: number; text: string; example: { customer: string; assistant: string; response: string } }>();

  for (const section of sections) {
    const lines = section.split("\n");
    const titleLine = lines[0] || "";
    const conversationId = titleLine.toLowerCase().replace(/[^a-z0-9]+/g, "-");

    let currentCustomer = "";
    let lastAssistant = "";
    let category: RecommendationMetrics["category"] = "Maintenance";

    for (let i = 1; i < lines.length; i++) {
      const line = lines[i].trim();
      if (line.startsWith("**Customer:**")) {
        currentCustomer = line.replace("**Customer:**", "").trim();
      } else if (line.startsWith("**Assistant:**")) {
        lastAssistant = line.replace("**Assistant:**", "").trim();
        
        // Detect if assistant made a recommendation offer
        if (
          lastAssistant.toLowerCase().includes("also") ||
          lastAssistant.toLowerCase().includes("recommend") ||
          lastAssistant.toLowerCase().includes("interim service") ||
          lastAssistant.toLowerCase().includes("wheel alignment") ||
          lastAssistant.toLowerCase().includes("brake")
        .includes("service")
        ) {
          const recId = "trans-rec-" + Math.abs(hashCode(lastAssistant.slice(0, 30)));
          const nextLine = lines[i + 1]?.trim() || "";
          const responseText = nextLine.startsWith("**Customer:**") ? nextLine.replace("**Customer:**", "").trim() : "Yes";
          
          const outcome = responseText.toLowerCase().includes("yes") || responseText.toLowerCase().includes("please") || responseText.toLowerCase().includes("sure")
            ? "accepted"
            : responseText.toLowerCase().includes("no")
            ? "declined"
            : "ignored";

          if (lastAssistant.toLowerCase().includes("tyre") || lastAssistant.toLowerCase().includes("alignment")) category = "Tyres";
          else if (lastAssistant.toLowerCase().includes("brake")) category = "Brakes";
          else if (lastAssistant.toLowerCase().includes("aircon") || lastAssistant.toLowerCase().includes("ac")) category = "Air conditioning";
          else if (lastAssistant.toLowerCase().includes("battery")) category = "Battery";
          else if (lastAssistant.toLowerCase().includes("diagnost")) category = "Diagnostics";

          interactionList.push({
            conversationId,
            recommendationId: recId,
            timestamp: new Date().toISOString(),
            customerResponse: responseText,
            outcome,
          });

          let entry = recommendationMap.get(recId);
          if (!entry) {
            entry = {
              shown: 0,
              accepted: 0,
              declined: 0,
              text: lastAssistant,
              example: {
                customer: currentCustomer || "I'd like to book a service.",
                assistant: lastAssistant,
                response: responseText,
              },
            };
            recommendationMap.set(recId, entry);
          }
          entry.shown++;
          if (outcome === "accepted") entry.accepted++;
          if (outcome === "declined") entry.declined++;
        }
      }
    }
  }

  // Convert map to RecommendationMetrics array
  const recommendations: RecommendationMetrics[] = [];
  let index = 0;
  for (const [id, data] of recommendationMap.entries()) {
    const acceptanceRate = data.shown ? data.accepted / data.shown : 0;
    recommendations.push({
      id,
      category: index % 2 === 0 ? "Maintenance" : "Tyres",
      originalService: "Standard Service",
      recommendedService: `Suggested Upgrade ${index + 1}`,
      recommendationText: data.text,
      estimatedValuePerAcceptance: 120 + (index * 40) % 300,
      priority: 3,
      enabled: true,
      relevance: 0.9,
      baseline: false,
      timesShown: data.shown,
      timesAccepted: data.accepted,
      timesDeclined: data.declined,
      timesIgnored: Math.max(0, data.shown - data.accepted - data.declined),
      timesPending: 0,
      acceptanceRate,
      estimatedAdditionalValue: data.accepted * (120 + (index * 40) % 300),
      weeklyAcceptance: [acceptanceRate, acceptanceRate, acceptanceRate, acceptanceRate],
      example: data.example,
    });
    index++;
  }

  return { recommendations, interactions: interactionList };
}

function hashCode(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash << 5) - hash + str.charCodeAt(i);
    hash |= 0;
  }
  return hash;
}
