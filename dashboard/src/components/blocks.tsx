import { type ReactNode, useEffect, useMemo, useState } from "react";
import { num, pct } from "../data/format";
import type { FunnelStep } from "../data/metrics";
import { Sparkline } from "./charts";
import { Icon, type IconName } from "./Icon";
import { Delta } from "./ui";

export function KpiCard({
  label,
  value,
  change,
  upIsGood = true,
  icon,
  warn,
  hint,
  trend,
  onOpen,
}: {
  label: string;
  value: string;
  change: number | null;
  upIsGood?: boolean;
  icon: IconName;
  warn?: boolean;
  hint?: string;
  trend?: number[];
  onOpen?: () => void;
}) {
  return (
    <button type="button" className="card kpi" onClick={onOpen} aria-label={`${label}: ${value}. ${hint ?? ""} Open details.`}>
      <span className="kpi-top">
        {label}
        <span className={`kpi-icon ${warn ? "warn" : ""}`}>
          <Icon name={icon} size={16} />
        </span>
      </span>
      <span className="kpi-value">{value}</span>
      <span className="kpi-foot">
        <span style={{ display: "grid", gap: 4 }}>
          <span>
            <Delta value={change} upIsGood={upIsGood} />
          </span>
          {hint && <span className="kpi-hint">{hint}</span>}
        </span>
        {trend && <Sparkline values={trend} label={`${label} trend`} />}
      </span>
    </button>
  );
}

export interface Column<T> {
  key: string;
  header: string;
  render: (row: T) => ReactNode;
  sort?: (row: T) => number | string;
  align?: "right";
}

/** A sortable table. Click a header to sort; click again to reverse. */
export function DataTable<T>({
  columns,
  rows,
  rowKey,
  initialSort,
  onRowClick,
  caption,
  pageSize,
}: {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  initialSort?: { key: string; dir: "asc" | "desc" };
  onRowClick?: (row: T) => void;
  caption: string;
  /** Sorts every row, then shows one page at a time. */
  pageSize?: number;
}) {
  const [sort, setSort] = useState(initialSort);
  const [page, setPage] = useState(0);
  useEffect(() => setPage(0), [rows, sort]);
  const sorted = useMemo(() => {
    const col = columns.find((c) => c.key === sort?.key);
    if (!col?.sort || !sort) return rows;
    const by = col.sort;
    return [...rows].sort((a, b) => {
      const x = by(a);
      const y = by(b);
      const cmp = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y));
      return sort.dir === "asc" ? cmp : -cmp;
    });
  }, [rows, columns, sort]);

  return (
    <>
      <div className="table-wrap">
        <table className="data">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr>
              {columns.map((c) => {
                const active = sort?.key === c.key;
                return (
                  <th
                    key={c.key}
                    scope="col"
                    className={c.align === "right" ? "r" : undefined}
                    aria-sort={active ? (sort!.dir === "asc" ? "ascending" : "descending") : undefined}
                  >
                    {c.sort ? (
                      <button
                        type="button"
                        onClick={() =>
                          setSort({ key: c.key, dir: active && sort!.dir === "desc" ? "asc" : active ? "desc" : c.align === "right" ? "desc" : "asc" })
                        }
                      >
                        {c.header}
                        <Icon name={active ? (sort!.dir === "asc" ? "arrowUp" : "arrowDown") : "sort"} size={12} />
                      </button>
                    ) : (
                      c.header
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {(pageSize ? sorted.slice(page * pageSize, (page + 1) * pageSize) : sorted).map((row) => (
              <tr
                key={rowKey(row)}
                className={onRowClick ? "clickable" : undefined}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
              >
                {columns.map((c, i) => (
                  <td key={c.key} className={c.align === "right" ? "r num" : undefined}>
                    {i === 0 && onRowClick ? (
                      <button
                        type="button"
                        className="link-btn"
                        style={{ color: "inherit", fontWeight: 500 }}
                        onClick={(e) => {
                          e.stopPropagation();
                          onRowClick(row);
                        }}
                      >
                        {c.render(row)}
                      </button>
                    ) : (
                      c.render(row)
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {pageSize && rows.length > pageSize && (
        <div className="pager">
          <span>
            Showing {num(page * pageSize + 1)}–{num(Math.min((page + 1) * pageSize, rows.length))} of {num(rows.length)}
          </span>
          <span style={{ display: "flex", gap: 8 }}>
            <button type="button" className="btn" disabled={page === 0} onClick={() => setPage(page - 1)}>
              Previous
            </button>
            <button type="button" className="btn" disabled={(page + 1) * pageSize >= rows.length} onClick={() => setPage(page + 1)}>
              Next
            </button>
          </span>
        </div>
      )}
    </>
  );
}

const RAMP = ["var(--ramp-250)", "var(--ramp-350)", "var(--ramp-450)", "var(--ramp-550)", "var(--ramp-650)", "var(--ramp-700)"];

/** Ordered stages on one ordinal blue ramp; the biggest drop-off is called out. */
export function Funnel({ steps }: { steps: FunnelStep[] }) {
  const worst = steps.slice(1).reduce((w, s, i) => (s.dropOff > steps[w].dropOff ? i + 1 : w), 1);
  const ramp = steps.length === 5 ? RAMP.slice(1) : RAMP;
  return (
    <ol className="funnel" style={{ listStyle: "none", margin: 0, padding: 0 }}>
      {steps.map((s, i) => (
        <li key={s.name}>
          {i > 0 && (
            <div className={`funnel-drop ${i === worst ? "worst" : ""}`}>
              <Icon name="arrowDown" size={12} />
              {pct(s.dropOff, 0)} dropped off
              {i === worst && " · biggest drop"}
            </div>
          )}
          <div className="funnel-step" tabIndex={0} aria-label={`${s.name}: ${num(s.count)}, ${pct(s.ofStart, 0)} of everyone who started`}>
            <span className="funnel-name">{s.name}</span>
            <div className="funnel-track">
              <div
                className="funnel-bar"
                style={{ width: `${Math.max(s.ofStart * 100, 6)}%`, background: ramp[i], color: i === 0 ? "#0b0b0b" : "#fff" }}
              >
                {s.ofStart >= 0.2 && pct(s.ofStart, 0)}
              </div>
            </div>
            <span className="funnel-count">{num(s.count)}</span>
          </div>
        </li>
      ))}
    </ol>
  );
}
