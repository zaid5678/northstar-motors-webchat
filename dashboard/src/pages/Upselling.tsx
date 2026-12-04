import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "../app-state";
import { DataTable, KpiCard } from "../components/blocks";
import { Sparkline, TrendChart } from "../components/charts";
import { Icon } from "../components/Icon";
import { Card, EmptyState, Toggle } from "../components/ui";
import { gbp, num, pct } from "../data/format";
import {
  aggregateRecommendations,
  filterRecommendations,
  recommendationTrend,
  scoreRecommendations,
  sortRecommendations,
  upsellingSummary,
  type RecommendationMetrics,
  type RecommendationSort,
  type ScoreWeights,
  type UpsellCategory,
} from "../data/upselling";
import { change, rangeOf } from "../data/metrics";
import { PageHead } from "./shared";

const CATEGORIES: UpsellCategory[] = [
  "Maintenance",
  "Tyres",
  "Brakes",
  "Diagnostics",
  "Air conditioning",
  "Battery",
];

function labelOf(row: RecommendationMetrics): string {
  return `${row.originalService} to ${row.recommendedService}`;
}

function RateBadge({ row }: { row: RecommendationMetrics }) {
  if (!row.timesShown) return <span className="badge neutral">No data</span>;
  const tone = row.acceptanceRate >= 0.4 ? "good" : row.acceptanceRate >= 0.25 ? "warning" : "critical";
  const level = row.acceptanceRate >= 0.4 ? "High" : row.acceptanceRate >= 0.25 ? "Moderate" : "Low";
  return <span className={`badge ${tone}`}>{level} · {pct(row.acceptanceRate, 0)}</span>;
}

export function UpsellingPage() {
  const {
    range,
    recommendationOverrides,
    updateRecommendation,
    scoreWeights,
    setScoreWeights,
  } = useApp();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<UpsellCategory | "All">("All");
  const [sort, setSort] = useState<RecommendationSort>("shown");
  const [comparisonIds, setComparisonIds] = useState<string[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const rows = useMemo(
    () => aggregateRecommendations(range, recommendationOverrides),
    [range, recommendationOverrides],
  );
  const previousRows = useMemo(
    () => aggregateRecommendations(range, recommendationOverrides, true),
    [range, recommendationOverrides],
  );
  const summary = upsellingSummary(rows);
  const previous = upsellingSummary(previousRows);
  const filtered = sortRecommendations(filterRecommendations(rows, { query, category }), sort);
  const compared = rows.filter((row) => comparisonIds.includes(row.id));
  const selected = rows.find((row) => row.id === selectedId) ?? null;
  const closeDetails = useCallback(() => setSelectedId(null), []);

  const toggleComparison = (id: string) => {
    setComparisonIds((current) => {
      if (current.includes(id)) return current.filter((item) => item !== id);
      return current.length < 2 ? [...current, id] : current;
    });
  };

  const updateInfluence = (key: "acceptance" | "value", amount: number) => {
    const otherKey = key === "acceptance" ? "value" : "acceptance";
    const maximum = Math.max(0, 0.4 - scoreWeights[otherKey]);
    const next = Math.min(Math.max(0, amount), maximum);
    const acceptance = key === "acceptance" ? next : scoreWeights.acceptance;
    const value = key === "value" ? next : scoreWeights.value;
    setScoreWeights({ relevance: 1 - acceptance - value, acceptance, value });
  };

  const columns = [
    {
      key: "compare",
      header: "Compare",
      render: (row: RecommendationMetrics) => (
        <input
          type="checkbox"
          aria-label={`Compare ${labelOf(row)}`}
          checked={comparisonIds.includes(row.id)}
          disabled={!comparisonIds.includes(row.id) && comparisonIds.length === 2}
          onChange={() => toggleComparison(row.id)}
        />
      ),
    },
    {
      key: "recommendation",
      header: "Recommendation",
      render: (row: RecommendationMetrics) => (
        <button
          type="button"
          className="link-btn"
          aria-label={`View ${labelOf(row)} details`}
          onClick={() => setSelectedId(row.id)}
        >
          <span className="cell-main">{labelOf(row)}</span>
        </button>
      ),
    },
    { key: "category", header: "Category", render: (row: RecommendationMetrics) => row.category },
    { key: "offer", header: "Additional service", render: (row: RecommendationMetrics) => row.recommendedService },
    { key: "shown", header: "Shown", align: "right" as const, render: (row: RecommendationMetrics) => num(row.timesShown) },
    { key: "accepted", header: "Accepted", align: "right" as const, render: (row: RecommendationMetrics) => num(row.timesAccepted) },
    { key: "declined", header: "Declined", align: "right" as const, render: (row: RecommendationMetrics) => num(row.timesDeclined) },
    { key: "rate", header: "Acceptance rate", render: (row: RecommendationMetrics) => <RateBadge row={row} /> },
    {
      key: "value",
      header: "Potential value",
      align: "right" as const,
      render: (row: RecommendationMetrics) => gbp(row.estimatedAdditionalValue, { compact: true }),
    },
    {
      key: "trend",
      header: "8-week trend",
      render: (row: RecommendationMetrics) => (
        <Sparkline values={row.weeklyAcceptance} label={`${labelOf(row)} weekly acceptance trend`} />
      ),
    },
    {
      key: "enabled",
      header: "Status",
      render: (row: RecommendationMetrics) => (
        <div className="upsell-status">
          <span className={`badge ${row.enabled ? "good" : "neutral"}`}>{row.enabled ? "Enabled" : "Disabled"}</span>
          <Toggle
            label={`Enable ${labelOf(row)}`}
            checked={row.enabled}
            onChange={(enabled) => updateRecommendation(row.id, { enabled })}
          />
        </div>
      ),
    },
  ];

  const measurable = rows.filter((row) => row.timesShown > 0);
  const rankedByRate = [...measurable].sort((a, b) => b.acceptanceRate - a.acceptanceRate);
  const best = rankedByRate[0];
  const weakest = rankedByRate[rankedByRate.length - 1];
  const highestValue = [...rows].sort((a, b) => b.estimatedAdditionalValue - a.estimatedAdditionalValue)[0];

  return (
    <>
      <PageHead title="Upselling Performance">
        Which optional recommendations customers accept, and where the service-advisor approach could improve.
      </PageHead>

      <div className="upsell-demo-note" role="note">
        <Icon name="alert" size={16} />
        <span>
          <strong>Illustrative demo data.</strong> Events and conversations are fictional. Accepted recommendations are not
          necessarily added to a booking or completed; estimated value is not revenue. This page does not change the live chatbot.
        </span>
      </div>

      <section aria-label="Upselling figures" className="grid grid-kpi four">
        <KpiCard
          label="Recommendations shown"
          value={num(summary.shown)}
          change={change(summary.shown, previous.shown)}
          icon="chart"
          hint={`Last ${rangeOf(range).short}`}
          onOpen={() => document.getElementById("recommendations")?.scrollIntoView({ behavior: "smooth" })}
        />
        <KpiCard
          label="Accepted"
          value={num(summary.accepted)}
          change={change(summary.accepted, previous.accepted)}
          icon="check"
          hint="Customer accepted the extra"
          onOpen={() => document.getElementById("recommendations")?.scrollIntoView({ behavior: "smooth" })}
        />
        <KpiCard
          label="Declined"
          value={num(summary.declined)}
          change={change(summary.declined, previous.declined)}
          upIsGood={false}
          icon="close"
          hint="Explicit customer declines"
          onOpen={() => document.getElementById("recommendations")?.scrollIntoView({ behavior: "smooth" })}
        />
        <KpiCard
          label="Acceptance rate"
          value={pct(summary.acceptanceRate)}
          change={change(summary.acceptanceRate, previous.acceptanceRate)}
          icon="percent"
          hint="Accepted ÷ shown"
          onOpen={() => document.getElementById("recommendations")?.scrollIntoView({ behavior: "smooth" })}
        />
      </section>
      <section aria-label="Estimated additional value" className="grid grid-kpi">
        <KpiCard
          label="Estimated additional booking value"
          value={gbp(summary.estimatedAdditionalValue, { compact: true })}
          change={change(summary.estimatedAdditionalValue, previous.estimatedAdditionalValue)}
          icon="pound"
          hint="Estimate based on accepted extras, not completed work"
          onOpen={() => document.getElementById("recommendations")?.scrollIntoView({ behavior: "smooth" })}
        />
      </section>

      <Card
        title="Recommendation performance"
        subtitle="Compare displayed, accepted and declined recommendations. Select any row for its history and settings."
        id="recommendations"
      >
        <div className="upsell-filters">
          <label className="search">
            <Icon name="search" size={16} />
            <span className="sr-only">Search recommendations</span>
            <input
              aria-label="Search recommendations"
              type="search"
              placeholder="Search enquiry or extra"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          <label className="upsell-select">
            <span>Service category</span>
            <select
              aria-label="Filter recommendations by service category"
              value={category}
              onChange={(event) => setCategory(event.target.value as UpsellCategory | "All")}
            >
              <option value="All">All categories</option>
              {CATEGORIES.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
          <label className="upsell-select">
            <span>Sort by</span>
            <select
              aria-label="Sort recommendations"
              value={sort}
              onChange={(event) => setSort(event.target.value as RecommendationSort)}
            >
              <option value="shown">Most shown</option>
              <option value="acceptance-high">Highest acceptance rate</option>
              <option value="acceptance-low">Lowest acceptance rate</option>
              <option value="value">Highest potential value</option>
            </select>
          </label>
          <span className="note">{num(filtered.length)} recommendations</span>
        </div>
        {filtered.length ? (
          <DataTable
            caption="Recommendation performance"
            rows={filtered}
            rowKey={(row) => row.id}
            initialSort={undefined}
            columns={columns}
          />
        ) : (
          <EmptyState title="No recommendations match">Try another search or service category.</EmptyState>
        )}
      </Card>

      {compared.length === 2 && (
        <Comparison rows={compared} onClear={() => setComparisonIds([])} />
      )}

      <div className="grid grid-2-even">
        <Card title="Best performing" subtitle="Highest acceptance rate in the selected period">
          {best ? (
            <div className="upsell-insight">
              <RateBadge row={best} />
              <p>
                <strong>{labelOf(best)}</strong> has the highest acceptance rate at {pct(best.acceptanceRate, 0)}
                {" "}({num(best.timesAccepted)} of {num(best.timesShown)} shown). Consider prioritising this relevant pairing.
              </p>
            </div>
          ) : <EmptyState title="No response data yet" />}
        </Card>
        <Card title="Improvement opportunity" subtitle="Lowest acceptance among recommendations with response data">
          {weakest ? (
            <div className="upsell-insight">
              <RateBadge row={weakest} />
              <p>
                <strong>{labelOf(weakest)}</strong> is accepted {pct(weakest.acceptanceRate, 0)} of the time.
                Review its wording, timing, price and relevance before increasing its priority.
              </p>
              <button type="button" className="link-btn" onClick={() => setSelectedId(weakest.id)}>
                Review recommendation <Icon name="chevronRight" size={14} />
              </button>
            </div>
          ) : <EmptyState title="No response data yet" />}
        </Card>
        <Card title="Highest potential value" subtitle="Estimated value from accepted recommendations, not completed work">
          {highestValue?.estimatedAdditionalValue ? (
            <div className="upsell-insight">
              <span className="badge info">{gbp(highestValue.estimatedAdditionalValue, { compact: true })} estimated</span>
              <p><strong>{labelOf(highestValue)}</strong> has the highest estimated additional value for this period.</p>
            </div>
          ) : <EmptyState title="No estimated value yet" />}
        </Card>
        <Card title="Improvement checklist" subtitle="Use the data as a prompt for review, not an automatic instruction">
          <ul className="upsell-checklist">
            <li>Explain the customer benefit in plain language.</li>
            <li>Present the extra at a point that fits the enquiry.</li>
            <li>Check the indicative price and that the pairing is relevant.</li>
            <li>Keep every extra optional and respect a decline.</li>
          </ul>
        </Card>
      </div>

      <ScoringPreview
        rows={rows}
        weights={scoreWeights}
        onChange={updateInfluence}
      />

      {selected && (
        <RecommendationPanel
          recommendation={selected}
          rangeLabel={rangeOf(range).label}
          onClose={closeDetails}
          onUpdate={updateRecommendation}
        />
      )}
    </>
  );
}

function Comparison({ rows, onClear }: { rows: RecommendationMetrics[]; onClear: () => void }) {
  return (
    <Card title="Recommendation comparison" subtitle="Two optional pairings, compared on the same demo period.">
      <div className="upsell-comparison">
        {rows.map((row) => (
          <article className="upsell-compare-card" key={row.id}>
            <h4>{labelOf(row)}</h4>
            <div className="upsell-compare-value">
              <span>Acceptance rate</span>
              <strong>{row.timesShown ? pct(row.acceptanceRate, 0) : "No data"}</strong>
            </div>
            <div className="upsell-compare-bar" aria-hidden="true">
              <span style={{ width: `${row.acceptanceRate * 100}%` }} />
            </div>
            <dl className="upsell-compare-stats">
              <div><dt>Shown</dt><dd>{num(row.timesShown)}</dd></div>
              <div><dt>Accepted</dt><dd>{num(row.timesAccepted)}</dd></div>
              <div><dt>Potential value</dt><dd>{gbp(row.estimatedAdditionalValue, { compact: true })}</dd></div>
            </dl>
          </article>
        ))}
        <button type="button" className="btn btn-ghost" onClick={onClear}>Clear comparison</button>
      </div>
    </Card>
  );
}

function ScoringPreview({
  rows,
  weights,
  onChange,
}: {
  rows: RecommendationMetrics[];
  weights: ScoreWeights;
  onChange: (key: "acceptance" | "value", amount: number) => void;
}) {
  const scored = scoreRecommendations(rows, weights)
    .filter((row) => row.enabled)
    .sort((a, b) => b.previewScore - a.previewScore || b.baselineScore - a.baselineScore);
  const maxAcceptance = Math.max(0, 0.4 - weights.value);
  const maxValue = Math.max(0, 0.4 - weights.acceptance);

  return (
    <Card
      title="Performance-informed scoring preview"
      subtitle="A transparent prototype score. Relevance remains the largest weight; this preview does not select offers in the live chatbot."
    >
      <div className="upsell-weight-controls">
        <label>
          <span>Historical acceptance influence: {pct(weights.acceptance, 0)}</span>
          <input
            aria-label="Historical acceptance influence"
            type="range"
            min="0"
            max={Math.min(0.25, maxAcceptance)}
            step="0.05"
            value={weights.acceptance}
            onChange={(event) => onChange("acceptance", Number(event.target.value))}
          />
        </label>
        <label>
          <span>Estimated value influence: {pct(weights.value, 0)}</span>
          <input
            aria-label="Estimated value influence"
            type="range"
            min="0"
            max={Math.min(0.25, maxValue)}
            step="0.05"
            value={weights.value}
            onChange={(event) => onChange("value", Number(event.target.value))}
          />
        </label>
        <p className="note">
          Relevance weight: {pct(weights.relevance, 0)}. Demo score uses relevance, acceptance history and indicative value;
          the current rule-based chatbot remains the baseline.
        </p>
      </div>
      <div className="table-wrap">
        <table className="data">
          <caption className="sr-only">Performance-informed recommendation ranking</caption>
          <thead>
            <tr>
              <th scope="col">Recommendation</th>
              <th scope="col" className="r">Baseline (relevance × priority)</th>
              <th scope="col" className="r">Preview score</th>
              <th scope="col" className="r">Acceptance</th>
              <th scope="col">Current engine</th>
            </tr>
          </thead>
          <tbody>
            {scored.slice(0, 5).map((row) => (
              <tr key={row.id}>
                <td>{labelOf(row)}</td>
                <td className="r num">{row.baseline ? row.baselineScore.toFixed(2) : "—"}</td>
                <td className="r num">{row.previewScore.toFixed(1)}</td>
                <td className="r num">{row.timesShown ? pct(row.acceptanceRate, 0) : "No data"}</td>
                <td>{row.baseline ? "Rule-based pairing" : "Demo candidate only"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function RecommendationPanel({
  recommendation,
  rangeLabel,
  onClose,
  onUpdate,
}: {
  recommendation: RecommendationMetrics;
  rangeLabel: string;
  onClose: () => void;
  onUpdate: (id: string, patch: { recommendationText?: string; priority?: number; enabled?: boolean }) => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const opener = useRef<Element | null>(null);
  const [wording, setWording] = useState(recommendation.recommendationText);
  const [priority, setPriority] = useState(String(recommendation.priority));
  const [saved, setSaved] = useState(false);
  const points = recommendationTrend(recommendation.id);

  useEffect(() => {
    opener.current = document.activeElement;
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      (opener.current as HTMLElement | null)?.focus?.();
    };
  }, [onClose]);

  useEffect(() => {
    setWording(recommendation.recommendationText);
    setPriority(String(recommendation.priority));
    setSaved(false);
  }, [recommendation.id]);

  const acceptToggle = (enabled: boolean) => {
    onUpdate(recommendation.id, { enabled });
  };
  const save = () => {
    onUpdate(recommendation.id, { recommendationText: wording.trim(), priority: Number(priority) });
    setSaved(true);
  };

  return (
    <>
      <div className="scrim" onClick={onClose} />
      <aside className="panel" role="dialog" aria-modal="true" aria-labelledby="recommendation-title">
        <div className="panel-head">
          <div>
            <span className="badge info">{recommendation.category}</span>
            <h2 id="recommendation-title" className="page-title" style={{ fontSize: 20, marginTop: 8 }}>
              {labelOf(recommendation)}
            </h2>
            <p className="card-sub">{rangeLabel} · Illustrative performance</p>
          </div>
          <button ref={closeRef} type="button" className="btn btn-ghost" onClick={onClose} aria-label="Close recommendation details">
            <Icon name="close" />
          </button>
        </div>
        <div className="panel-body">
          <dl className="facts">
            <div><dt>Original enquiry</dt><dd>{recommendation.originalService}</dd></div>
            <div><dt>Additional service</dt><dd>{recommendation.recommendedService}</dd></div>
            <div><dt>Times shown</dt><dd>{num(recommendation.timesShown)}</dd></div>
            <div><dt>Accepted</dt><dd>{num(recommendation.timesAccepted)}</dd></div>
            <div><dt>Declined</dt><dd>{num(recommendation.timesDeclined)}</dd></div>
            <div><dt>Acceptance rate</dt><dd>{recommendation.timesShown ? pct(recommendation.acceptanceRate, 0) : "No data yet"}</dd></div>
            <div><dt>Estimated additional value</dt><dd>{gbp(recommendation.estimatedAdditionalValue)}</dd></div>
            <div><dt>Estimated value per acceptance</dt><dd>{gbp(recommendation.estimatedValuePerAcceptance)}</dd></div>
          </dl>

          <ChartCard
            title="Acceptance by week"
            subtitle="Eight recent weeks; accepted ÷ shown. Earlier week shown as a comparison line."
            currentName="Acceptance rate"
            previousName="Previous week"
            format={(value) => pct(value, 0)}
            axisFormat={(value) => pct(value, 0)}
            points={points}
          />

          <section aria-labelledby="example-title">
            <h3 className="section-label" id="example-title">Example chatbot conversation</h3>
            <div className="transcript upsell-example" role="log" aria-label="Fictional recommendation conversation">
              <p><strong>Customer:</strong> {recommendation.example.customer}</p>
              <p><strong>Chatbot:</strong> {recommendation.example.assistant}</p>
              <p><strong>Customer:</strong> {recommendation.example.response}</p>
            </div>
            <p className="note">Fictional example. An accepted extra is not a confirmed or completed service.</p>
          </section>

          <section aria-labelledby="edit-recommendation-title">
            <h3 className="section-label" id="edit-recommendation-title">Recommendation settings</h3>
            <div className="settings-row">
              <div>
                <strong>Enable recommendation</strong>
                <p>Session-only setting; does not change the live chatbot.</p>
              </div>
              <Toggle
                label={`Enable ${labelOf(recommendation)}`}
                checked={recommendation.enabled}
                onChange={acceptToggle}
              />
            </div>
            <label className="upsell-edit-field">
              <span>Priority</span>
              <select aria-label="Priority" value={priority} onChange={(event) => setPriority(event.target.value)}>
                {[1, 2, 3, 4, 5].map((value) => <option key={value} value={value}>{value}</option>)}
              </select>
            </label>
            <label className="upsell-edit-field">
              <span>Recommendation wording</span>
              <textarea
                aria-label="Recommendation wording"
                rows={4}
                maxLength={300}
                value={wording}
                onChange={(event) => {
                  setWording(event.target.value);
                  setSaved(false);
                }}
              />
            </label>
            <div className="upsell-save-row">
              <button type="button" className="btn btn-primary" onClick={save} disabled={!wording.trim()}>
                Save changes
              </button>
              {saved && <span className="note" role="status">Saved for this demo session.</span>}
            </div>
          </section>
        </div>
      </aside>
    </>
  );
}

function ChartCard({
  title,
  subtitle,
  currentName,
  previousName,
  format,
  axisFormat,
  points,
}: {
  title: string;
  subtitle: string;
  currentName: string;
  previousName: string;
  format: (value: number) => string;
  axisFormat: (value: number) => string;
  points: ReturnType<typeof recommendationTrend>;
}) {
  const table = (
    <table className="data">
      <caption className="sr-only">{title} values</caption>
      <thead>
        <tr><th scope="col">Week</th><th scope="col" className="r">Shown</th><th scope="col" className="r">Accepted</th><th scope="col" className="r">Acceptance rate</th></tr>
      </thead>
      <tbody>
        {points.map((point) => (
          <tr key={point.span}>
            <td>{point.span}</td>
            <td className="r num">{num(point.shown)}</td>
            <td className="r num">{num(point.accepted)}</td>
            <td className="r num">{point.shown ? pct(point.current, 0) : "No data"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
  return (
    <Card title={title} subtitle={subtitle}>
      <div className="upsell-chart">
        <TrendChart points={points} format={format} axisFormat={axisFormat} currentName={currentName} previousName={previousName} height={220} />
      </div>
      <details className="upsell-history">
        <summary>View weekly figures</summary>
        <div className="table-wrap">{table}</div>
      </details>
    </Card>
  );
}
