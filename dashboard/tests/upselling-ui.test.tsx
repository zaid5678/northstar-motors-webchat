import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { axe } from "jest-axe";
import { describe, expect, it } from "vitest";
import { App } from "../src/App";
import { DEMO_RECOMMENDATIONS, aggregateRecommendations, upsellingSummary } from "../src/data/upselling";

async function open() {
  window.location.hash = "#/upselling";
  const user = userEvent.setup();
  const view = render(<App />);
  await screen.findByRole("heading", { level: 2, name: "Upselling Performance" });
  await waitFor(() => expect(document.querySelector('[aria-label="Loading dashboard"]')).toBeNull());
  return { user, view };
}

describe("upselling performance page", () => {
  it("shows KPIs that reconcile with the recommendation table", async () => {
    await open();
    const summary = upsellingSummary(aggregateRecommendations("30d"));

    expect(screen.getByRole("button", { name: new RegExp(`Recommendations shown: ${summary.shown}`) })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: new RegExp(`Accepted: ${summary.accepted}`) })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: new RegExp(`Declined: ${summary.declined}`) })).toBeInTheDocument();
    const table = screen.getByRole("table", { name: "Recommendation performance" });
    expect(within(table).getAllByRole("row")).toHaveLength(DEMO_RECOMMENDATIONS.length + 1);
  });

  it("searches, filters, and sorts recommendations", async () => {
    const { user } = await open();
    await user.selectOptions(screen.getByLabelText("Filter recommendations by service category"), "Tyres");
    const table = screen.getByRole("table", { name: "Recommendation performance" });
    expect(within(table).getAllByRole("row")).toHaveLength(2);
    expect(within(table).getByText(/Tyre replacement to Wheel alignment check/)).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText("Filter recommendations by service category"), "All");
    await user.type(screen.getByLabelText("Search recommendations"), "battery");
    expect(within(table).getAllByRole("row")).toHaveLength(3);

    await user.clear(screen.getByLabelText("Search recommendations"));
    await user.selectOptions(screen.getByLabelText("Sort recommendations"), "acceptance-high");
    const first = within(table).getAllByRole("row")[1];
    expect(first).toHaveTextContent(/Interim service to MOT/);
  });

  it("shows detail, history, and saves recommendation edits for the app session", async () => {
    const { user } = await open();
    const rec = DEMO_RECOMMENDATIONS.find((item) => item.id === "mot-interim")!;
    await user.click(screen.getByRole("button", { name: `View ${rec.originalService} to ${rec.recommendedService} details` }));

    const panel = screen.getByRole("dialog", { name: `${rec.originalService} to ${rec.recommendedService}` });
    expect(within(panel).getByRole("heading", { name: "Acceptance by week" })).toBeInTheDocument();
    expect(within(panel).getByRole("log", { name: "Fictional recommendation conversation" }))
      .toHaveTextContent("Customer:");
    await user.clear(within(panel).getByLabelText("Recommendation wording"));
    await user.type(within(panel).getByLabelText("Recommendation wording"), "Ask about an interim service.");
    await user.selectOptions(within(panel).getByLabelText("Priority"), "5");
    await user.click(within(panel).getByRole("button", { name: "Save changes" }));
    expect(within(panel).getByRole("status")).toHaveTextContent("Saved for this demo session");
    expect(within(panel).getByLabelText("Priority")).toHaveValue("5");

    await user.click(screen.getByRole("link", { name: "Settings" }));
    await screen.findByRole("heading", { level: 2, name: "Settings" });
    await user.click(screen.getByRole("button", { name: "Reset" }));
    await user.click(screen.getByRole("link", { name: "Upselling Performance" }));
    await screen.findByRole("heading", { level: 2, name: "Upselling Performance" });
    await user.click(screen.getByRole("button", { name: `View ${rec.originalService} to ${rec.recommendedService} details` }));
    const resetPanel = screen.getByRole("dialog", { name: `${rec.originalService} to ${rec.recommendedService}` });
    expect(within(resetPanel).getByLabelText("Priority")).toHaveValue(String(rec.priority));
    expect(within(resetPanel).getByLabelText("Recommendation wording")).toHaveValue(rec.recommendationText);
  });

  it("compares two recommendations and controls whether a demo recommendation is enabled", async () => {
    const { user } = await open();
    const first = DEMO_RECOMMENDATIONS.find((item) => item.id === "mot-interim")!;
    const second = DEMO_RECOMMENDATIONS.find((item) => item.id === "tyres-alignment")!;
    await user.click(screen.getByRole("checkbox", { name: `Compare ${first.originalService} to ${first.recommendedService}` }));
    await user.click(screen.getByRole("checkbox", { name: `Compare ${second.originalService} to ${second.recommendedService}` }));
    expect(screen.getByRole("region", { name: "Recommendation comparison" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: `View ${first.originalService} to ${first.recommendedService} details` }));
    const panel = screen.getByRole("dialog", { name: `${first.originalService} to ${first.recommendedService}` });
    const toggle = within(panel).getByRole("switch", { name: `Enable ${first.originalService} to ${first.recommendedService}` });
    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-checked", "false");
  });

  it("has no detected accessibility issues", async () => {
    const { view } = await open();
    expect(await axe(view.container)).toHaveNoViolations();
  });
});
