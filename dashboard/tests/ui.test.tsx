import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { axe } from "jest-axe";
import { describe, expect, it } from "vitest";
import { App } from "../src/App";
import { leadsIn, summaryFor, WON } from "../src/data/metrics";

async function open(hash = "#/overview") {
  window.location.hash = hash;
  const user = userEvent.setup();
  const view = render(<App />);
  // The app shows a loading skeleton first, as a real dashboard fetching data would.
  await screen.findByRole("heading", { level: 1 }, { timeout: 2000 });
  await waitFor(() => expect(document.querySelector('[aria-label="Loading dashboard"]')).toBeNull(), { timeout: 2000 });
  return { user, view };
}

const kpi = (label: string) => screen.getByRole("button", { name: new RegExp(`^${label}:`) });

describe("overview", () => {
  it("shows the six headline figures for the last 30 days", async () => {
    await open();
    expect(kpi("Total enquiries")).toHaveTextContent("412");
    expect(kpi("Leads & bookings")).toHaveTextContent("182");
    expect(kpi("Est. workshop value")).toHaveTextContent("£12,450");
    expect(kpi("Est. workshop value")).toHaveTextContent("£144.77");
    expect(kpi("Conversion rate")).toHaveTextContent("44.2%");
    expect(kpi("Lost opportunities")).toHaveTextContent("116");
  });

  it("updates every figure when the date range changes", async () => {
    const { user } = await open();
    await user.selectOptions(screen.getByLabelText("Date range"), "7d");
    const expected = summaryFor("7d").current.enquiries.toString();
    await waitFor(() => expect(kpi("Total enquiries")).toHaveTextContent(expected), { timeout: 2000 });
  });

  it("opens the matching page from a KPI card", async () => {
    const { user } = await open();
    await user.click(kpi("Lost opportunities"));
    expect(await screen.findByRole("heading", { name: "Leads & Opportunities" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Needs follow-up/ })).toHaveAttribute("aria-pressed", "true");
  });

  it("switches the funnel between car sales and workshop", async () => {
    const { user } = await open();
    expect(screen.getByLabelText(/Lead sent to sales: 96/)).toBeInTheDocument();
    const funnel = screen.getByRole("region", { name: "Customer conversion funnel" });
    await user.click(within(funnel).getByRole("radio", { name: "Workshop" }));
    expect(screen.getAllByLabelText(/Confirmed booking: 86/).length).toBeGreaterThan(0);
  });

  it("has a table view for its chart", async () => {
    const { user } = await open();
    const radios = screen.getAllByRole("radio", { name: "Table" });
    await user.click(radios[0]);
    expect(screen.getByRole("columnheader", { name: "Previous period" })).toBeInTheDocument();
  });

  it("has no detectable accessibility problems", async () => {
    const { view } = await open();
    expect(await axe(view.container)).toHaveNoViolations();
  });
});

describe("navigation", () => {
  it("visits every page from the sidebar", async () => {
    const { user } = await open();
    const nav = screen.getByRole("navigation", { name: "Dashboard" });
    for (const [link, heading] of [
      ["Sales Analytics", "Sales Analytics"],
      ["Service Performance", "Service Performance"],
      [/Leads & Opportunities/, "Leads & Opportunities"],
      ["Chatbot Performance", "Chatbot Performance"],
      ["Upselling Performance", "Upselling Performance"],
      ["AI Insights", "AI Insights"],
      ["Settings", "Settings"],
    ] as const) {
      await user.click(within(nav).getByRole("link", { name: link }));
      expect(await screen.findByRole("heading", { level: 2, name: heading })).toBeInTheDocument();
      expect(within(nav).getByRole("link", { name: link })).toHaveAttribute("aria-current", "page");
    }
  });
});

describe("leads", () => {
  it("searches by customer name and opens the lead with its transcript", async () => {
    const { user } = await open("#/leads");
    await user.type(screen.getByLabelText("Search leads"), "James Wilson");
    const row = screen.getByRole("button", { name: "James Wilson" });
    await user.click(row);
    const panel = screen.getByRole("dialog", { name: "James Wilson" });
    expect(within(panel).getAllByText("BMW 3 Series 2019").length).toBeGreaterThan(0);
    expect(within(panel).getByRole("log", { name: /Chat with James Wilson/ })).toBeInTheDocument();
    expect(within(panel).getByText(/estimated from £250/)).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("filters by status, with counts that match the data", async () => {
    const { user } = await open("#/leads");
    const quoted = leadsIn("30d").filter((l) => l.status === "Quote sent").length;
    const chip = screen.getByRole("button", { name: new RegExp(`^Quote sent ${quoted}$`) });
    await user.click(chip);
    expect(screen.getByText(`${quoted} leads shown`)).toBeInTheDocument();
  });

  it("opens filtered from a link", async () => {
    await open("#/leads?status=Quote%20sent");
    expect(screen.getByRole("button", { name: /^Quote sent/ })).toHaveAttribute("aria-pressed", "true");
  });

  it("shows an empty state, and clearing it brings the leads back", async () => {
    const { user } = await open("#/leads");
    await user.type(screen.getByLabelText("Search leads"), "zzzz no such person");
    expect(screen.getByText("No leads match")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    const all = leadsIn("30d").length;
    expect(screen.getByText(`${all} leads shown`)).toBeInTheDocument();
  });

  it("sorts across every page, not just the visible one", async () => {
    const { user } = await open("#/leads");
    await user.click(screen.getByRole("button", { name: /^Est. value/ }));
    const max = Math.max(...leadsIn("30d").map((l) => l.value));
    const firstRow = screen.getAllByRole("row")[1];
    expect(firstRow).toHaveTextContent(`£${max.toLocaleString("en-GB")}`);
  });

  it("marks a lead as contacted", async () => {
    const { user } = await open("#/leads?status=lost");
    const name = leadsIn("30d").filter((l) => !WON.includes(l.status))[0].customer;
    await user.click(screen.getAllByRole("button", { name })[0]);
    await user.click(screen.getByRole("button", { name: /Mark as contacted/ }));
    expect(screen.getByRole("button", { name: /Marked as contacted/ })).toBeDisabled();
  });
});

describe("insights and settings", () => {
  it("plans and dismisses insights, with undo", async () => {
    const { user } = await open("#/insights");
    const card = screen.getByRole("article", { name: "Improve MOT conversions" });
    await user.click(within(card).getByRole("button", { name: /Plan this/ }));
    expect(within(card).getByText("Planned")).toBeInTheDocument();
    await user.click(within(card).getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByRole("article", { name: "Improve MOT conversions" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Restore" }));
    expect(screen.getByRole("article", { name: "Improve MOT conversions" })).toBeInTheDocument();
  });

  it("filters insights by priority", async () => {
    const { user } = await open("#/insights");
    await user.click(screen.getByRole("radio", { name: "Low" }));
    expect(screen.queryByRole("article", { name: "Improve MOT conversions" })).toBeNull();
    expect(screen.getByRole("article", { name: "Increase average booking value" })).toBeInTheDocument();
  });

  it("shows the error state from the demo controls, and recovers", async () => {
    const { user } = await open("#/settings");
    await user.click(screen.getByRole("switch", { name: "Simulate a connection error" }));
    await user.click(within(screen.getByRole("navigation", { name: "Dashboard" })).getByRole("link", { name: "Overview" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("We couldn't load your dashboard");
    await user.click(screen.getByRole("button", { name: /Try again/ }));
    expect(kpi("Total enquiries")).toBeInTheDocument();
  });
});

describe("accessibility on every page", () => {
  for (const page of ["sales", "services", "leads", "chatbot", "upselling", "insights", "settings"]) {
    it(`${page} has no detectable accessibility problems`, async () => {
      const { view } = await open(`#/${page}`);
      expect(await axe(view.container)).toHaveNoViolations();
    });
  }
});
