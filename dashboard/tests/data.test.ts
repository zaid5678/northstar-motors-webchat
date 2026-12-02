import { describe, expect, it } from "vitest";
import { CONVERSATIONS, SERVICES } from "../src/data/demo";
import { insights } from "../src/data/insights";
import {
  GRANULARITIES,
  LEAD_STATUSES,
  METRICS,
  RANGES,
  WON,
  carsFor,
  chatbotFor,
  funnelFor,
  leadKindsFor,
  leadsIn,
  seriesFor,
  servicesFor,
  summaryFor,
  unansweredFor,
} from "../src/data/metrics";

describe("the last 30 days match the headline figures", () => {
  const { current, previous } = summaryFor("30d");

  it("has the KPI values every page is built on", () => {
    expect(current.enquiries).toBe(412);
    expect(current.salesEnquiries).toBe(248);
    expect(current.workshopEnquiries).toBe(164);
    expect(current.leadsSent).toBe(96);
    expect(current.bookings).toBe(86);
    expect(current.workshopValue).toBe(12_450);
    expect(current.averageBookingValue.toFixed(2)).toBe("144.77");
    expect((current.conversionRate * 100).toFixed(1)).toBe("44.2");
    expect(current.lost).toBe(116);
    expect(current.handovers).toBe(23);
    expect(current.conversations).toBe(530);
  });

  it("compares against a smaller previous period", () => {
    expect(previous.enquiries).toBe(370);
    expect(previous.bookings).toBe(73);
    expect(previous.leadsSent).toBe(79);
    expect(current.workshopValue).toBeGreaterThan(previous.workshopValue);
  });

  it("has the funnels from the plan", () => {
    expect(funnelFor("30d", "sales").map((s) => s.count)).toEqual([248, 211, 158, 121, 96]);
    expect(funnelFor("30d", "workshop").map((s) => s.count)).toEqual([164, 140, 118, 104, 94, 86]);
  });

  it("has service figures that add up to the KPIs", () => {
    const rows = servicesFor("30d");
    expect(rows.find((r) => r.id === "mot")).toMatchObject({ enquiries: 42, bookings: 11 });
    expect(rows.reduce((a, r) => a + r.enquiries, 0)).toBe(current.workshopEnquiries);
    expect(rows.reduce((a, r) => a + r.bookings, 0)).toBe(current.bookings);
    expect(rows.reduce((a, r) => a + r.value, 0)).toBe(current.workshopValue);
    expect(rows).toHaveLength(SERVICES.length);
  });

  it("has lead statuses that add up to leads and lost opportunities", () => {
    const leads = leadsIn("30d");
    const count = (s: string) => leads.filter((l) => l.status === s).length;
    expect(count("Booked")).toBe(86);
    expect(count("Lead sent")).toBe(96);
    expect(leads.filter((l) => !WON.includes(l.status))).toHaveLength(current.lost);
    expect(LEAD_STATUSES.reduce((a, s) => a + count(s), 0)).toBe(leads.length);
  });

  it("puts the pipeline in sales leads by kind and by car", () => {
    const kinds = leadKindsFor("30d");
    expect(kinds.reduce((a, k) => a + k.count, 0)).toBe(96);
    expect(kinds.reduce((a, k) => a + k.value, 0)).toBe(current.pipelineValue);
    expect(carsFor("30d").reduce((a, c) => a + c.pipeline, 0)).toBe(current.pipelineValue);
  });

  it("pins the four example customers from the brief", () => {
    const leads = leadsIn("30d");
    const find = (name: string) => leads.find((l) => l.customer === name);
    expect(find("James Wilson")).toMatchObject({ vehicle: "BMW 3 Series 2019", enquiry: "Brake repairs", status: "Quote sent", value: 250 });
    expect(find("Sarah Ahmed")).toMatchObject({ vehicle: "Ford Focus 2017", enquiry: "MOT", status: "Abandoned", value: 55 });
    expect(find("Michael Brown")).toMatchObject({ vehicle: "Audi A4 2020", enquiry: "Full service", status: "Booked", value: 220 });
    expect(find("Emma Taylor")).toMatchObject({ vehicle: "VW Golf 2018", enquiry: "Diagnostics", status: "Awaiting response", value: 120 });
  });

  it("has the unanswered questions from the brief", () => {
    const gaps = unansweredFor("30d");
    expect(gaps[0]).toMatchObject({ question: "Do you offer courtesy cars?", count: 24 });
    const courtesy = gaps[0];
    expect(courtesy.conversion!).toBeLessThan(courtesy.trackConversion!);
  });

  it("uses only fictional contact details", () => {
    for (const c of CONVERSATIONS) {
      expect(c.customer.email.endsWith("@example.com")).toBe(true);
      expect(c.customer.phone.startsWith("07700 900")).toBe(true);
    }
  });
});

describe("every range and granularity agrees with itself", () => {
  for (const range of RANGES) {
    for (const g of GRANULARITIES[range.key]) {
      it(`${range.label}, ${g}: chart buckets sum to the KPIs`, () => {
        const { current, previous } = summaryFor(range.key);
        const sum = (m: (typeof METRICS)[keyof typeof METRICS]) => {
          const points = seriesFor(range.key, g, m);
          return [points.reduce((a, p) => a + p.current, 0), points.reduce((a, p) => a + p.previous, 0)];
        };
        expect(sum(METRICS.workshopValue)).toEqual([current.workshopValue, previous.workshopValue]);
        expect(sum(METRICS.bookings)).toEqual([current.bookings, previous.bookings]);
        expect(sum(METRICS.leadsSent)).toEqual([current.leadsSent, previous.leadsSent]);
      });
    }
    it(`${range.label}: funnels start at the enquiry counts`, () => {
      const { current } = summaryFor(range.key);
      expect(funnelFor(range.key, "sales")[0].count).toBe(current.salesEnquiries);
      expect(funnelFor(range.key, "workshop")[0].count).toBe(current.workshopEnquiries);
      expect(chatbotFor(range.key).conversations).toBe(current.conversations);
    });
  }
});

describe("insights quote the same numbers as the pages", () => {
  const list = insights();
  it("quotes MOT enquiries and bookings", () => {
    const mot = list.find((i) => i.id === "mot")!;
    expect(mot.explanation).toContain("42 customers asked about MOTs");
    expect(mot.explanation).toContain("only 11 booked");
  });
  it("counts quoted leads like the leads table", () => {
    const quoted = leadsIn("30d").filter((l) => l.status === "Quote sent").length;
    expect(list.find((i) => i.id === "recover")!.explanation).toContain(`${quoted} customers saw a workshop price`);
  });
  it("quotes the courtesy car gap", () => {
    expect(list.find((i) => i.id === "courtesy")!.explanation).toContain("went unanswered 24 times");
  });
});
