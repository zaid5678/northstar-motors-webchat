import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  DEFAULT_SCORE_WEIGHTS,
  type RecommendationOverrides,
  type ScoreWeights,
} from "./data/upselling";
import type { RangeKey } from "./data/metrics";

export const PAGES = [
  { id: "overview", label: "Overview", icon: "overview" },
  { id: "sales", label: "Sales Analytics", icon: "sales" },
  { id: "services", label: "Service Performance", icon: "service" },
  { id: "leads", label: "Leads & Opportunities", icon: "leads" },
  { id: "chatbot", label: "Chatbot Performance", icon: "chatbot" },
  { id: "upselling", label: "Upselling Performance", icon: "chart" },
  { id: "insights", label: "AI Insights", icon: "insights" },
  { id: "settings", label: "Settings", icon: "settings" },
] as const;
export type PageId = (typeof PAGES)[number]["id"];

export interface Route {
  page: PageId;
  params: URLSearchParams;
}

export function parseHash(hash: string): Route {
  const [path, query = ""] = hash.replace(/^#\/?/, "").split("?");
  const page = PAGES.find((p) => p.id === path)?.id ?? "overview";
  return { page, params: new URLSearchParams(query) };
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseHash(window.location.hash));
  useEffect(() => {
    const onChange = () => setRoute(parseHash(window.location.hash));
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  return route;
}

export function navigate(href: string) {
  if (window.location.hash === href) return;
  window.location.hash = href;
}

interface AppState {
  /** The range pages render. Lags `selectedRange` briefly, so a change shows a loading state. */
  range: RangeKey;
  selectedRange: RangeKey;
  setRange: (range: RangeKey) => void;
  refreshing: boolean;
  simulateError: boolean;
  setSimulateError: (v: boolean) => void;
  slowLoading: boolean;
  setSlowLoading: (v: boolean) => void;
  insightState: Record<string, "planned" | "dismissed">;
  setInsightState: (id: string, state: "planned" | "dismissed" | null) => void;
  contacted: Set<string>;
  markContacted: (id: string) => void;
  recommendationOverrides: RecommendationOverrides;
  updateRecommendation: (id: string, patch: RecommendationOverrides[string]) => void;
  scoreWeights: ScoreWeights;
  setScoreWeights: (weights: ScoreWeights) => void;
  resetDemo: () => void;
}

const Ctx = createContext<AppState | null>(null);

export function AppProvider({ children, initialRange = "30d" }: { children: ReactNode; initialRange?: RangeKey }) {
  const [selectedRange, setSelected] = useState<RangeKey>(initialRange);
  const [range, setShown] = useState<RangeKey>(initialRange);
  const [simulateError, setSimulateError] = useState(false);
  const [slowLoading, setSlowLoading] = useState(false);
  const [insightState, setInsights] = useState<Record<string, "planned" | "dismissed">>({});
  const [contacted, setContacted] = useState<Set<string>>(new Set());
  const [recommendationOverrides, setRecommendationOverrides] = useState<RecommendationOverrides>({});
  const [scoreWeights, setScoreWeights] = useState<ScoreWeights>(DEFAULT_SCORE_WEIGHTS);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const setRange = useCallback(
    (next: RangeKey) => {
      setSelected(next);
      clearTimeout(timer.current);
      // A short "refresh" so the held-previous-render state is visible, as a real fetch would be.
      timer.current = setTimeout(() => setShown(next), slowLoading ? 1600 : 280);
    },
    [slowLoading],
  );
  useEffect(() => () => clearTimeout(timer.current), []);

  const value = useMemo<AppState>(
    () => ({
      range,
      selectedRange,
      setRange,
      refreshing: range !== selectedRange,
      simulateError,
      setSimulateError,
      slowLoading,
      setSlowLoading,
      insightState,
      setInsightState: (id, state) =>
        setInsights((prev) => {
          const next = { ...prev };
          if (state) next[id] = state;
          else delete next[id];
          return next;
        }),
      contacted,
      markContacted: (id) => setContacted((prev) => new Set(prev).add(id)),
      recommendationOverrides,
      updateRecommendation: (id, patch) =>
        setRecommendationOverrides((prev) => ({ ...prev, [id]: { ...prev[id], ...patch } })),
      scoreWeights,
      setScoreWeights,
      resetDemo: () => {
        setInsights({});
        setContacted(new Set());
        setRecommendationOverrides({});
        setScoreWeights(DEFAULT_SCORE_WEIGHTS);
        setSimulateError(false);
        setSlowLoading(false);
        setRange("30d");
      },
    }),
    [range, selectedRange, setRange, simulateError, slowLoading, insightState, contacted, recommendationOverrides, scoreWeights],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp(): AppState {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useApp needs AppProvider");
  return ctx;
}
