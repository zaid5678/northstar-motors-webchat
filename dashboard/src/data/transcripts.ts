/** Mock transcripts, written from each conversation's stage so they always match its status. */

import { type Conversation, LEAD_KIND_LABEL, UNANSWERED, carById, serviceById } from "./demo";

export interface Message {
  from: "customer" | "assistant" | "note";
  text: string;
  at: Date;
}

const cache = new WeakMap<Conversation, Message[]>();
const gbp = (n: number) => `£${n.toLocaleString("en-GB")}`;

function variant(id: string, options: string[]): string {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return options[Math.abs(h) % options.length];
}

const GENERAL: Record<string, [string, string]> = {
  opening_hours: ["What time are you open on Saturday?", "Our showrooms are open 9am to 5pm on Saturdays. Sales are open 9am to 6pm on weekdays."],
  directions: ["Where is your Stockport site?", "You'll find Northstar Stockport on the main road into town, with customer parking at the front."],
  offers: ["Are there any offers on new cars at the moment?", "Here are this month's published new car offers. Each one links to its full terms."],
  contact: ["What's the phone number for sales?", "You can reach the sales team on the number shown for your nearest site. I can also arrange a callback."],
  finance: ["Do you do PCP?", "Yes, we offer PCP and hire purchase. The sales team can explain the published finance options."],
  recall: ["I've had a recall letter, what do I do?", "You can book recall work with the service team. It's free of charge for affected vehicles."],
};

export function transcript(c: Conversation): Message[] {
  const cached = cache.get(c);
  if (cached) return cached;
  const out: Message[] = [];
  let t = c.at.getTime();
  const say = (from: Message["from"], text: string) => {
    out.push({ from, text, at: new Date(t) });
    t += from === "customer" ? 35_000 : 8_000;
  };
  const first = c.customer.name.split(" ")[0];
  const gaps = c.unanswered.map((id) => UNANSWERED.find((q) => q.id === id)!.question);
  const askGaps = () => {
    for (const q of gaps) {
      say("customer", q);
      say("assistant", "I'm sorry, I don't have that information. I can pass your question to the team, who'll get back to you.");
    }
  };

  if (c.track === "general") {
    const [q, a] = GENERAL[c.topic ?? "contact"];
    say("customer", q);
    say("assistant", a);
    askGaps();
  } else if (c.track === "sales") {
    const car = c.car ? carById(c.car) : null;
    say("customer", variant(c.id, ["Hi, I'm looking for a family SUV", "Do you have any automatic hatchbacks?", "What electric cars do you have in stock?", "I'm after something under £35k"]));
    say("assistant", "Happy to help. Do you have a budget, fuel type or body style in mind?");
    if (c.stage >= 1 && car) {
      say("customer", variant(c.id + "b", ["Automatic, petrol or hybrid", "Around £400 a month", "Something with a big boot"]));
      say("assistant", `Here are 5 cars in stock that match, including the ${car.name}. Tap any car to see its full details.`);
    }
    askGaps();
    if (c.stage >= 2 && car) {
      say("customer", `Is the ${car.name} still available?`);
      say("assistant", `Yes, the ${car.name} at our ${c.site} showroom is available, advertised at ${gbp(car.price)}. Would you like to book a test drive or ask the sales team a question?`);
    }
    if (c.handover) {
      say("customer", "Can I speak to a real person?");
      say("assistant", "Of course. I can arrange a callback from the sales team at a time that suits you.");
    }
    const kind = c.leadKind ?? c.abandonedKind;
    if (c.stage >= 3 && kind) {
      say("customer", variant(c.id + "c", ["Yes please", "Let's do that", "OK, go ahead"]));
      say("assistant", `Great. For your ${LEAD_KIND_LABEL[kind].toLowerCase()}, I just need your name, email and phone number.`);
    }
    if (c.stage === 3) say("note", "The customer left before sending their details.");
    if (c.stage === 4 && kind) {
      say("customer", `${c.customer.name}, ${c.customer.email}, ${c.customer.phone}`);
      say("assistant", `Thanks ${first}. Your ${LEAD_KIND_LABEL[kind].toLowerCase()} for the ${car?.name ?? "car"} has been sent to the ${c.site} sales team. They'll be in touch to confirm.`);
    }
  } else {
    const service = c.service ? serviceById(c.service) : null;
    const name = service?.name ?? "service";
    const phrase = service?.phrase ?? "a service";
    say("customer", variant(c.id, [`How much would ${phrase} cost?`, `I need to book ${phrase}`, `Can you fit me in for ${phrase} this week?`]));
    say("assistant", "I can help with that. What's your car's make, model and year?");
    if (c.stage >= 1) {
      say("customer", c.ownVehicle ?? "A 2019 hatchback");
      say("assistant", `Thanks. Would you like a price for ${phrase} on your ${c.ownVehicle ?? "car"}?`);
    }
    askGaps();
    if (c.stage >= 2) say("customer", "Yes, how much would it be?");
    if (c.stage === 2) say("assistant", "The service team will confirm the exact price for your car and get back to you.");
    if (c.stage >= 3 && service) say("assistant", `${name} for your car is estimated from ${gbp(service.price)}. Shall I find a time at ${c.site}?`);
    if (c.handover) {
      say("customer", "Can I talk to someone in the workshop?");
      say("assistant", "Of course. I can arrange a callback from the service team.");
    }
    if (c.stage >= 4) {
      say("customer", variant(c.id + "d", ["Next Tuesday morning if possible", "Any time on Friday", "Saturday would be best"]));
      say("assistant", `The next available times at ${c.site} are Tuesday 8:30, Tuesday 10:00 and Friday 9:00.`);
    }
    if (c.stage === 4) say("note", "The customer left before confirming a time.");
    if (c.stage === 5) {
      say("customer", `Tuesday 8:30. ${c.customer.name}, ${c.customer.phone}`);
      say("assistant", `You're booked in, ${first}: ${name} at ${c.site} on Tuesday at 8:30. A confirmation is on its way.`);
    }
    if (c.stage <= 1) say("note", "The customer left the conversation.");
  }
  cache.set(c, out);
  return out;
}
