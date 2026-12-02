const whole = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0 });

export const num = (n: number) => whole.format(n);

export function gbp(n: number, opts: { pence?: boolean; compact?: boolean } = {}): string {
  if (opts.compact && Math.abs(n) >= 10_000) {
    const m = Math.abs(n) >= 1_000_000;
    const v = m ? n / 1_000_000 : n / 1_000;
    return `£${v.toLocaleString("en-GB", { maximumFractionDigits: m ? 2 : 1 })}${m ? "m" : "k"}`;
  }
  return n.toLocaleString("en-GB", {
    style: "currency",
    currency: "GBP",
    minimumFractionDigits: opts.pence ? 2 : 0,
    maximumFractionDigits: opts.pence ? 2 : 0,
  });
}

export const pct = (n: number, digits = 1) => `${(n * 100).toFixed(digits)}%`;

export function signedPct(n: number | null): string {
  if (n === null || !Number.isFinite(n)) return "—";
  const v = (n * 100).toFixed(1);
  return `${n > 0 ? "+" : n < 0 ? "−" : ""}${v.replace("-", "")}%`;
}

const dateFmt = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/London" });
const dateTimeFmt = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" });
const timeFmt = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" });
const longFmt = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Europe/London" });

export const date = (d: Date) => dateFmt.format(d);
export const dateTime = (d: Date) => dateTimeFmt.format(d);
export const time = (d: Date) => timeFmt.format(d);
export const longDate = (d: Date) => longFmt.format(d);
