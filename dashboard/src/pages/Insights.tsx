import { useState } from "react";
import { useApp } from "../app-state";
import { Icon } from "../components/Icon";
import { Card, EmptyState, PriorityBadge, Segmented } from "../components/ui";
import { gbp, num } from "../data/format";
import { type Insight, type Priority, insights } from "../data/insights";
import { PageHead } from "./shared";

type PriorityFilter = "all" | Priority;
type AreaFilter = "all" | Insight["area"];

export function InsightsPage() {
  const { insightState, setInsightState } = useApp();
  const [priority, setPriority] = useState<PriorityFilter>("all");
  const [area, setArea] = useState<AreaFilter>("all");
  const all = insights();
  const active = all.filter((i) => insightState[i.id] !== "dismissed");
  const dismissed = all.filter((i) => insightState[i.id] === "dismissed");
  const visible = active.filter((i) => (priority === "all" || i.priority === priority) && (area === "all" || i.area === area));
  const total = active.reduce((a, i) => a + i.impactValue, 0);
  const planned = all.filter((i) => insightState[i.id] === "planned").length;

  return (
    <>
      <PageHead title="AI Insights">Opportunities the assistant spotted in the last 30 days of conversations.</PageHead>

      <Card className="hero-insight">
        <div>
          <p className="card-sub" style={{ margin: 0 }}>Illustrative monthly opportunity</p>
          <div className="hero-figure">{gbp(total)}</div>
          <p style={{ margin: "8px 0 0", maxWidth: 520 }}>
            Rough value of acting on the {num(active.length)} open insights. Estimates use simple assumptions on demo data, so treat
            them as a guide to priorities, not a forecast.
          </p>
        </div>
        <div style={{ display: "grid", gap: 6, textAlign: "right" }}>
          <span style={{ fontSize: 28, fontWeight: 600 }}>
            {num(planned)} / {num(all.length)}
          </span>
          <span className="card-sub">insights planned</span>
        </div>
      </Card>

      <div className="filters">
        <Segmented
          label="Priority"
          value={priority}
          onChange={setPriority}
          options={[
            { value: "all", label: "All priorities" },
            { value: "High", label: "High" },
            { value: "Medium", label: "Medium" },
            { value: "Low", label: "Low" },
          ]}
        />
        <Segmented
          label="Area"
          value={area}
          onChange={setArea}
          options={[
            { value: "all", label: "All areas" },
            { value: "Sales", label: "Sales" },
            { value: "Workshop", label: "Workshop" },
            { value: "Chatbot", label: "Chatbot" },
          ]}
        />
      </div>

      {visible.length === 0 ? (
        <Card>
          <EmptyState title="No insights here">Try another priority or area.</EmptyState>
        </Card>
      ) : (
        <div className="grid grid-2-even">
          {visible.map((i) => (
            <InsightCard key={i.id} insight={i} planned={insightState[i.id] === "planned"} onState={(s) => setInsightState(i.id, s)} />
          ))}
        </div>
      )}

      {dismissed.length > 0 && (
        <Card title={`Dismissed (${dismissed.length})`}>
          <ul className="rank-list">
            {dismissed.map((i) => (
              <li key={i.id} style={{ alignItems: "center" }}>
                <span>{i.title}</span>
                <button type="button" className="link-btn" onClick={() => setInsightState(i.id, null)}>
                  Restore
                </button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <p className="note">
        These insights are pre-written examples generated from the fictional demo data. They illustrate what the assistant could
        suggest; they are not analysis of Northstar's real business.
      </p>
    </>
  );
}

function InsightCard({ insight: i, planned, onState }: { insight: Insight; planned: boolean; onState: (s: "planned" | "dismissed" | null) => void }) {
  return (
    <article className={`card insight ${planned ? "done" : ""}`} aria-labelledby={`insight-${i.id}`}>
      <div className="insight-top">
        <PriorityBadge priority={i.priority} />
        <span className="insight-area">Opportunity · {i.area}</span>
        {planned && (
          <span className="badge good" style={{ marginLeft: "auto" }}>
            <Icon name="check" size={12} /> Planned
          </span>
        )}
      </div>
      <h3 id={`insight-${i.id}`}>{i.title}</h3>
      <p>{i.explanation}</p>
      <div className="impact">
        <Icon name="sales" />
        <span>
          <strong>Potential impact: </strong>
          {i.impact}
        </span>
      </div>
      <div className="action">
        <Icon name="bolt" />
        <span>
          <strong>Suggested action: </strong>
          {i.action}
        </span>
      </div>
      <div className="insight-foot">
        <a className="link-btn" href={i.link.href}>
          {i.link.label} <Icon name="chevronRight" size={14} />
        </a>
        <span style={{ display: "flex", gap: 8 }}>
          <button type="button" className="btn btn-ghost" onClick={() => onState("dismissed")}>
            Dismiss
          </button>
          <button type="button" className={`btn ${planned ? "" : "btn-primary"}`} aria-pressed={planned} onClick={() => onState(planned ? null : "planned")}>
            <Icon name={planned ? "close" : "check"} size={16} />
            {planned ? "Unplan" : "Plan this"}
          </button>
        </span>
      </div>
    </article>
  );
}
