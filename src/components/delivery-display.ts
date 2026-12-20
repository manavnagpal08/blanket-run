import type { ClaimLine, ClaimStatus } from "@/lib/types";

export function shortClaimCode(id: string): string {
  const cleaned = id.replace(/^claim-(sample-)?/i, "");
  if (cleaned.length <= 8) return `#${cleaned.toUpperCase()}`;
  return `#${cleaned.slice(-6).toUpperCase()}`;
}

export function formatShortTime(iso?: string): string {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleTimeString([], {
      hour: "numeric",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

export function formatItemsLine(lines: ClaimLine[]): string {
  return lines
    .map((l) => {
      const label =
        l.itemType === "blankets"
          ? l.quantity === 1
            ? "Blanket"
            : "Blankets"
          : l.quantity === 1
            ? "Jacket"
            : "Jackets";
      return `${l.quantity} ${label}`;
    })
    .join(" · ");
}

export function statusPillMeta(status: ClaimStatus): {
  label: string;
  classes: string;
  icon: "progress" | "scheduled" | "completed" | "cancelled";
} {
  switch (status) {
    case "PICKED_UP":
      return {
        label: "In Progress",
        classes: "bg-[#dff3e2] text-[#14532d] ring-1 ring-[#bfe3c5]",
        icon: "progress",
      };
    case "CLAIMED":
      return {
        label: "Scheduled",
        classes: "bg-[#fef2c2] text-[#854d0e] ring-1 ring-[#eed889]",
        icon: "scheduled",
      };
    case "DELIVERED":
    case "RECONCILED":
      return {
        label: "Completed",
        classes: "bg-[#dcf5e1] text-[#166534] ring-1 ring-[#b8e2c1]",
        icon: "completed",
      };
    case "CANCELLED":
      return {
        label: "Cancelled",
        classes: "bg-[#fce6e6] text-[#991b1b] ring-1 ring-[#f4c7c7]",
        icon: "cancelled",
      };
  }
}
