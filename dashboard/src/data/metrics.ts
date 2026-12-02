/** Everything the pages show, derived from CONVERSATIONS. Pages never hold their own numbers. */

import {
  CARS,
  CONVERSATIONS,
  type CarId,
  type Conversation,
  GENERAL_TOPICS,
  isConverted,
  LEAD_KIND_LABEL,
  SALES_STAGES,
  SERVICES,
  type ServiceId,
  TODAY,
  UNANSWERED,
  WORKSHOP_STAGES,
  carById,
  serviceById,
} from "./demo";
import { transcript } from "./transcripts";

const DAY_MS = 86_400_000;

export type RangeKey = "7d" | "30d" | "90d" | "12m";
export const RANGES: { key: RangeKey; label: string; short: string; days: number }[] = [
  { key: "7d", label: "Last 7 days", short: "7 days", days: 7 },
  { key: "30d", label: "Last 30 days", short: "30 days", days: 30 },
  { key: "90d", label: "Last 90 days", short: "90 days", days: 90 },
  { key: "12m", label: "Last 12 months", short: "12 months", days: 365 },
];
export const rangeOf = (key: RangeKey) => RANGES.find((r) => r.key === key)!;

export type Granularity = "day" | "week" | "month";
export const GRANULARITY_LABEL: Record<Granularity, string> = { day: "Daily", week: "Weekly", month: "Monthly" };
export const GRANULARITIES: Record<RangeKey, Granularity[]> = {
  "7d": ["day"],
  "30d": ["day", "week"],
  "90d": ["day", "week", "month"],
  "12m": ["week", "month"],
};
export const defaultGranularity = (key: RangeKey): Granularity =>
  key === "12m" ? "month" : key === "90d" ? "week" : "day";

/** Chats in `days` days, starting `offset` days before today. */
export function inWindow(days: number, offset = 0): Conversation[] {
  return CONVERSATIONS.filter((c) => c.day >= offset && c.day < offset + days);
}

// ---------------------------------------------------------------------------------------------
// Leads

export const LEAD_STATUSES = ["Booked", "Lead sent", "Quote sent", "Awaiting response", "Abandoned"] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];
export const WON: readonly LeadStatus[] = ["Booked", "Lead sent"];

/** A lead is a chat that gave enough to follow up: a specific car, or the customer's vehicle. */
export function isLead(c: Conversation): boolean {
  return (c.track === "sales" && c.stage >= 2) || (c.track === "workshop" && c.stage >= 1);
}

export function statusOf(c: Conversation): LeadStatus {
  if (c.track === "workshop") {
    if (c.stage === 5) return "Booked";
    if (c.stage >= 3) return "Quote sent";
    if (c.stage === 2) return "Awaiting response";
    return "Abandoned";
  }
  if (c.stage === 4) return "Lead sent";
  if (c.stage === 3) return "Abandoned";
  return "Awaiting response";
}

/** Workshop: estimated booking value. Sales: the car's advertised price. Never collected revenue. */
export function valueOf(c: Conversation): number {
  if (c.track === "workshop" && c.service) return serviceById(c.service).price;
  if (c.track === "sales" && c.car) return carById(c.car).price;
  return 0;
}

export interface Lead {
  id: string;
  conversation: Conversation;
  customer: string;
  vehicle: string;
  enquiry: string;
  status: LeadStatus;
  value: number;
  at: Date;
  track: "sales" | "workshop";
}

export function enquiryOf(c: Conversation): string {
  if (c.track === "workshop" && c.service) return serviceById(c.service).name;
  if (c.leadKind) return LEAD_KIND_LABEL[c.leadKind];
  if (c.abandonedKind) return `${LEAD_KIND_LABEL[c.abandonedKind]} (not sent)`;
  return "Car availability";
}

export function leadsIn(key: RangeKey): Lead[] {
  return inWindow(rangeOf(key).days)
    .filter(isLead)
    .map((c) => ({
      id: c.id,
      conversation: c,
      customer: c.customer.name,
      vehicle: c.track === "sales" && c.car ? carById(c.car).name : (c.ownVehicle ?? "Not given"),
      enquiry: enquiryOf(c),
      status: statusOf(c),
      value: valueOf(c),
      at: c.at,
      track: c.track as "sales" | "workshop",
    }));
}

// ---------------------------------------------------------------------------------------------
// Summary KPIs

export interface Summary {
  conversations: number;
  enquiries: number;
  salesEnquiries: number;
  workshopEnquiries: number;
  leadsSent: number;
  bookings: number;
  conversions: number;
  conversionRate: number;
  workshopValue: number;
  averageBookingValue: number;
  pipelineValue: number;
  lost: number;
  lostValue: number;
  handovers: number;
  outOfHours: number;
}

export function summarize(list: Conversation[]): Summary {
  const sales = list.filter((c) => c.track === "sales");
  const workshop = list.filter((c) => c.track === "workshop");
  const sent = sales.filter(isConverted);
  const booked = workshop.filter(isConverted);
  const lost = list.filter((c) => isLead(c) && !WON.includes(statusOf(c)));
  const workshopValue = booked.reduce((a, c) => a + valueOf(c), 0);
  const enquiries = sales.length + workshop.length;
  const conversions = sent.length + booked.length;
  return {
    conversations: list.length,
    enquiries,
    salesEnquiries: sales.length,
    workshopEnquiries: workshop.length,
    leadsSent: sent.length,
    bookings: booked.length,
    conversions,
    conversionRate: enquiries ? conversions / enquiries : 0,
    workshopValue,
    averageBookingValue: booked.length ? workshopValue / booked.length : 0,
    pipelineValue: sent.reduce((a, c) => a + valueOf(c), 0),
    lost: lost.length,
    lostValue: lost.reduce((a, c) => a + valueOf(c), 0),
    handovers: list.filter((c) => c.handover).length,
    outOfHours: list.filter((c) => outsideSalesHours(c.at)).length,
  };
}

export function summaryFor(key: RangeKey): { current: Summary; previous: Summary } {
  const { days } = rangeOf(key);
  return { current: summarize(inWindow(days)), previous: summarize(inWindow(days, days)) };
}

/** Fractional change; null when there is nothing to compare against. */
export function change(current: number, previous: number): number | null {
  return previous ? (current - previous) / previous : null;
}

// Usual sales hours, UK time: Mon-Fri 9-6, Sat 9-5, Sunday closed (as the webchat assumes).
const londonParts = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London",
  weekday: "short",
  hour: "numeric",
  hourCycle: "h23",
});
const hoursCache = new WeakMap<Date, boolean>();
export function outsideSalesHours(at: Date): boolean {
  const cached = hoursCache.get(at);
  if (cached !== undefined) return cached;
  const parts = londonParts.formatToParts(at);
  const weekday = parts.find((p) => p.type === "weekday")!.value;
  const hour = Number(parts.find((p) => p.type === "hour")!.value);
  const close = weekday === "Sun" ? 0 : weekday === "Sat" ? 17 : 18;
  const outside = weekday === "Sun" || hour < 9 || hour >= close;
  hoursCache.set(at, outside);
  return outside;
}

// ---------------------------------------------------------------------------------------------
// Time series

export interface Bucket {
  label: string;
  span: string;
  /** Day offsets, inclusive: `from` is the older end. */
  from: number;
  to: number;
}

const dayDate = (offset: number) => new Date(TODAY.getTime() - offset * DAY_MS);
const fmtDay = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const fmtMonth = new Intl.DateTimeFormat("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });

export function bucketsFor(key: RangeKey, granularity: Granularity): Bucket[] {
  const { days } = rangeOf(key);
  const out: Bucket[] = [];
  if (granularity === "day") {
    for (let d = days - 1; d >= 0; d--) {
      const label = fmtDay.format(dayDate(d));
      out.push({ label, span: label, from: d, to: d });
    }
  } else if (granularity === "week") {
    for (let end = 0; end < days; end += 7) {
      const start = Math.min(end + 6, days - 1);
      out.unshift({
        label: fmtDay.format(dayDate(start)),
        span: `${fmtDay.format(dayDate(start))} – ${fmtDay.format(dayDate(end))}`,
        from: start,
        to: end,
      });
    }
  } else {
    let d = days - 1;
    while (d >= 0) {
      const month = dayDate(d).getUTCMonth();
      let end = d;
      while (end - 1 >= 0 && dayDate(end - 1).getUTCMonth() === month) end--;
      out.push({
        label: fmtMonth.format(dayDate(d)).replace(" 20", " ’"),
        span: `${fmtDay.format(dayDate(d))} – ${fmtDay.format(dayDate(end))}`,
        from: d,
        to: end,
      });
      d = end - 1;
    }
  }
  return out;
}

export interface Point {
  label: string;
  span: string;
  current: number;
  previous: number;
}

/** One metric per bucket, with the same bucket one period earlier for comparison. */
export function seriesFor(key: RangeKey, granularity: Granularity, metric: (list: Conversation[]) => number): Point[] {
  const { days } = rangeOf(key);
  return bucketsFor(key, granularity).map((b) => {
    const now = CONVERSATIONS.filter((c) => c.day <= b.from && c.day >= b.to);
    const before = CONVERSATIONS.filter((c) => c.day <= b.from + days && c.day >= b.to + days);
    return { label: b.label, span: b.span, current: metric(now), previous: metric(before) };
  });
}

export const METRICS = {
  workshopValue: (list: Conversation[]) => summarize(list).workshopValue,
  bookings: (list: Conversation[]) => list.filter((c) => c.track === "workshop" && isConverted(c)).length,
  leadsSent: (list: Conversation[]) => list.filter((c) => c.track === "sales" && isConverted(c)).length,
  pipelineValue: (list: Conversation[]) => summarize(list).pipelineValue,
  enquiries: (list: Conversation[]) => list.filter((c) => c.track !== "general").length,
};

// ---------------------------------------------------------------------------------------------
// Funnels, services, cars

export interface FunnelStep {
  name: string;
  count: number;
  /** Share of the first step. */
  ofStart: number;
  /** Share lost since the previous step. */
  dropOff: number;
}

export function funnelFor(key: RangeKey, track: "sales" | "workshop"): FunnelStep[] {
  const list = inWindow(rangeOf(key).days).filter((c) => c.track === track);
  const stages = track === "sales" ? SALES_STAGES : WORKSHOP_STAGES;
  const counts = stages.map((_, i) => list.filter((c) => c.stage >= i).length);
  return stages.map((name, i) => ({
    name,
    count: counts[i],
    ofStart: counts[0] ? counts[i] / counts[0] : 0,
    dropOff: i === 0 || !counts[i - 1] ? 0 : 1 - counts[i] / counts[i - 1],
  }));
}

export interface ServiceRow {
  id: ServiceId;
  name: string;
  enquiries: number;
  bookings: number;
  conversion: number;
  value: number;
  previousEnquiries: number;
}

export function servicesFor(key: RangeKey): ServiceRow[] {
  const { days } = rangeOf(key);
  const now = inWindow(days).filter((c) => c.track === "workshop");
  const before = inWindow(days, days).filter((c) => c.track === "workshop");
  return SERVICES.map((s) => {
    const mine = now.filter((c) => c.service === s.id);
    const booked = mine.filter(isConverted);
    return {
      id: s.id,
      name: s.name,
      enquiries: mine.length,
      bookings: booked.length,
      conversion: mine.length ? booked.length / mine.length : 0,
      value: booked.reduce((a, c) => a + valueOf(c), 0),
      previousEnquiries: before.filter((c) => c.service === s.id).length,
    };
  });
}

export interface CarRow {
  id: CarId;
  name: string;
  price: number;
  interest: number;
  leads: number;
  testDrives: number;
  conversion: number;
  pipeline: number;
}

export function carsFor(key: RangeKey): CarRow[] {
  const list = inWindow(rangeOf(key).days).filter((c) => c.track === "sales" && c.car);
  return CARS.map((car) => {
    const mine = list.filter((c) => c.car === car.id);
    const sent = mine.filter(isConverted);
    return {
      id: car.id,
      name: car.name,
      price: car.price,
      interest: mine.length,
      leads: sent.length,
      testDrives: sent.filter((c) => c.leadKind === "test_drive").length,
      conversion: mine.length ? sent.length / mine.length : 0,
      pipeline: sent.length * car.price,
    };
  }).sort((a, b) => b.interest - a.interest);
}

export function leadKindsFor(key: RangeKey): { kind: string; count: number; value: number }[] {
  const sent = inWindow(rangeOf(key).days).filter((c) => c.track === "sales" && isConverted(c));
  return (Object.keys(LEAD_KIND_LABEL) as (keyof typeof LEAD_KIND_LABEL)[]).map((kind) => {
    const mine = sent.filter((c) => c.leadKind === kind);
    return { kind: LEAD_KIND_LABEL[kind], count: mine.length, value: mine.reduce((a, c) => a + valueOf(c), 0) };
  });
}

// ---------------------------------------------------------------------------------------------
// Chatbot performance

export interface ChatbotStats {
  conversations: number;
  averageMessages: number;
  formsStarted: number;
  formsAbandoned: number;
  abandonmentRate: number;
  handovers: number;
  handoverRate: number;
  outOfHours: number;
  outOfHoursRate: number;
  answeredRate: number;
  topics: { name: string; count: number }[];
}

/** `previous` gives the same stats for the period before, for comparisons. */
export function chatbotFor(key: RangeKey, previous = false): ChatbotStats {
  const { days } = rangeOf(key);
  const list = inWindow(days, previous ? days : 0);
  // A request form starts at "Started a request" (sales) or "Chose a time" (workshop).
  const started = list.filter((c) => (c.track === "sales" && c.stage >= 3) || (c.track === "workshop" && c.stage >= 4));
  const abandoned = started.filter((c) => !isConverted(c));
  // Notes such as "the customer left" are not messages.
  const messages = list.reduce((a, c) => a + transcript(c).filter((m) => m.from !== "note").length, 0);
  const withGap = list.filter((c) => c.unanswered.length > 0).length;
  const topics = [
    { name: "Finding a car", count: list.filter((c) => c.track === "sales").length },
    { name: "Booking a service or repair", count: list.filter((c) => c.track === "workshop").length },
    ...GENERAL_TOPICS.map((t) => ({ name: t.name, count: list.filter((c) => c.topic === t.id).length })),
  ].sort((a, b) => b.count - a.count);
  const s = summarize(list);
  return {
    conversations: list.length,
    averageMessages: list.length ? messages / list.length : 0,
    formsStarted: started.length,
    formsAbandoned: abandoned.length,
    abandonmentRate: started.length ? abandoned.length / started.length : 0,
    handovers: s.handovers,
    handoverRate: list.length ? s.handovers / list.length : 0,
    outOfHours: s.outOfHours,
    outOfHoursRate: list.length ? s.outOfHours / list.length : 0,
    answeredRate: list.length ? 1 - withGap / list.length : 0,
    topics,
  };
}

export interface GapRow {
  id: string;
  question: string;
  track: string;
  count: number;
  /** Conversion of chats where this went unanswered, against the same track overall. */
  conversion: number | null;
  trackConversion: number | null;
}

export function unansweredFor(key: RangeKey): GapRow[] {
  const list = inWindow(rangeOf(key).days);
  const rate = (items: Conversation[]) => {
    const relevant = items.filter((c) => c.track !== "general");
    return relevant.length ? relevant.filter(isConverted).length / relevant.length : null;
  };
  return UNANSWERED.map((q) => {
    const hit = list.filter((c) => c.unanswered.includes(q.id));
    const track = q.track === "general" ? list : list.filter((c) => c.track === q.track);
    return {
      id: q.id,
      question: q.question,
      track: q.track === "sales" ? "Sales" : q.track === "workshop" ? "Workshop" : "General",
      count: hit.length,
      conversion: rate(hit),
      trackConversion: rate(track),
    };
  }).sort((a, b) => b.count - a.count);
}
