import { navigate, useApp } from "../app-state";
import { Icon } from "../components/Icon";
import { DataTable, Funnel, KpiCard } from "../components/blocks";
import { ChartCard, Legend, NestedBars, COLORS } from "../components/charts";
import { Card, Delta } from "../components/ui";
import { gbp, num, pct } from "../data/format";
import { change, funnelFor, rangeOf, servicesFor, summaryFor } from "../data/metrics";
import { PageHead } from "./shared";

export function ServicesPage() {
  const { range } = useApp();
  const { current: c, previous: p } = summaryFor(range);
  const rows = servicesFor(range);
  const byDemand = [...rows].sort((a, b) => b.enquiries - a.enquiries);
  const rate = c.workshopEnquiries ? c.bookings / c.workshopEnquiries : 0;
  const prevRate = p.workshopEnquiries ? p.bookings / p.workshopEnquiries : 0;
  const weakest = [...rows].filter((r) => r.enquiries >= 5).sort((a, b) => a.conversion - b.conversion)[0];

  return (
    <>
      <PageHead title="Service Performance">Which workshop services customers ask about, and how many book.</PageHead>
      <section aria-label="Workshop figures" className="grid grid-kpi four">
        <KpiCard label="Workshop enquiries" value={num(c.workshopEnquiries)} change={change(c.workshopEnquiries, p.workshopEnquiries)} icon="service" onOpen={() => document.getElementById("service-table")?.scrollIntoView({ behavior: "smooth" })} />
        <KpiCard label="Confirmed bookings" value={num(c.bookings)} change={change(c.bookings, p.bookings)} icon="calendar" hint={`${pct(rate)} of enquiries`} onOpen={() => navigate("#/leads?type=workshop&status=Booked")} />
        <KpiCard label="Est. booking value" value={gbp(c.workshopValue)} change={change(c.workshopValue, p.workshopValue)} icon="pound" hint="Estimated, not collected" onOpen={() => document.getElementById("service-table")?.scrollIntoView({ behavior: "smooth" })} />
        <KpiCard label="Avg booking value" value={gbp(c.averageBookingValue, { pence: true })} change={change(c.averageBookingValue, p.averageBookingValue)} icon="receipt" hint={`Booking rate ${pct(rate)} (${pct(prevRate)} before)`} onOpen={() => document.getElementById("service-table")?.scrollIntoView({ behavior: "smooth" })} />
      </section>

      <div className="grid grid-2">
        <ChartCard
          title="Service demand"
          subtitle={weakest ? `${weakest.name} has the lowest booking rate: ${pct(weakest.conversion, 0)} of ${num(weakest.enquiries)} enquiries` : undefined}
          legend={
            <Legend
              items={[
                { name: "Enquiries", color: COLORS.ramp250, box: true },
                { name: "Bookings", color: COLORS.ramp550, box: true },
              ]}
            />
          }
          table={
            <table className="data">
              <thead>
                <tr>
                  <th scope="col">Service</th>
                  <th scope="col" className="r">Enquiries</th>
                  <th scope="col" className="r">Bookings</th>
                </tr>
              </thead>
              <tbody>
                {byDemand.map((r) => (
                  <tr key={r.id}>
                    <td>{r.name}</td>
                    <td className="r num">{num(r.enquiries)}</td>
                    <td className="r num">{num(r.bookings)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          }
        >
          <NestedBars rows={byDemand.map((r) => ({ name: r.name, outer: r.enquiries, inner: r.bookings }))} outerName="Enquiries" innerName="Bookings" />
        </ChartCard>
        <Card title="Workshop funnel" subtitle="From first question to confirmed booking">
          <Funnel steps={funnelFor(range, "workshop")} />
        </Card>
      </div>

      <Card title="Services in detail" subtitle={`${rangeOf(range).label}. Click a column to sort.`} id="service-table">
        <DataTable
          caption="Workshop services"
          rows={rows}
          rowKey={(r) => r.id}
          initialSort={{ key: "enquiries", dir: "desc" }}
          columns={[
            { key: "name", header: "Service", render: (r) => <span className="cell-main">{r.name}</span>, sort: (r) => r.name },
            { key: "enquiries", header: "Enquiries", align: "right", render: (r) => num(r.enquiries), sort: (r) => r.enquiries },
            {
              key: "trend",
              header: "vs previous",
              align: "right",
              render: (r) => <Delta value={change(r.enquiries, r.previousEnquiries)} />,
              sort: (r) => change(r.enquiries, r.previousEnquiries) ?? 0,
            },
            { key: "bookings", header: "Bookings", align: "right", render: (r) => num(r.bookings), sort: (r) => r.bookings },
            {
              key: "conversion",
              header: "Conversion",
              align: "right",
              render: (r) => (
                <span className="bar-cell">
                  {r.conversion < rate * 0.7 && (
                    <span style={{ color: "var(--critical-ink)", display: "inline-flex" }} title="Well below the workshop average">
                      <Icon name="alert" size={13} label="Well below the workshop average" />
                    </span>
                  )}
                  {pct(r.conversion, 0)}
                  <span className="mini-bar" aria-hidden="true">
                    <span style={{ width: `${r.conversion * 100}%`, background: r.conversion < rate * 0.7 ? "var(--critical)" : undefined }} />
                  </span>
                </span>
              ),
              sort: (r) => r.conversion,
            },
            { key: "value", header: "Est. value", align: "right", render: (r) => gbp(r.value), sort: (r) => r.value },
          ]}
        />
      </Card>
    </>
  );
}
