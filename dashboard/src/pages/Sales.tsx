import { useState } from "react";
import { navigate, useApp } from "../app-state";
import { DataTable, Funnel, KpiCard } from "../components/blocks";
import { ChartCard, COLORS, Legend, TrendChart, TrendTable } from "../components/charts";
import { Card, Segmented } from "../components/ui";
import { gbp, num, pct } from "../data/format";
import { METRICS, carsFor, change, funnelFor, leadKindsFor, rangeOf, seriesFor, summaryFor } from "../data/metrics";
import { GranularityControl, PageHead, useGranularity } from "./shared";

export function SalesPage() {
  const { range } = useApp();
  const { current: c, previous: p } = summaryFor(range);
  const kinds = leadKindsFor(range);
  const testDrives = kinds.find((k) => k.kind === "Test drive request")!.count;
  const salesRate = c.salesEnquiries ? c.leadsSent / c.salesEnquiries : 0;
  const prevSalesRate = p.salesEnquiries ? p.leadsSent / p.salesEnquiries : 0;

  return (
    <>
      <PageHead title="Sales Analytics">How car conversations turn into leads for the sales team, and what they are worth.</PageHead>
      <section aria-label="Sales figures" className="grid grid-kpi four">
        <KpiCard label="Sales leads sent" value={num(c.leadsSent)} change={change(c.leadsSent, p.leadsSent)} icon="leads" hint={`${num(testDrives)} test drive requests`} onOpen={() => navigate("#/leads?type=sales&status=won")} />
        <KpiCard label="Sales pipeline" value={gbp(c.pipelineValue, { compact: true })} change={change(c.pipelineValue, p.pipelineValue)} icon="car" hint="Advertised value, not sales" onOpen={() => document.getElementById("pipeline")?.scrollIntoView({ behavior: "smooth" })} />
        <KpiCard label="Car enquiries" value={num(c.salesEnquiries)} change={change(c.salesEnquiries, p.salesEnquiries)} icon="chat" hint="Conversations about buying a car" onOpen={() => document.getElementById("sales-funnel")?.scrollIntoView({ behavior: "smooth" })} />
        <KpiCard label="Lead conversion" value={pct(salesRate)} change={change(salesRate, prevSalesRate)} icon="percent" hint="Car enquiries that became a lead" onOpen={() => document.getElementById("sales-funnel")?.scrollIntoView({ behavior: "smooth" })} />
      </section>

      <div className="grid grid-2-even">
        <PipelineChart />
        <VolumeChart />
      </div>

      <div className="grid grid-2">
        <Card title="Car sales funnel" subtitle="Where buyers drop out of the conversation" id="sales-funnel">
          <Funnel steps={funnelFor(range, "sales")} />
        </Card>
        <Card title="Leads by type" subtitle="What buyers asked the sales team for">
          <ul className="rank-list">
            {kinds.map((k) => (
              <li key={k.kind}>
                <span>{k.kind}</span>
                <span className="num">
                  <strong>{num(k.count)}</strong> <span className="note">· {gbp(k.value, { compact: true })}</span>
                </span>
                <span className="bar" aria-hidden="true">
                  <span style={{ width: `${c.leadsSent ? (k.count / c.leadsSent) * 100 : 0}%` }} />
                </span>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <Card title="Cars customers asked about" subtitle={`${rangeOf(range).label}. Click a column to sort.`}>
        <DataTable
          caption="Cars customers asked about"
          rows={carsFor(range)}
          rowKey={(r) => r.id}
          initialSort={{ key: "interest", dir: "desc" }}
          columns={[
            { key: "name", header: "Car", render: (r) => <span className="cell-main">{r.name}</span>, sort: (r) => r.name },
            { key: "price", header: "Advertised", align: "right", render: (r) => gbp(r.price), sort: (r) => r.price },
            { key: "interest", header: "Conversations", align: "right", render: (r) => num(r.interest), sort: (r) => r.interest },
            { key: "leads", header: "Leads", align: "right", render: (r) => num(r.leads), sort: (r) => r.leads },
            { key: "td", header: "Test drives", align: "right", render: (r) => num(r.testDrives), sort: (r) => r.testDrives },
            {
              key: "conv",
              header: "Conversion",
              align: "right",
              render: (r) => (
                <span className="bar-cell">
                  {pct(r.conversion, 0)}
                  <span className="mini-bar" aria-hidden="true">
                    <span style={{ width: `${r.conversion * 100}%` }} />
                  </span>
                </span>
              ),
              sort: (r) => r.conversion,
            },
            { key: "pipe", header: "Pipeline", align: "right", render: (r) => gbp(r.pipeline, { compact: true }), sort: (r) => r.pipeline },
          ]}
        />
      </Card>
    </>
  );
}

function PipelineChart() {
  const { range } = useApp();
  const [g, setG] = useGranularity();
  const points = seriesFor(range, g, METRICS.pipelineValue);
  const fmt = (n: number) => gbp(n);
  return (
    <div id="pipeline" style={{ display: "contents" }}>
      <ChartCard
        title="Sales pipeline over time"
        subtitle="Advertised value of cars in leads sent to sales"
        tools={<GranularityControl value={g} onChange={setG} />}
        legend={<Legend items={[{ name: rangeOf(range).label, color: COLORS.current }, { name: "Previous period", color: "#b5b5b5" }]} />}
        table={<TrendTable points={points} format={fmt} currentName="Pipeline added" />}
      >
        <TrendChart points={points} format={fmt} axisFormat={(n) => gbp(n, { compact: true })} currentName="Pipeline added" />
      </ChartCard>
    </div>
  );
}

function VolumeChart() {
  const { range } = useApp();
  const [g, setG] = useGranularity();
  const [metric, setMetric] = useState<"bookings" | "leads">("bookings");
  const points = seriesFor(range, g, metric === "bookings" ? METRICS.bookings : METRICS.leadsSent);
  const name = metric === "bookings" ? "Workshop bookings" : "Sales leads";
  return (
    <ChartCard
      title="Bookings and leads over time"
      subtitle="How many customers the chat converted"
      tools={
        <>
          <Segmented
            label="Volume"
            value={metric}
            onChange={setMetric}
            options={[
              { value: "bookings", label: "Bookings" },
              { value: "leads", label: "Leads" },
            ]}
          />
          <GranularityControl value={g} onChange={setG} />
        </>
      }
      legend={<Legend items={[{ name: name, color: COLORS.current, box: true }, { name: "Previous period", color: "#b5b5b5" }]} />}
      table={<TrendTable points={points} format={num} currentName={name} />}
    >
      <TrendChart points={points} format={num} axisFormat={num} currentName={name} bars />
    </ChartCard>
  );
}
