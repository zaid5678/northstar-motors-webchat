import { type ReactNode, useState } from "react";
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { Point } from "../data/metrics";
import { Icon } from "./Icon";
import { Card, Segmented } from "./ui";

export const COLORS = {
  current: "var(--series-1)",
  previous: "var(--series-prev)",
  ramp250: "var(--ramp-250)",
  ramp550: "var(--ramp-550)",
};
const AXIS = { fontSize: 12, fill: "#5f5f5f" };

interface TooltipRow {
  name: string;
  value: string;
  color: string;
  box?: boolean;
}

function TooltipBox({ title, rows }: { title: string; rows: TooltipRow[] }) {
  return (
    <div className="chart-tooltip">
      <div className="tt-title">{title}</div>
      {rows.map((r) => (
        <div className="tt-row" key={r.name}>
          <span className={`tt-key ${r.box ? "box" : ""}`} style={{ background: r.color }} />
          <span className="tt-name">{r.name}</span>
          <span className="tt-value">{r.value}</span>
        </div>
      ))}
    </div>
  );
}

/** A chart with its table-view twin. The table is the accessible, hover-free way to read values. */
export function ChartCard({
  title,
  subtitle,
  tools,
  legend,
  headline,
  table,
  children,
  className,
}: {
  title: string;
  subtitle?: ReactNode;
  tools?: ReactNode;
  legend?: ReactNode;
  headline?: ReactNode;
  table: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const [view, setView] = useState<"chart" | "table">("chart");
  return (
    <Card
      title={title}
      subtitle={subtitle}
      className={className}
      tools={
        <>
          {tools}
          <Segmented
            label={`${title}: view`}
            value={view}
            onChange={setView}
            options={[
              { value: "chart", label: "Chart" },
              { value: "table", label: "Table" },
            ]}
          />
        </>
      }
    >
      {headline}
      {view === "chart" ? (
        <>
          {legend && <div style={{ marginBottom: 10 }}>{legend}</div>}
          {children}
        </>
      ) : (
        <div className="table-wrap" style={{ maxHeight: 320, overflowY: "auto" }}>
          {table}
        </div>
      )}
    </Card>
  );
}

export function Legend({ items }: { items: { name: string; color: string; box?: boolean }[] }) {
  return (
    <div className="legend">
      {items.map((i) => (
        <span key={i.name}>
          <span className={`key ${i.box ? "box" : ""}`} style={{ background: i.color }} />
          {i.name}
        </span>
      ))}
    </div>
  );
}

/** Current period as an area, previous period as a grey line, on one axis. */
export function TrendChart({
  points,
  format,
  axisFormat,
  currentName,
  previousName = "Previous period",
  height = 280,
  bars = false,
}: {
  points: Point[];
  format: (n: number) => string;
  axisFormat: (n: number) => string;
  currentName: string;
  previousName?: string;
  height?: number;
  bars?: boolean;
}) {
  const dense = points.length > 20;
  return (
    <div style={{ width: "100%", height }} role="img" aria-label={`${currentName} chart. Use the Table view for exact values.`}>
      <ResponsiveContainer>
        <ComposedChart data={points} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <defs>
            <linearGradient id="area-current" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="#257de0" stopOpacity={0.16} />
              <stop offset="100%" stopColor="#257de0" stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke="#ececec" />
          <XAxis
            dataKey="label"
            tick={AXIS}
            tickLine={false}
            axisLine={{ stroke: "#c2c2c2" }}
            interval={dense ? Math.ceil(points.length / 7) - 1 : 0}
            minTickGap={8}
            tickMargin={8}
          />
          <YAxis tick={AXIS} tickLine={false} axisLine={false} tickFormatter={axisFormat} width={56} allowDecimals={false} />
          <Tooltip
            cursor={bars ? { fill: "rgba(37,125,224,0.06)" } : { stroke: "#9a9a9a", strokeWidth: 1 }}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const p = payload[0].payload as Point;
              return (
                <TooltipBox
                  title={p.span}
                  rows={[
                    { name: currentName, value: format(p.current), color: COLORS.current, box: bars },
                    { name: previousName, value: format(p.previous), color: "#a3a3a3" },
                  ]}
                />
              );
            }}
          />
          {bars ? (
            <Bar dataKey="current" name={currentName} fill={COLORS.current} radius={[4, 4, 0, 0]} maxBarSize={24} />
          ) : (
            <Area
              type="monotone"
              dataKey="current"
              name={currentName}
              stroke={COLORS.current}
              strokeWidth={2}
              fill="url(#area-current)"
              activeDot={{ r: 5, stroke: "#fff", strokeWidth: 2 }}
              dot={false}
            />
          )}
          <Line
            type="monotone"
            dataKey="previous"
            name={previousName}
            stroke="#b5b5b5"
            strokeWidth={2}
            dot={false}
            activeDot={{ r: 4, stroke: "#fff", strokeWidth: 2 }}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

export function TrendTable({ points, format, currentName }: { points: Point[]; format: (n: number) => string; currentName: string }) {
  return (
    <table className="data">
      <thead>
        <tr>
          <th scope="col">Period</th>
          <th scope="col" className="r">{currentName}</th>
          <th scope="col" className="r">Previous period</th>
        </tr>
      </thead>
      <tbody>
        {[...points].reverse().map((p) => (
          <tr key={p.span}>
            <td>{p.span}</td>
            <td className="r num">{format(p.current)}</td>
            <td className="r num">{format(p.previous)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Horizontal bars where the darker part is nested inside the lighter total (e.g. bookings in enquiries). */
export function NestedBars({
  rows,
  outerName,
  innerName,
  height,
}: {
  rows: { name: string; outer: number; inner: number }[];
  outerName: string;
  innerName: string;
  height?: number;
}) {
  return (
    <div style={{ width: "100%", height: height ?? rows.length * 40 + 30 }} role="img" aria-label={`${outerName} and ${innerName} by category. Use the Table view for exact values.`}>
      <ResponsiveContainer>
        <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 16, bottom: 0, left: 0 }} barGap={-18} barCategoryGap={12}>
          <CartesianGrid horizontal={false} stroke="#ececec" />
          <XAxis type="number" tick={AXIS} tickLine={false} axisLine={false} allowDecimals={false} />
          <YAxis type="category" dataKey="name" tick={AXIS} tickLine={false} axisLine={false} width={150} />
          <Tooltip
            cursor={{ fill: "rgba(37,125,224,0.06)" }}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const r = payload[0].payload as { name: string; outer: number; inner: number };
              return (
                <TooltipBox
                  title={r.name}
                  rows={[
                    { name: innerName, value: String(r.inner), color: COLORS.ramp550, box: true },
                    { name: outerName, value: String(r.outer), color: COLORS.ramp250, box: true },
                    { name: "Conversion", value: r.outer ? `${Math.round((r.inner / r.outer) * 100)}%` : "–", color: "transparent" },
                  ]}
                />
              );
            }}
          />
          <Bar dataKey="outer" name={outerName} fill={COLORS.ramp250} radius={[0, 4, 4, 0]} barSize={18} />
          <Bar dataKey="inner" name={innerName} fill={COLORS.ramp550} radius={[0, 4, 4, 0]} barSize={18} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function Sparkline({ values, label }: { values: number[]; label: string }) {
  if (values.length < 2) return null;
  const w = 84;
  const h = 28;
  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);
  const x = (i: number) => (i / (values.length - 1)) * (w - 4) + 2;
  const y = (v: number) => h - 3 - ((v - min) / (max - min || 1)) * (h - 6);
  const d = values.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");
  const last = values.length - 1;
  return (
    <svg className="kpi-spark" width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-label={label} role="img">
      <path d={d} fill="none" stroke="#b9c9de" strokeWidth={1.75} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={x(last)} cy={y(values[last])} r={3} fill="#257de0" stroke="#fff" strokeWidth={1.5} />
    </svg>
  );
}

export function ViewHint() {
  return (
    <span className="note" style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
      <Icon name="table" size={13} /> Table view lists every value
    </span>
  );
}
