type StockCount = { available: number; writtenOff: number };

export function CoverageSummary({ blankets, jackets, outstanding, reserved, delivered, requestCount }: {
  blankets: StockCount; jackets: StockCount; outstanding: number; reserved: number; delivered: number; requestCount: number;
}) {
  const cards = [
    { label: "Ready to give", value: `${blankets.available} blankets · ${jackets.available} jackets`, detail: "Available at collection points" },
    { label: "Still needed", value: `${outstanding} items`, detail: `Across ${requestCount} active requests` },
    { label: "Set aside", value: `${reserved} items`, detail: "Reserved for deliveries" },
    { label: "Delivered", value: `${delivered} items`, detail: "Recorded deliveries" },
  ];
  return <section aria-label="Supply and demand summary" className="mb-8 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
    {cards.map((card) => <div key={card.label} className="dashboard-card rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
      <p className="text-xs font-semibold text-stone-600">{card.label}</p>
      <p className="mt-2 text-lg font-bold tabular-nums text-stone-900 sm:text-xl">{card.value}</p>
      <p className="mt-1 text-xs text-stone-500">{card.detail}</p>
    </div>)}
  </section>;
}
