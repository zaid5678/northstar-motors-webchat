import { useEffect, useRef } from "react";
import { useApp } from "../app-state";
import { LEAD_KIND_LABEL } from "../data/demo";
import { dateTime, gbp, time } from "../data/format";
import type { Lead } from "../data/metrics";
import { transcript } from "../data/transcripts";
import { Icon } from "./Icon";
import { StatusBadge } from "./ui";

function nextStep(lead: Lead): string {
  switch (lead.status) {
    case "Booked":
      return "Booked. Send a reminder the day before, and offer any advisory work found during the visit.";
    case "Lead sent":
      return `Sent to the ${lead.conversation.site} sales team. Call within 2 working hours to confirm the ${lead.vehicle}.`;
    case "Quote sent":
      return "Saw a price but didn't book. Follow up within 24 hours with a booking link and the next available times.";
    case "Awaiting response":
      return "Waiting on us. Reply with the information they asked for; the longer they wait, the less likely they are to book.";
    case "Abandoned":
      return "Left part-way through. A short, friendly follow-up often recovers these customers.";
  }
}

export function LeadPanel({ lead, onClose }: { lead: Lead; onClose: () => void }) {
  const { contacted, markContacted } = useApp();
  const closeRef = useRef<HTMLButtonElement>(null);
  const opener = useRef<Element | null>(null);
  const c = lead.conversation;
  const messages = transcript(c);
  const isContacted = contacted.has(lead.id);

  useEffect(() => {
    opener.current = document.activeElement;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      (opener.current as HTMLElement | null)?.focus?.();
    };
  }, [onClose]);

  return (
    <>
      <div className="scrim" onClick={onClose} />
      <aside className="panel" role="dialog" aria-modal="true" aria-labelledby="lead-title">
        <div className="panel-head">
          <div>
            <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 6 }}>
              <StatusBadge status={lead.status} />
              <span className="note">{lead.track === "sales" ? "Car sales" : "Workshop"} · {c.site}</span>
            </div>
            <h2 id="lead-title" className="page-title" style={{ fontSize: 20 }}>
              {lead.customer}
            </h2>
            <p className="card-sub">{lead.enquiry} · {dateTime(lead.at)}</p>
          </div>
          <button ref={closeRef} type="button" className="btn btn-ghost" onClick={onClose} aria-label="Close lead details">
            <Icon name="close" />
          </button>
        </div>
        <div className="panel-body">
          <div className="next-step">
            <Icon name="bolt" />
            <span>{nextStep(lead)}</span>
          </div>

          <section>
            <h3 className="section-label">Details</h3>
            <dl className="facts">
              <div>
                <dt>{lead.track === "sales" ? "Car of interest" : "Customer's vehicle"}</dt>
                <dd>{lead.vehicle}</dd>
              </div>
              <div>
                <dt>{lead.track === "sales" ? "Advertised price" : "Estimated value"}</dt>
                <dd className="num">{gbp(lead.value)}</dd>
              </div>
              <div>
                <dt>Enquiry</dt>
                <dd>{lead.enquiry}</dd>
              </div>
              {c.ownVehicle && lead.track === "sales" && (
                <div>
                  <dt>Part-exchange</dt>
                  <dd>{c.ownVehicle}</dd>
                </div>
              )}
              <div>
                <dt>Email</dt>
                <dd>{c.customer.email}</dd>
              </div>
              <div>
                <dt>Phone</dt>
                <dd className="num">{c.customer.phone}</dd>
              </div>
              {c.handover && (
                <div>
                  <dt>Asked for a person</dt>
                  <dd>Yes</dd>
                </div>
              )}
              {c.abandonedKind && (
                <div>
                  <dt>Started but didn't send</dt>
                  <dd>{LEAD_KIND_LABEL[c.abandonedKind]}</dd>
                </div>
              )}
            </dl>
          </section>

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button type="button" className="btn btn-primary" onClick={() => markContacted(lead.id)} disabled={isContacted}>
              <Icon name="check" size={16} />
              {isContacted ? "Marked as contacted" : "Mark as contacted"}
            </button>
            <button type="button" className="btn" disabled title="Not available in the demo">
              <Icon name="phone" size={16} /> Call
            </button>
            <button type="button" className="btn" disabled title="Not available in the demo">
              <Icon name="mail" size={16} /> Email
            </button>
          </div>

          <section aria-labelledby="transcript-title">
            <h3 className="section-label" id="transcript-title">
              Chat transcript
            </h3>
            <div className="transcript" role="log" aria-label={`Chat with ${lead.customer}`}>
              {messages.map((m, i) =>
                m.from === "note" ? (
                  <div key={i} className="msg note">
                    {m.text}
                  </div>
                ) : (
                  <div key={i} className={`msg ${m.from}`}>
                    <span className="sr-only">{m.from === "customer" ? `${lead.customer}: ` : "Assistant: "}</span>
                    {m.text}
                    <time dateTime={m.at.toISOString()}>{time(m.at)}</time>
                  </div>
                ),
              )}
            </div>
          </section>
          <p className="note">Demo record. The customer, contact details and conversation are fictional.</p>
        </div>
      </aside>
    </>
  );
}
