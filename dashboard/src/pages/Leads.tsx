import { useEffect, useMemo, useState } from "react";
import { useApp, useRoute } from "../app-state";
import { DataTable } from "../components/blocks";
import { Icon } from "../components/Icon";
import { LeadPanel } from "../components/LeadPanel";
import { Card, EmptyState, StatusBadge } from "../components/ui";
import { BUSINESS } from "../data/demo";
import { date, gbp, num } from "../data/format";
import { LEAD_STATUSES, type Lead, type LeadStatus, WON, leadsIn, rangeOf } from "../data/metrics";
import { PageHead } from "./shared";

type StatusFilter = "all" | "won" | "lost" | LeadStatus;

function readStatus(value: string | null): StatusFilter {
  if (value === "won" || value === "lost") return value;
  return (LEAD_STATUSES as readonly string[]).includes(value ?? "") ? (value as LeadStatus) : "all";
}

export function LeadsPage() {
  const { range, contacted } = useApp();
  const { params } = useRoute();
  const [status, setStatus] = useState<StatusFilter>(readStatus(params.get("status")));
  const [type, setType] = useState(params.get("type") ?? "all");
  const [site, setSite] = useState("all");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<Lead | null>(null);

  // A link such as "#/leads?status=Quote%20sent" sets the filters, even when already on this page.
  useEffect(() => {
    setStatus(readStatus(params.get("status")));
    setType(params.get("type") ?? "all");
  }, [params]);

  const all = useMemo(() => leadsIn(range), [range]);
  const scoped = all.filter((l) => (type === "all" || l.track === type) && (site === "all" || l.conversation.site === site));
  const q = query.trim().toLowerCase();
  const filtered = scoped.filter((l) => {
    const statusOk =
      status === "all" || (status === "won" ? WON.includes(l.status) : status === "lost" ? !WON.includes(l.status) : l.status === status);
    if (!statusOk) return false;
    if (!q) return true;
    return [l.customer, l.vehicle, l.enquiry, l.conversation.customer.email, l.status].some((f) => f.toLowerCase().includes(q));
  });
  const count = (s: StatusFilter) =>
    scoped.filter((l) => (s === "all" ? true : s === "won" ? WON.includes(l.status) : s === "lost" ? !WON.includes(l.status) : l.status === s)).length;
  const lostValue = scoped.filter((l) => !WON.includes(l.status)).reduce((a, l) => a + l.value, 0);

  const chips: { id: StatusFilter; label: string }[] = [
    { id: "all", label: "All" },
    { id: "lost", label: "Needs follow-up" },
    ...LEAD_STATUSES.map((s) => ({ id: s as StatusFilter, label: s })),
  ];

  return (
    <>
      <PageHead title="Leads & Opportunities">
        Everyone who shared what they need in the {rangeOf(range).label.toLowerCase()}. {num(count("lost"))} still need follow-up,
        worth {gbp(lostValue, { compact: true })} in estimated value.
      </PageHead>

      <Card>
        <div className="filters" style={{ marginBottom: 14 }}>
          <div className="search">
            <Icon name="search" size={16} />
            <label className="sr-only" htmlFor="lead-search">
              Search leads
            </label>
            <input
              id="lead-search"
              type="search"
              placeholder="Search name, car, service or email"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <label className="sr-only" htmlFor="lead-type">
            Lead type
          </label>
          <select id="lead-type" className="select" value={type} onChange={(e) => setType(e.target.value)}>
            <option value="all">All types</option>
            <option value="sales">Car sales</option>
            <option value="workshop">Workshop</option>
          </select>
          <label className="sr-only" htmlFor="lead-site">
            Site
          </label>
          <select id="lead-site" className="select" value={site} onChange={(e) => setSite(e.target.value)}>
            <option value="all">All sites</option>
            {BUSINESS.sites.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>
        <div className="chips" role="group" aria-label="Filter by status" style={{ marginBottom: 18 }}>
          {chips.map((c) => (
            <button key={c.id} type="button" className="chip" aria-pressed={status === c.id} onClick={() => setStatus(c.id)}>
              {c.label} <span className="n">{num(count(c.id))}</span>
            </button>
          ))}
        </div>

        <p className="sr-only" aria-live="polite">
          {filtered.length} leads shown
        </p>
        {filtered.length === 0 ? (
          <EmptyState
            title="No leads match"
            action={
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setQuery("");
                  setStatus("all");
                  setType("all");
                  setSite("all");
                }}
              >
                Clear filters
              </button>
            }
          >
            Try a different search, or clear the filters to see every lead.
          </EmptyState>
        ) : (
          <DataTable
            caption="Leads"
            rows={filtered}
            pageSize={20}
            rowKey={(r) => r.id}
            onRowClick={setOpen}
            initialSort={{ key: "date", dir: "desc" }}
            columns={[
              {
                key: "customer",
                header: "Customer",
                render: (r) => (
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                    {r.customer}
                    {contacted.has(r.id) && (
                      <span style={{ color: "var(--good-ink)", display: "inline-flex" }}>
                        <Icon name="check" size={14} label="Contacted" />
                      </span>
                    )}
                  </span>
                ),
                sort: (r) => r.customer,
              },
              { key: "vehicle", header: "Vehicle", render: (r) => r.vehicle, sort: (r) => r.vehicle },
              {
                key: "enquiry",
                header: "Enquiry",
                render: (r) => (
                  <>
                    <div>{r.enquiry}</div>
                    <div className="cell-sub">{r.track === "sales" ? "Car sales" : "Workshop"} · {r.conversation.site}</div>
                  </>
                ),
                sort: (r) => r.enquiry,
              },
              { key: "status", header: "Status", render: (r) => <StatusBadge status={r.status} />, sort: (r) => LEAD_STATUSES.indexOf(r.status) },
              { key: "value", header: "Est. value", align: "right", render: (r) => gbp(r.value), sort: (r) => r.value },
              { key: "date", header: "Enquiry date", render: (r) => date(r.at), sort: (r) => r.at.getTime() },
            ]}
          />
        )}
      </Card>
      {open && <LeadPanel lead={open} onClose={() => setOpen(null)} />}
    </>
  );
}
