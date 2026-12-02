/**
 * Fictional demo data for the dashboard prototype. Nothing here is real customer or business data.
 *
 * Every number on every page is derived from one list of conversations generated below, so KPI
 * cards, charts, funnels, tables, leads and insights always agree. The most recent 30 days are
 * pinned to the headline figures; older periods are scaled from them, deterministically.
 */

export const TODAY = new Date(Date.UTC(2026, 11, 2, 9, 12)); // Wed 2 Dec 2026, 09:12 UK time.
export const HISTORY_DAYS = 730;
const DAY_MS = 86_400_000;

export const BUSINESS = {
  name: "Northstar Motors",
  tagline: "Sales & workshop · North West",
  manager: { name: "Alex Morgan", role: "General manager", initials: "AM" },
  sites: ["Manchester", "Stockport", "Liverpool", "Bolton"] as const,
};

export type Site = (typeof BUSINESS.sites)[number];
export type Track = "sales" | "workshop" | "general";

// ---------------------------------------------------------------------------------------------
// Catalogues

export const SERVICES = [
  { id: "mot", name: "MOT", phrase: "an MOT", price: 55 },
  { id: "full", name: "Full service", phrase: "a full service", price: 220 },
  { id: "interim", name: "Interim service", phrase: "an interim service", price: 149 },
  { id: "brakes", name: "Brake repairs", phrase: "brake repairs", price: 250 },
  { id: "tyres", name: "Tyre replacement", phrase: "new tyres", price: 95 },
  { id: "diagnostics", name: "Diagnostics", phrase: "a diagnostic check", price: 120 },
  { id: "aircon", name: "Air conditioning", phrase: "an air conditioning repair", price: 79 },
  { id: "battery", name: "Battery replacement", phrase: "a new battery", price: 186 },
] as const;
export type ServiceId = (typeof SERVICES)[number]["id"];
export const serviceById = (id: ServiceId) => SERVICES.find((s) => s.id === id)!;

export const CARS = [
  { id: "bmw-x3", name: "BMW X3", price: 38_995, views: 18, leads: 5 },
  { id: "bmw-3", name: "BMW 3 Series", price: 29_450, views: 12, leads: 14 },
  { id: "bmw-1", name: "BMW 1 Series", price: 21_990, views: 9, leads: 11 },
  { id: "bmw-x1", name: "BMW X1", price: 31_250, views: 10, leads: 10 },
  { id: "mini-cooper", name: "MINI Cooper", price: 18_795, views: 11, leads: 14 },
  { id: "mini-countryman", name: "MINI Countryman", price: 24_600, views: 7, leads: 8 },
  { id: "volvo-xc40", name: "Volvo XC40", price: 32_400, views: 9, leads: 11 },
  { id: "volvo-xc60", name: "Volvo XC60", price: 41_900, views: 6, leads: 6 },
  { id: "jaguar-fpace", name: "Jaguar F-Pace", price: 44_750, views: 5, leads: 4 },
  { id: "lr-discovery-sport", name: "Land Rover Discovery Sport", price: 36_995, views: 6, leads: 6 },
  { id: "volvo-ex30", name: "Volvo EX30", price: 33_795, views: 4, leads: 4 },
  { id: "bmw-i4", name: "BMW i4", price: 49_900, views: 3, leads: 3 },
] as const;
export type CarId = (typeof CARS)[number]["id"];
export const carById = (id: CarId) => CARS.find((c) => c.id === id)!;

export const LEAD_KINDS = ["test_drive", "sales_enquiry", "part_exchange", "callback"] as const;
export type LeadKind = (typeof LEAD_KINDS)[number];
export const LEAD_KIND_LABEL: Record<LeadKind, string> = {
  test_drive: "Test drive request",
  sales_enquiry: "Sales enquiry",
  part_exchange: "Part-exchange estimate",
  callback: "Callback request",
};

export const GENERAL_TOPICS = [
  { id: "opening_hours", name: "Opening hours" },
  { id: "directions", name: "Directions & locations" },
  { id: "offers", name: "New car offers" },
  { id: "contact", name: "Contact details" },
  { id: "finance", name: "Finance questions" },
  { id: "recall", name: "Recalls" },
] as const;
export type GeneralTopic = (typeof GENERAL_TOPICS)[number]["id"];

export const UNANSWERED = [
  { id: "courtesy", question: "Do you offer courtesy cars?", track: "workshop" },
  { id: "mot-time", question: "How long does an MOT take?", track: "workshop" },
  { id: "video", question: "Can I see a video walkaround of the car?", track: "sales" },
  { id: "lowest", question: "What's the lowest price you'd accept?", track: "sales" },
  { id: "payment", question: "Do you offer payment plans for repairs?", track: "workshop" },
  { id: "history", question: "Has the car had any accident damage?", track: "sales" },
  { id: "home-delivery", question: "Can you deliver the car to my home?", track: "sales" },
  { id: "bank-holiday", question: "Are you open on bank holidays?", track: "general" },
] as const;
export type UnansweredId = (typeof UNANSWERED)[number]["id"];

export const SALES_STAGES = [
  "Started a car conversation",
  "Viewed cars",
  "Asked about a specific car",
  "Started a request",
  "Lead sent to sales",
] as const;
export const WORKSHOP_STAGES = [
  "Started a service enquiry",
  "Gave vehicle details",
  "Asked for a price",
  "Saw a price",
  "Chose a time",
  "Confirmed booking",
] as const;

// ---------------------------------------------------------------------------------------------
// Period specs: exact counts for one 30-day block

interface Spec {
  serviceEnquiries: Record<ServiceId, number>;
  serviceBookings: Record<ServiceId, number>;
  /** Workshop chats that did not book, by the furthest stage reached (index 0-4). */
  workshopStops: number[];
  /** Sales chats that sent no lead, by the furthest stage reached (index 0-3). */
  salesStops: number[];
  leads: Record<LeadKind, number>;
  general: Record<GeneralTopic, number>;
  handovers: number;
  unanswered: Record<UnansweredId, number>;
}

/** The last 30 days: the headline figures the whole prototype is built around. */
const CURRENT: Spec = {
  serviceEnquiries: { mot: 42, full: 30, interim: 22, brakes: 20, tyres: 18, diagnostics: 16, aircon: 10, battery: 6 },
  serviceBookings: { mot: 11, full: 14, interim: 13, brakes: 10, tyres: 12, diagnostics: 12, aircon: 8, battery: 6 },
  workshopStops: [24, 22, 14, 10, 8],
  salesStops: [37, 53, 37, 25],
  leads: { test_drive: 38, sales_enquiry: 31, part_exchange: 17, callback: 10 },
  general: { opening_hours: 34, directions: 21, offers: 19, contact: 17, finance: 15, recall: 12 },
  handovers: 23,
  unanswered: { courtesy: 24, "mot-time": 17, video: 15, lowest: 14, payment: 12, history: 11, "home-delivery": 9, "bank-holiday": 8 },
};

/** The 30 days before that, for "vs previous period". */
const PREVIOUS: Spec = {
  serviceEnquiries: { mot: 38, full: 29, interim: 20, brakes: 17, tyres: 17, diagnostics: 15, aircon: 9, battery: 6 },
  serviceBookings: { mot: 9, full: 13, interim: 11, brakes: 8, tyres: 11, diagnostics: 10, aircon: 6, battery: 5 },
  workshopStops: [25, 21, 14, 10, 8],
  salesStops: [36, 44, 35, 25],
  leads: { test_drive: 30, sales_enquiry: 27, part_exchange: 13, callback: 9 },
  general: { opening_hours: 30, directions: 19, offers: 17, contact: 15, finance: 13, recall: 10 },
  handovers: 27,
  unanswered: { courtesy: 22, "mot-time": 15, video: 12, lowest: 13, payment: 10, history: 9, "home-delivery": 8, "bank-holiday": 7 },
};

// UK car sales peak with the March and September plate changes, and dip in winter.
const SEASON = [0.85, 0.9, 1.12, 1.0, 1.0, 0.95, 0.95, 0.9, 1.12, 1.0, 1.0, 0.85];

/** Largest-remainder split of `total` by `weights`, so scaled parts always sum exactly. */
export function allocate(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (sum === 0 || total <= 0) return weights.map(() => 0);
  const raw = weights.map((w) => (w / sum) * total);
  const out = raw.map(Math.floor);
  let left = total - out.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => [r - Math.floor(r), i] as const).sort((a, b) => b[0] - a[0]);
  for (const [, i] of order) {
    if (left-- <= 0) break;
    out[i] += 1;
  }
  return out;
}

function scaleRecord<K extends string>(record: Record<K, number>, factor: number): Record<K, number> {
  const keys = Object.keys(record) as K[];
  const parts = allocate(Math.round(keys.reduce((a, k) => a + record[k], 0) * factor), keys.map((k) => record[k]));
  return Object.fromEntries(keys.map((k, i) => [k, parts[i]])) as Record<K, number>;
}

function scaled(base: Spec, factor: number): Spec {
  const serviceEnquiries = scaleRecord(base.serviceEnquiries, factor);
  const serviceBookings = Object.fromEntries(
    SERVICES.map((s) => [s.id, Math.min(serviceEnquiries[s.id], Math.round(base.serviceBookings[s.id] * factor))]),
  ) as Record<ServiceId, number>;
  const notBooked = SERVICES.reduce((a, s) => a + serviceEnquiries[s.id] - serviceBookings[s.id], 0);
  const leads = scaleRecord(base.leads, factor);
  const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
  const salesTotal = Math.round((sum(base.salesStops) + sum(Object.values(base.leads))) * factor);
  const leadTotal = sum(Object.values(leads));
  return {
    serviceEnquiries,
    serviceBookings,
    workshopStops: allocate(notBooked, base.workshopStops),
    salesStops: allocate(Math.max(0, salesTotal - leadTotal), base.salesStops),
    leads,
    general: scaleRecord(base.general, factor),
    handovers: Math.round(base.handovers * factor),
    unanswered: scaleRecord(base.unanswered, factor),
  };
}

// ---------------------------------------------------------------------------------------------
// Conversations

export interface Customer {
  name: string;
  email: string;
  phone: string;
}

export interface Conversation {
  id: string;
  /** Days before TODAY: 0 is today. */
  day: number;
  at: Date;
  track: Track;
  /** Furthest funnel stage reached, an index into SALES_STAGES or WORKSHOP_STAGES. */
  stage: number;
  site: Site;
  customer: Customer;
  service?: ServiceId;
  /** The customer's own car, for workshop chats and part-exchange. */
  ownVehicle?: string;
  car?: CarId;
  leadKind?: LeadKind;
  /** Kind of request a sales chat started but did not send. */
  abandonedKind?: LeadKind;
  topic?: GeneralTopic;
  handover: boolean;
  unanswered: UnansweredId[];
}

function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const FIRST = ["Olivia", "Amir", "Chloe", "Daniel", "Priya", "Tom", "Grace", "Kwame", "Hannah", "Liam", "Aisha", "Ryan", "Megan", "Jack", "Sophie", "Callum", "Fatima", "Oliver", "Niamh", "Ben", "Zara", "Harry", "Leah", "Mohammed", "Ella", "Joe", "Ruby", "Sam", "Isla", "Nathan"];
const LAST = ["Hughes", "Patel", "Clarke", "Okafor", "Walsh", "Shah", "Turner", "Bennett", "Khan", "Murphy", "Evans", "Price", "Doyle", "Begum", "Fletcher", "Reid", "Mensah", "Gallagher", "Lloyd", "Hussain", "Barker", "Quinn", "Ward", "Nolan", "Iqbal", "Holt", "Ellis", "Byrne", "Chapman", "Dunn"];
const OWN_CARS = ["Ford Focus 2018", "Vauxhall Corsa 2019", "VW Golf 2017", "Nissan Qashqai 2020", "Toyota Yaris 2021", "BMW 1 Series 2016", "Audi A3 2019", "Kia Sportage 2020", "MINI Hatch 2018", "Hyundai Tucson 2021", "Skoda Octavia 2019", "Volvo V40 2016"];

function pick<T>(rand: () => number, items: readonly T[], weight: (t: T) => number = () => 1): T {
  const total = items.reduce((a, t) => a + weight(t), 0);
  let r = rand() * total;
  for (const item of items) {
    r -= weight(item);
    if (r < 0) return item;
  }
  return items[items.length - 1];
}

function shuffle<T>(rand: () => number, items: T[]): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

const repeat = <T,>(value: T, n: number): T[] => Array.from({ length: n }, () => value);

// Busier on Saturdays and Mondays. 0 is Sunday.
const WEEKDAY_WEIGHT = [0.7, 1.25, 1.0, 1.0, 1.05, 1.05, 1.4];
// Chats by hour of day, UK time: a real share arrives when the showroom is shut.
const HOUR_WEIGHT = [0.1, 0.05, 0.02, 0.02, 0.02, 0.05, 0.15, 0.4, 0.9, 1.6, 1.7, 1.7, 1.9, 1.9, 1.6, 1.5, 1.4, 1.4, 0.9, 0.9, 0.9, 0.6, 0.3, 0.15];

function makeBlock(spec: Spec, startDay: number, length: number, rand: () => number, next: () => number): Conversation[] {
  const days = Array.from({ length }, (_, i) => startDay + i);
  const dayWeight = (d: number) => WEEKDAY_WEIGHT[new Date(TODAY.getTime() - d * DAY_MS).getUTCDay()];
  const customer = (): Customer => {
    const first = pick(rand, FIRST);
    const last = pick(rand, LAST);
    return {
      name: `${first} ${last}`,
      email: `${first}.${last}`.toLowerCase() + "@example.com",
      // Ofcom's reserved drama range: these numbers can never belong to anyone.
      phone: `07700 900${String(Math.floor(rand() * 1000)).padStart(3, "0")}`,
    };
  };
  const base = (track: Track, stage: number): Conversation => {
    const day = pick(rand, days, dayWeight);
    const hour = pick(rand, HOUR_WEIGHT.map((_, h) => h), (h) => HOUR_WEIGHT[h]);
    const minute = Math.floor(rand() * 60);
    // Day 0 is today: only chats before "now" (09:12) exist.
    const safeHour = day === 0 ? Math.min(hour, 8) : hour;
    const midnight = Date.UTC(TODAY.getUTCFullYear(), TODAY.getUTCMonth(), TODAY.getUTCDate()) - day * DAY_MS;
    return {
      id: `c${next().toString(36)}`,
      day,
      at: new Date(midnight + (safeHour * 60 + minute) * 60_000),
      track,
      stage,
      site: pick(rand, BUSINESS.sites, (s) => (s === "Manchester" ? 1.6 : 1)),
      customer: customer(),
      handover: false,
      unanswered: [],
    };
  };

  const out: Conversation[] = [];

  // Workshop: each service's bookings reach the last stage; the rest stop where the spec says.
  const notBooked = shuffle(rand, SERVICES.flatMap((s) => repeat(s.id as ServiceId, spec.serviceEnquiries[s.id] - spec.serviceBookings[s.id])));
  const stops = shuffle(rand, spec.workshopStops.flatMap((n, stage) => repeat(stage, n)));
  for (const s of SERVICES) {
    for (let i = 0; i < spec.serviceBookings[s.id]; i++) {
      out.push({ ...base("workshop", WORKSHOP_STAGES.length - 1), service: s.id, ownVehicle: pick(rand, OWN_CARS) });
    }
  }
  notBooked.forEach((service, i) => {
    out.push({ ...base("workshop", stops[i] ?? 0), service, ownVehicle: pick(rand, OWN_CARS) });
  });

  // Sales: leads by kind, then chats that stopped earlier. The X3 draws views more than leads.
  for (const kind of LEAD_KINDS) {
    for (let i = 0; i < spec.leads[kind]; i++) {
      const c = base("sales", SALES_STAGES.length - 1);
      out.push({
        ...c,
        leadKind: kind,
        car: pick(rand, CARS, (car) => car.leads).id,
        ownVehicle: kind === "part_exchange" ? pick(rand, OWN_CARS) : undefined,
      });
    }
  }
  spec.salesStops.forEach((n, stage) => {
    for (let i = 0; i < n; i++) {
      const c = base("sales", stage);
      out.push({
        ...c,
        car: stage >= 1 ? pick(rand, CARS, (car) => car.views).id : undefined,
        abandonedKind: stage === 3 ? pick(rand, LEAD_KINDS, (k) => (k === "test_drive" ? 3 : 1)) : undefined,
      });
    }
  });

  for (const topic of GENERAL_TOPICS) {
    for (let i = 0; i < spec.general[topic.id]; i++) out.push({ ...base("general", 0), topic: topic.id });
  }

  // Requests for a person, and questions the bot could not answer, land on matching chats.
  // Unanswered questions lean towards chats that did not convert: that is the story they tell.
  const converted = (c: Conversation) => c.track !== "general" && isConverted(c);
  for (let i = 0; i < spec.handovers; i++) {
    const free = out.filter((c) => !c.handover);
    pick(rand, free, (c) => (converted(c) ? 0.6 : 1.4)).handover = true;
  }
  for (const q of UNANSWERED) {
    const pool = out.filter((c) => (q.track === "general" ? true : c.track === q.track) && !c.unanswered.includes(q.id));
    for (let i = 0; i < spec.unanswered[q.id] && pool.length; i++) {
      const chosen = pick(rand, pool, (c) => (converted(c) ? 0.35 : 1.65));
      chosen.unanswered.push(q.id);
      pool.splice(pool.indexOf(chosen), 1);
    }
  }
  return out;
}

export function isConverted(c: Conversation): boolean {
  if (c.track === "sales") return c.stage === SALES_STAGES.length - 1;
  if (c.track === "workshop") return c.stage === WORKSHOP_STAGES.length - 1;
  return false;
}

/** The four records from the brief, pinned to the most recent matching chats. */
const PINNED: { match: (c: Conversation) => boolean; name: string; vehicle: string; service: ServiceId }[] = [
  { match: (c) => c.service === "brakes" && (c.stage === 3 || c.stage === 4), name: "James Wilson", vehicle: "BMW 3 Series 2019", service: "brakes" },
  { match: (c) => c.service === "mot" && c.stage === 1, name: "Sarah Ahmed", vehicle: "Ford Focus 2017", service: "mot" },
  { match: (c) => c.service === "full" && c.stage === 5, name: "Michael Brown", vehicle: "Audi A4 2020", service: "full" },
  { match: (c) => c.service === "diagnostics" && c.stage === 2, name: "Emma Taylor", vehicle: "VW Golf 2018", service: "diagnostics" },
];

function generate(): Conversation[] {
  const rand = mulberry32(20261202);
  let counter = 0;
  const next = () => ++counter;
  const all: Conversation[] = [];
  for (let start = 0, block = 0; start < HISTORY_DAYS; start += 30, block++) {
    const length = Math.min(30, HISTORY_DAYS - start);
    let spec: Spec;
    if (block === 0) spec = CURRENT;
    else if (block === 1) spec = PREVIOUS;
    else {
      const middle = new Date(TODAY.getTime() - (start + length / 2) * DAY_MS);
      spec = scaled(PREVIOUS, 0.965 ** (block - 1) * SEASON[middle.getUTCMonth()] * (length / 30));
    }
    all.push(...makeBlock(spec, start, length, rand, next));
  }
  all.sort((a, b) => b.at.getTime() - a.at.getTime());
  for (const pin of PINNED) {
    const c = all.find((x) => x.day < 30 && pin.match(x) && !PINNED.some((p) => p.name === x.customer.name));
    if (c) {
      const [first, last] = pin.name.split(" ");
      c.customer = { name: pin.name, email: `${first}.${last}`.toLowerCase() + "@example.com", phone: c.customer.phone };
      c.ownVehicle = pin.vehicle;
    }
  }
  return all;
}

/** Newest first. */
export const CONVERSATIONS: readonly Conversation[] = generate();
