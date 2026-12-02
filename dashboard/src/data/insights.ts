/**
 * Illustrative "AI insights". They are pre-written rules over the demo data, not model output and
 * not analysis of real business data. Every number in them is computed, so they match the pages.
 */

import { serviceById } from "./demo";
import { gbp, num, pct } from "./format";
import { carsFor, chatbotFor, leadsIn, servicesFor, summaryFor, unansweredFor } from "./metrics";

const plural = (n: number, word: string) => `${num(n)} ${word}${n === 1 ? "" : "s"}`;

export type Priority = "High" | "Medium" | "Low";

export interface Insight {
  id: string;
  title: string;
  area: "Workshop" | "Sales" | "Chatbot";
  priority: Priority;
  explanation: string;
  impact: string;
  /** Rough monthly value used for sorting and the total; illustrative. */
  impactValue: number;
  action: string;
  link: { label: string; href: string };
}

export function insights(): Insight[] {
  const key = "30d";
  const { current } = summaryFor(key);
  const services = servicesFor(key);
  const workshopRate = current.bookings / current.workshopEnquiries;
  const salesRate = current.leadsSent / current.salesEnquiries;
  const out: Insight[] = [];

  const mot = services.find((s) => s.id === "mot")!;
  const motPrice = serviceById("mot").price;
  const extraMots = Math.max(0, Math.round(mot.enquiries * workshopRate - mot.bookings));
  out.push({
    id: "mot",
    title: "Improve MOT conversions",
    area: "Workshop",
    priority: "High",
    explanation: `${num(mot.enquiries)} customers asked about MOTs in the last 30 days, but only ${num(mot.bookings)} booked (${pct(mot.conversion, 0)}). Other workshop enquiries convert at ${pct(workshopRate, 0)}. MOT customers compare on price and convenience, and the chat currently makes them ask for both.`,
    impact: `About ${num(extraMots)} more MOT bookings a month (${gbp(extraMots * motPrice)}), plus the advisory work MOTs lead to.`,
    impactValue: extraMots * motPrice,
    action: "Show the MOT price and the next three available times as soon as a customer mentions an MOT.",
    link: { label: "View service performance", href: "#/services" },
  });

  const leads = leadsIn(key);
  const quoted = leads.filter((l) => l.status === "Quote sent");
  const abandonedSales = leads.filter((l) => l.status === "Abandoned" && l.track === "sales");
  const quotedValue = quoted.reduce((a, l) => a + l.value, 0);
  out.push({
    id: "recover",
    title: "Recover lost leads",
    area: "Workshop",
    priority: "High",
    explanation: `${num(quoted.length)} customers saw a workshop price but didn't book, worth ${gbp(quotedValue)} in estimated bookings. Another ${num(abandonedSales.length)} customers started a test drive or enquiry form and left before sending it.`,
    impact: `Recovering a third of quoted customers would add about ${gbp(Math.round(quotedValue / 3))} a month in workshop bookings.`,
    impactValue: Math.round(quotedValue / 3),
    action: "Call or email customers who saw a price within 24 hours, and offer them a reminder with a booking link.",
    link: { label: "View quoted leads", href: "#/leads?status=Quote%20sent" },
  });

  const cars = carsFor(key);
  const top = cars.slice(0, 3).sort((a, b) => a.conversion - b.conversion)[0];
  const extraLeads = Math.max(0, Math.round(top.interest * salesRate - top.leads));
  out.push({
    id: "car",
    title: `Turn ${top.name} interest into test drives`,
    area: "Sales",
    priority: "Medium",
    explanation: `The ${top.name} is among the most asked-about cars, with ${num(top.interest)} conversations, but produced only ${plural(top.leads, "lead")} and ${plural(top.testDrives, "test drive request")} (${pct(top.conversion, 0)}, against ${pct(salesRate, 0)} across all cars).`,
    impact: `Matching the average would add about ${num(extraLeads)} leads a month, ${gbp(extraLeads * top.price, { compact: true })} of advertised stock.`,
    impactValue: Math.round(extraLeads * top.price * 0.08),
    action: `Offer a test drive slot directly in ${top.name} conversations, and check its advertised price against similar cars.`,
    link: { label: "View sales analytics", href: "#/sales" },
  });

  const gaps = unansweredFor(key);
  const courtesy = gaps.find((g) => g.id === "courtesy")!;
  out.push({
    id: "courtesy",
    title: "Answer the courtesy car question",
    area: "Chatbot",
    priority: "Medium",
    explanation: `"Do you offer courtesy cars?" went unanswered ${num(courtesy.count)} times. Customers who asked it booked ${pct(courtesy.conversion ?? 0, 0)} of the time, against ${pct(courtesy.trackConversion ?? 0, 0)} for workshop chats overall.`,
    impact: "Fewer customers leaving to phone round other garages; a quick content fix with no development needed.",
    impactValue: Math.round(courtesy.count * ((courtesy.trackConversion ?? 0) - (courtesy.conversion ?? 0)) * current.averageBookingValue),
    action: "Add the courtesy car policy, and how to request one, to the chatbot's FAQ.",
    link: { label: "View knowledge gaps", href: "#/chatbot" },
  });

  const bot = chatbotFor(key);
  out.push({
    id: "hours",
    title: "Capture out-of-hours buyers",
    area: "Sales",
    priority: "Medium",
    explanation: `${pct(bot.outOfHoursRate, 0)} of conversations (${num(bot.outOfHours)}) happened outside sales hours, when nobody can pick up the phone. These customers can only be helped by the chat.`,
    impact: "Every out-of-hours chat that ends with a callback request is a lead the team can work at 9am.",
    impactValue: Math.round(bot.outOfHours * 0.05 * current.averageBookingValue),
    action: "After 6pm, end car conversations by offering a 9am callback or a test drive request, instead of a phone number.",
    link: { label: "View chatbot performance", href: "#/chatbot" },
  });

  const brakes = services.find((s) => s.id === "brakes")!;
  const addOn = 79;
  out.push({
    id: "brakes",
    title: "Increase average booking value",
    area: "Workshop",
    priority: "Low",
    explanation: `${num(brakes.bookings)} customers booked brake repairs. Many would also value a brake fluid check or a full brake inspection while the car is in.`,
    impact: `If a third added a ${gbp(addOn)} brake inspection, that's about ${gbp(Math.round((brakes.bookings / 3) * addOn))} a month.`,
    impactValue: Math.round((brakes.bookings / 3) * addOn),
    action: "Offer the brake inspection as an optional extra on the booking summary, never pre-selected.",
    link: { label: "View service performance", href: "#/services" },
  });

  out.push({
    id: "handover",
    title: "Make it easy to reach a person",
    area: "Chatbot",
    priority: "Low",
    explanation: `${num(bot.handovers)} customers asked to speak to someone. Customers who can't reach a person often leave for another dealer.`,
    impact: "Protects high-intent buyers who want reassurance before committing.",
    impactValue: Math.round(bot.handovers * 0.1 * current.averageBookingValue),
    action: "Offer a callback straight away when a customer asks for a person, carrying over what they've already said.",
    link: { label: "View chatbot performance", href: "#/chatbot" },
  });

  return out;
}
