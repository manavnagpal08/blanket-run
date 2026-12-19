import type { ClaimStatus } from "./types";

const labels: Record<ClaimStatus, string> = {
  CLAIMED: "Ready for pickup",
  PICKED_UP: "Picked up",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled",
  RECONCILED: "Delivery accounted for",
};

export function deliveryStatusLabel(status: ClaimStatus): string {
  return labels[status];
}
