import { Component, type ReactNode, useEffect, useState } from "react";
import { AppProvider, PAGES, type PageId, useApp, useRoute } from "./app-state";
import { Icon, type IconName } from "./components/Icon";
import { ErrorState, LoadingState } from "./components/ui";
import { BUSINESS, TODAY } from "./data/demo";
import { longDate, time } from "./data/format";
import { RANGES, type RangeKey, leadsIn, WON } from "./data/metrics";
import { ChatbotPage } from "./pages/Chatbot";
import { InsightsPage } from "./pages/Insights";
import { LeadsPage } from "./pages/Leads";
import { OverviewPage } from "./pages/Overview";
import { SalesPage } from "./pages/Sales";
import { ServicesPage } from "./pages/Services";
import { SettingsPage } from "./pages/Settings";
import { UpsellingPage } from "./pages/Upselling";

const PAGE_COMPONENT: Record<PageId, () => ReactNode> = {
  overview: OverviewPage,
  sales: SalesPage,
  services: ServicesPage,
  leads: LeadsPage,
  chatbot: ChatbotPage,
  upselling: UpsellingPage,
  insights: InsightsPage,
  settings: SettingsPage,
};

function greeting(d: Date): string {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone: "Europe/London" }).format(d));
  return hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
}

function Sidebar({ open, onNavigate, page }: { open: boolean; onNavigate: () => void; page: PageId }) {
  const { range } = useApp();
  const followUps = leadsIn(range).filter((l) => !WON.includes(l.status)).length;
  return (
    <nav className="sidebar" data-open={open} aria-label="Dashboard">
      <a className="brand" href="#/overview" onClick={onNavigate}>
        <span className="brand-mark">
          <Icon name="star" size={16} />
        </span>
        <span>
          <span className="brand-name">{BUSINESS.name}</span>
          <br />
          <span className="brand-sub">Chat sales dashboard</span>
        </span>
      </a>
      <div className="nav-label">Analytics</div>
      {PAGES.slice(0, 7).map((p) => (
        <a key={p.id} className="nav-item" href={`#/${p.id}`} aria-current={p.id === page ? "page" : undefined} onClick={onNavigate}>
          <Icon name={p.icon as IconName} />
          {p.label}
          {p.id === "leads" && followUps > 0 && (
            <span className="count" aria-label={`${followUps} to follow up`}>
              {followUps}
            </span>
          )}
        </a>
      ))}
      <div className="nav-label">Account</div>
      <a className="nav-item" href="#/settings" aria-current={page === "settings" ? "page" : undefined} onClick={onNavigate}>
        <Icon name="settings" />
        Settings
      </a>
      <div className="sidebar-foot">
        <strong>
          <span className="live-dot" aria-hidden="true" /> Chat assistant online
        </strong>
        Answering customers on northstarmotors.co.uk, 24/7.
      </div>
    </nav>
  );
}

function Header() {
  const { selectedRange, setRange, refreshing } = useApp();
  return (
    <header className="header">
      <div>
        <h1 className="greeting">
          {greeting(TODAY)}, {BUSINESS.manager.name.split(" ")[0]}
        </h1>
        <p className="subtitle">
          {BUSINESS.name} · {BUSINESS.tagline} · {longDate(TODAY)}
        </p>
      </div>
      <div className="header-tools">
        <label className="sr-only" htmlFor="range">
          Date range
        </label>
        <select id="range" className="select" value={selectedRange} onChange={(e) => setRange(e.target.value as RangeKey)}>
          {RANGES.map((r) => (
            <option key={r.key} value={r.key}>
              {r.label}
            </option>
          ))}
        </select>
        <span className="updated" aria-live="polite">
          <Icon name={refreshing ? "refresh" : "clock"} size={14} />
          {refreshing ? "Updating…" : `Updated today at ${time(TODAY)}`}
        </span>
        <button type="button" className="avatar" aria-label={`${BUSINESS.manager.name}, ${BUSINESS.manager.role}`} title={BUSINESS.manager.name}>
          {BUSINESS.manager.initials}
        </button>
      </div>
    </header>
  );
}

class Boundary extends Component<{ children: ReactNode; resetKey: string }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidUpdate(prev: { resetKey: string }) {
    if (prev.resetKey !== this.props.resetKey && this.state.failed) this.setState({ failed: false });
  }
  render() {
    return this.state.failed ? <ErrorState onRetry={() => this.setState({ failed: false })} /> : this.props.children;
  }
}

function Content({ page }: { page: PageId }) {
  const { simulateError, setSimulateError, refreshing } = useApp();
  const [booting, setBooting] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => setBooting(false), 450);
    return () => clearTimeout(t);
  }, []);
  if (booting) return <LoadingState />;
  if (simulateError && page !== "settings") {
    return (
      <div className="card">
        <ErrorState onRetry={() => setSimulateError(false)} />
      </div>
    );
  }
  const Page = PAGE_COMPONENT[page];
  return (
    <div className="page reveal" aria-busy={refreshing} key={page}>
      <Page />
    </div>
  );
}

function Shell() {
  const { page } = useRoute();
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => {
    document.title = `${PAGES.find((p) => p.id === page)!.label} · ${BUSINESS.name} chat dashboard (demo)`;
    window.scrollTo?.(0, 0);
  }, [page]);
  return (
    <div className="shell">
      <Sidebar open={menuOpen} page={page} onNavigate={() => setMenuOpen(false)} />
      {menuOpen && <div className="scrim" style={{ zIndex: 55 }} onClick={() => setMenuOpen(false)} />}
      <div style={{ minWidth: 0 }}>
        <div className="topbar">
          <button type="button" className="btn btn-ghost" aria-label="Open menu" aria-expanded={menuOpen} onClick={() => setMenuOpen(true)}>
            <Icon name="menu" />
          </button>
          <strong className="brand-name" style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <span className="brand-mark" style={{ width: 26, height: 26 }}>
              <Icon name="star" size={13} />
            </span>
            {BUSINESS.name}
          </strong>
          <span style={{ width: 40 }} />
        </div>
        <main className="main" id="main">
          <div className="demo-banner" role="note">
            <Icon name="alert" size={16} />
            <span>
              <strong>Demo data.</strong> Customers, conversations and figures are fictional, to show what the chat could report.
              Money figures are estimates, not collected revenue.
            </span>
          </div>
          <Header />
          <Boundary resetKey={page}>
            <Content page={page} />
          </Boundary>
        </main>
      </div>
    </div>
  );
}

export function App({ initialRange }: { initialRange?: RangeKey } = {}) {
  return (
    <AppProvider initialRange={initialRange}>
      <Shell />
    </AppProvider>
  );
}
