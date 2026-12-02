import { navigate, useApp } from "../app-state";
import { DataTable, KpiCard } from "../components/blocks";
import { Icon } from "../components/Icon";
import { Card } from "../components/ui";
import { num, pct } from "../data/format";
import { change, chatbotFor, rangeOf, servicesFor, unansweredFor } from "../data/metrics";
import { PageHead } from "./shared";

export function ChatbotPage() {
  const { range } = useApp();
  const { days } = rangeOf(range);
  const s = chatbotFor(range);
  const gaps = unansweredFor(range);
  const services = [...servicesFor(range)].sort((a, b) => b.enquiries - a.enquiries);
  const maxTopic = Math.max(...s.topics.map((t) => t.count), 1);
  const maxService = Math.max(...services.map((x) => x.enquiries), 1);
  const totalGaps = gaps.reduce((a, g) => a + g.count, 0);
  const worst = gaps.filter((g) => g.conversion !== null && g.trackConversion !== null && g.count >= 3).sort(
    (a, b) => (b.trackConversion! - b.conversion!) - (a.trackConversion! - a.conversion!),
  )[0];
  const prev = chatbotFor(range, true);

  return (
    <>
      <PageHead title="Chatbot Performance">How well the assistant handles customers, and where it lets them down.</PageHead>
      <section aria-label="Chatbot figures" className="grid grid-kpi">
        <KpiCard label="Total conversations" value={num(s.conversations)} change={change(s.conversations, prev.conversations)} icon="chatbot" hint={`About ${num(Math.round(s.conversations / days))} a day`} onOpen={() => document.getElementById("topics")?.scrollIntoView({ behavior: "smooth" })} />
        <KpiCard label="Avg conversation length" value={`${s.averageMessages.toFixed(1)} messages`} change={change(s.averageMessages, prev.averageMessages)} icon="chat" hint="Customer and assistant messages" onOpen={() => document.getElementById("topics")?.scrollIntoView({ behavior: "smooth" })} />
        <KpiCard label="Questions answered" value={pct(s.answeredRate)} change={change(s.answeredRate, prev.answeredRate)} icon="check" hint={`${num(totalGaps)} questions went unanswered`} onOpen={() => document.getElementById("gaps")?.scrollIntoView({ behavior: "smooth" })} />
        <KpiCard label="Abandoned mid-booking" value={pct(s.abandonmentRate)} change={change(s.abandonmentRate, prev.abandonmentRate)} upIsGood={false} icon="alert" warn hint={`${num(s.formsAbandoned)} of ${num(s.formsStarted)} started requests`} onOpen={() => navigate("#/leads?status=Abandoned")} />
        <KpiCard label="Handover to staff" value={num(s.handovers)} change={change(s.handovers, prev.handovers)} upIsGood={false} icon="user" hint={`${pct(s.handoverRate)} asked for a person`} onOpen={() => navigate("#/insights")} />
        <KpiCard label="Outside sales hours" value={pct(s.outOfHoursRate, 0)} change={change(s.outOfHoursRate, prev.outOfHoursRate)} icon="clock" hint={`${num(s.outOfHours)} conversations while closed`} onOpen={() => navigate("#/insights")} />
      </section>

      <div className="grid grid-2-even" id="topics">
        <Card title="Most common customer questions" subtitle="What conversations were about">
          <ul className="rank-list">
            {s.topics.map((t) => (
              <li key={t.name}>
                <span>{t.name}</span>
                <span className="num">
                  <strong>{num(t.count)}</strong> <span className="note">{pct(t.count / s.conversations, 0)}</span>
                </span>
                <span className="bar" aria-hidden="true">
                  <span style={{ width: `${(t.count / maxTopic) * 100}%` }} />
                </span>
              </li>
            ))}
          </ul>
        </Card>
        <Card title="Most common service enquiries" subtitle="Workshop conversations by service">
          <ul className="rank-list">
            {services.map((x) => (
              <li key={x.id}>
                <span>{x.name}</span>
                <span className="num">
                  <strong>{num(x.enquiries)}</strong> <span className="note">{num(x.bookings)} booked</span>
                </span>
                <span className="bar" aria-hidden="true">
                  <span style={{ width: `${(x.enquiries / maxService) * 100}%` }} />
                </span>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <Card title="Unanswered questions" subtitle="Questions the assistant couldn't answer. Each is a knowledge gap you can close." id="gaps">
        {worst && (
          <div className="next-step" style={{ marginBottom: 16, background: "var(--critical-wash)", color: "var(--critical-ink)" }}>
            <Icon name="alert" />
            <span>
              Customers who asked <strong>“{worst.question}”</strong> converted at {pct(worst.conversion!, 0)}, against {pct(worst.trackConversion!, 0)} for
              similar chats. Unanswered questions push customers to phone round, or to another dealer.
            </span>
          </div>
        )}
        <DataTable
          caption="Unanswered questions"
          rows={gaps}
          rowKey={(r) => r.id}
          initialSort={{ key: "count", dir: "desc" }}
          columns={[
            { key: "question", header: "Customer question", render: (r) => <span className="cell-main">{r.question}</span>, sort: (r) => r.question },
            { key: "track", header: "Area", render: (r) => r.track, sort: (r) => r.track },
            { key: "count", header: "Frequency", align: "right", render: (r) => num(r.count), sort: (r) => r.count },
            {
              key: "conversion",
              header: "Converted when unanswered",
              align: "right",
              render: (r) =>
                r.conversion === null ? (
                  "–"
                ) : (
                  <span className="bar-cell">
                    {r.trackConversion !== null && r.conversion < r.trackConversion && (
                      <span style={{ color: "var(--critical-ink)", display: "inline-flex" }}>
                        <Icon name="arrowDown" size={13} label="Below average" />
                      </span>
                    )}
                    {pct(r.conversion, 0)}
                    <span className="note">vs {r.trackConversion === null ? "–" : pct(r.trackConversion, 0)}</span>
                  </span>
                ),
              sort: (r) => r.conversion ?? -1,
            },
          ]}
        />
      </Card>
    </>
  );
}
