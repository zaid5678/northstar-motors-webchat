import { useEffect, useState } from "react";
import { useApp } from "../app-state";
import { Segmented } from "../components/ui";
import { GRANULARITIES, GRANULARITY_LABEL, type Granularity, defaultGranularity, rangeOf } from "../data/metrics";

/** Chart granularity that falls back to a sensible default when the range no longer allows it. */
export function useGranularity(): [Granularity, (g: Granularity) => void] {
  const { range } = useApp();
  const [g, setG] = useState<Granularity>(defaultGranularity(range));
  useEffect(() => {
    if (!GRANULARITIES[range].includes(g)) setG(defaultGranularity(range));
  }, [range, g]);
  return [GRANULARITIES[range].includes(g) ? g : defaultGranularity(range), setG];
}

export function GranularityControl({ value, onChange }: { value: Granularity; onChange: (g: Granularity) => void }) {
  const { range } = useApp();
  const allowed = GRANULARITIES[range];
  return (
    <Segmented
      label="Group by"
      value={value}
      onChange={onChange}
      options={(["day", "week", "month"] as Granularity[]).map((g) => ({
        value: g,
        label: GRANULARITY_LABEL[g],
        disabled: !allowed.includes(g),
        title: allowed.includes(g) ? undefined : `Not available for ${rangeOf(range).label.toLowerCase()}`,
      }))}
    />
  );
}

export function PageHead({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div>
      <h2 className="page-title">{title}</h2>
      {children && <p className="subtitle" style={{ marginTop: 4 }}>{children}</p>}
    </div>
  );
}

export const periodLabel = (range: Parameters<typeof rangeOf>[0]) => `vs previous ${rangeOf(range).short}`;
