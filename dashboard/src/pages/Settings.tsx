import { useState } from "react";
import { useApp } from "../app-state";
import { Card, Toggle } from "../components/ui";
import { BUSINESS, SERVICES } from "../data/demo";
import { gbp } from "../data/format";
import { PageHead } from "./shared";

const HOURS = [
  ["Monday – Friday", "9:00 – 18:00"],
  ["Saturday", "9:00 – 17:00"],
  ["Sunday", "Closed"],
];

export function SettingsPage() {
  const { simulateError, setSimulateError, slowLoading, setSlowLoading, resetDemo } = useApp();
  const [notify, setNotify] = useState({ daily: true, lost: true, insights: false });
  const [saved, setSaved] = useState(false);

  return (
    <>
      <PageHead title="Settings">Dealership details, notifications and demo controls.</PageHead>
      <div className="grid grid-2-even">
        <Card title="Dealership" subtitle="Used to label reports and work out out-of-hours demand">
          <dl className="facts">
            <div>
              <dt>Business</dt>
              <dd>{BUSINESS.name}</dd>
            </div>
            <div>
              <dt>Manager</dt>
              <dd>
                {BUSINESS.manager.name}, {BUSINESS.manager.role}
              </dd>
            </div>
            <div>
              <dt>Sites</dt>
              <dd>{BUSINESS.sites.join(", ")}</dd>
            </div>
            <div>
              <dt>Sales hours</dt>
              <dd>
                {HOURS.map(([d, h]) => (
                  <div key={d}>
                    {d}: {h}
                  </div>
                ))}
              </dd>
            </div>
          </dl>
        </Card>

        <Card title="Notifications" subtitle="Email summaries for the management team">
          {(
            [
              ["daily", "Daily summary", "Yesterday's enquiries, leads and bookings at 8am."],
              ["lost", "Leads needing follow-up", "When a customer sees a price or starts a request and doesn't finish."],
              ["insights", "New insights", "When the assistant spots a new opportunity."],
            ] as const
          ).map(([key, title, text]) => (
            <div className="settings-row" key={key}>
              <div>
                <strong>{title}</strong>
                <p>{text}</p>
              </div>
              <Toggle
                label={title}
                checked={notify[key]}
                onChange={(v) => {
                  setNotify({ ...notify, [key]: v });
                  setSaved(true);
                }}
              />
            </div>
          ))}
          <p className="note" role="status">
            {saved ? "Saved for this demo session. No emails are sent." : "Demo only: no emails are sent."}
          </p>
        </Card>

        <Card title="Value assumptions" subtitle="Estimated values used across the dashboard">
          <ul className="rank-list">
            {SERVICES.map((s) => (
              <li key={s.id}>
                <span>{s.name}</span>
                <span className="num">{gbp(s.price)}</span>
              </li>
            ))}
          </ul>
          <p className="note" style={{ marginTop: 14 }}>
            Workshop values are typical prices. Sales pipeline uses each car's advertised price. Neither is collected revenue.
          </p>
        </Card>

        <Card title="Demo controls" subtitle="For presenting the prototype">
          <div className="settings-row">
            <div>
              <strong>Simulate a connection error</strong>
              <p>Shows the error state on every page until you retry.</p>
            </div>
            <Toggle label="Simulate a connection error" checked={simulateError} onChange={setSimulateError} />
          </div>
          <div className="settings-row">
            <div>
              <strong>Slow loading</strong>
              <p>Makes date range changes take longer, to show the loading state.</p>
            </div>
            <Toggle label="Slow loading" checked={slowLoading} onChange={setSlowLoading} />
          </div>
          <div className="settings-row">
            <div>
              <strong>Reset the demo</strong>
              <p>Clears planned insights, contacted leads, recommendation edits and demo switches.</p>
            </div>
            <button type="button" className="btn" onClick={resetDemo}>
              Reset
            </button>
          </div>
          <p className="note">
            All data is fictional and generated in the browser. Contact details use example.com and Ofcom's reserved 07700 900xxx
            numbers.
          </p>
        </Card>
      </div>
    </>
  );
}
