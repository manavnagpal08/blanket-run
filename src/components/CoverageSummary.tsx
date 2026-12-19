import { BookmarkIcon, CheckCircleIcon, LayersIcon, PackageIcon } from "./Icons";

type StockCount = { available: number; writtenOff: number };

export function CoverageSummary({ blankets, jackets, outstanding, reserved, delivered, requestCount }: {
  blankets: StockCount; jackets: StockCount; outstanding: number; reserved: number; delivered: number; requestCount: number;
}) {
  const cards = [
    {
      label: "Ready to give",
      value: `${blankets.available} blankets · ${jackets.available} jackets`,
      detail: "Available at collection points",
      icon: <PackageIcon className="h-4 w-4 text-[#166534]" />,
      surface: "bg-[#f1f8f2] border-[#d3e6d6]",
      iconBg: "bg-[#e0f0e3] ring-1 ring-[#c8e2cd]",
      accent: "border-t-[3px] border-t-[#2e8b57]",
    },
    {
      label: "Still needed",
      value: `${outstanding} items`,
      detail: `Across ${requestCount} active requests`,
      icon: <LayersIcon className="h-4 w-4 text-[#a16207]" />,
      surface: "bg-[#fef7e0] border-[#f0e0a8]",
      iconBg: "bg-[#faebc0] ring-1 ring-[#ecd58e]",
      accent: "border-t-[3px] border-t-[#eab308]",
    },
    {
      label: "Set aside",
      value: `${reserved} items`,
      detail: "Reserved for deliveries",
      icon: <BookmarkIcon className="h-4 w-4 text-[#166534]" />,
      surface: "bg-[#f2f8f3] border-[#d5e6d8]",
      iconBg: "bg-[#e2f0e4] ring-1 ring-[#cae1cd]",
      accent: "border-t-[3px] border-t-[#4e9a6a]",
    },
    {
      label: "Delivered",
      value: `${delivered} items`,
      detail: "Recorded deliveries",
      icon: <CheckCircleIcon className="h-4 w-4 text-[#166534]" />,
      surface: "bg-[#f2f8f3] border-[#d5e6d8]",
      iconBg: "bg-[#e2f0e4] ring-1 ring-[#cae1cd]",
      accent: "border-t-[3px] border-t-[#2f855a]",
    },
  ];

  return (
    <section
      aria-label="Supply and demand summary"
      className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4"
    >
      {cards.map((card) => (
        <div
          key={card.label}
          className={`flex flex-col justify-between rounded-2xl border px-4 py-3.5 shadow-[0_1px_2px_rgba(20,40,25,0.04)] transition-colors ${card.surface} ${card.accent}`}
        >
          <div className="flex items-center gap-2.5">
            <span
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${card.iconBg}`}
            >
              {card.icon}
            </span>
            <p className="text-xs font-semibold text-stone-700">{card.label}</p>
          </div>
          <p className="mt-2.5 text-base font-bold leading-snug tracking-tight tabular-nums text-stone-900 xl:text-[17px]">
            {card.value}
          </p>
          <p className="mt-1 text-[11px] font-medium text-stone-600">{card.detail}</p>
        </div>
      ))}
    </section>
  );
}

