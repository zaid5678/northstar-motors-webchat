import { type ReactNode, useId } from "react";
import { signedPct } from "../data/format";
import type { LeadStatus } from "../data/metrics";
import type { Priority } from "../data/insights";
import { Icon, type IconName } from "./Icon";

export function Card({
  title,
  subtitle,
  tools,
  children,
  className = "",
  id,
}: {
  title?: ReactNode;
  subtitle?: ReactNode;
  tools?: ReactNode;
  children: ReactNode;
  className?: string;
  id?: string;
}) {
  const headingId = useId();
  return (
    <section className={`card ${className}`} aria-labelledby={title ? headingId : undefined} id={id}>
      {(title || tools) && (
        <div className="card-head">
          <div>
            {title && (
              <h3 className="card-title" id={headingId}>
                {title}
              </h3>
            )}
            {subtitle && <p className="card-sub">{subtitle}</p>}
          </div>
          {tools && <div className="card-tools">{tools}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string; disabled?: boolean; title?: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          disabled={o.disabled}
          title={o.title}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** A signed change. `upIsGood` says which direction earns the green. */
export function Delta({ value, upIsGood = true, suffix }: { value: number | null; upIsGood?: boolean; suffix?: string }) {
  if (value === null || Math.abs(value) < 0.0005) {
    return <span className="delta flat">{value === null ? "New" : "0.0%"}</span>;
  }
  const good = value > 0 === upIsGood;
  return (
    <span className={`delta ${good ? "good" : "bad"}`}>
      <Icon name={value > 0 ? "arrowUp" : "arrowDown"} size={12} />
      {signedPct(value)}
      <span className="sr-only">
        {` ${value > 0 ? "up" : "down"} ${suffix ?? "vs previous period"}, ${good ? "an improvement" : "a decline"}`}
      </span>
    </span>
  );
}

const STATUS_STYLE: Record<LeadStatus, { tone: string; icon: IconName }> = {
  Booked: { tone: "good", icon: "check" },
  "Lead sent": { tone: "info", icon: "check" },
  "Quote sent": { tone: "neutral", icon: "receipt" },
  "Awaiting response": { tone: "warning", icon: "hourglass" },
  Abandoned: { tone: "critical", icon: "slash" },
};

export function StatusBadge({ status }: { status: LeadStatus }) {
  const s = STATUS_STYLE[status];
  return (
    <span className={`badge ${s.tone}`}>
      <Icon name={s.icon} size={12} />
      {status}
    </span>
  );
}

export function PriorityBadge({ priority }: { priority: Priority }) {
  const icon: IconName = priority === "High" ? "alert" : priority === "Medium" ? "flag" : "dot";
  return (
    <span className={`badge prio-${priority.toLowerCase()}`}>
      <Icon name={icon} size={12} />
      {priority} priority
    </span>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" className="toggle" aria-checked={checked} aria-label={label} onClick={() => onChange(!checked)} />
  );
}

export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="state" role="status">
      <div className="state-icon">
        <Icon name="search" size={20} />
      </div>
      <h3>{title}</h3>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

export function ErrorState({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="state error" role="alert">
      <div className="state-icon">
        <Icon name="alert" size={20} />
      </div>
      <h3>We couldn't load your dashboard</h3>
      <p>The connection to the chat analytics service was interrupted. Your data is safe; try again in a moment.</p>
      <button type="button" className="btn" onClick={onRetry}>
        <Icon name="refresh" size={16} /> Try again
      </button>
    </div>
  );
}

export function LoadingState() {
  return (
    <div className="page" aria-busy="true" aria-label="Loading dashboard">
      <div className="grid grid-kpi">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="card">
            <div className="skeleton" style={{ height: 14, width: "55%" }} />
            <div className="skeleton" style={{ height: 30, width: "70%", marginTop: 14 }} />
            <div className="skeleton" style={{ height: 18, width: "40%", marginTop: 14 }} />
          </div>
        ))}
      </div>
      <div className="grid grid-2">
        <div className="card">
          <div className="skeleton" style={{ height: 300 }} />
        </div>
        <div className="card">
          <div className="skeleton" style={{ height: 300 }} />
        </div>
      </div>
    </div>
  );
}
