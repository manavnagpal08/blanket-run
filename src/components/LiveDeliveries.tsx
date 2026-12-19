"use client";

import type { Dispatch, FormEvent, SetStateAction } from "react";
import type {
  Claim,
  ClaimLine,
  ClaimStatus,
  CollectionPoint,
  InventoryRecord,
  Shelter,
  ShelterRequest,
} from "@/lib/types";
import { DeliveriesWorkspace } from "./DeliveriesWorkspace";

interface Props {
  liveClaims: Claim[];
  livePoints: CollectionPoint[];
  liveShelters: Shelter[];
  liveRequests: ShelterRequest[];
  liveInventory?: InventoryRecord[];
  referenceNow?: Date;
  snapshotRecent?: boolean;
  viewerRole: "coordinator" | "volunteer" | null;
  viewerSubject?: string | null;
  submitting: boolean;
  focusRing: string;
  ackLabelByClaim: Record<string, string>;
  setAckLabelByClaim: Dispatch<SetStateAction<Record<string, string>>>;
  handleTransitionClaim: (
    id: string,
    status: Exclude<ClaimStatus, "CLAIMED">,
  ) => Promise<void>;
  handleClaimCoverage?: (input: {
    collectionPointId: string;
    shelterId: string;
    requestId: string;
    lines: ClaimLine[];
  }) => Promise<void>;
  handlePartialReceipt: (
    event: FormEvent<HTMLFormElement>,
    claim: Claim,
  ) => Promise<void>;
  handleReconciliation: (
    event: FormEvent<HTMLFormElement>,
    claim: Claim,
  ) => Promise<void>;
  onOpenTonightsNeeds?: () => void;
}

export function LiveDeliveries({
  liveClaims,
  livePoints,
  liveShelters,
  liveRequests,
  liveInventory,
  referenceNow,
  snapshotRecent,
  viewerRole,
  viewerSubject,
  submitting,
  focusRing,
  ackLabelByClaim,
  setAckLabelByClaim,
  handleTransitionClaim,
  handleClaimCoverage,
  handlePartialReceipt,
  handleReconciliation,
  onOpenTonightsNeeds,
}: Props) {
  return (
    <DeliveriesWorkspace
      mode="live"
      claims={liveClaims}
      points={livePoints}
      shelters={liveShelters}
      requests={liveRequests}
      inventory={liveInventory}
      referenceNow={referenceNow}
      snapshotRecent={snapshotRecent}
      viewerRole={viewerRole}
      viewerSubject={viewerSubject}
      submitting={submitting}
      focusRing={focusRing}
      ackLabelByClaim={ackLabelByClaim}
      setAckLabelByClaim={setAckLabelByClaim}
      handleTransitionClaim={handleTransitionClaim}
      handleClaimCoverage={handleClaimCoverage}
      handlePartialReceipt={handlePartialReceipt}
      handleReconciliation={handleReconciliation}
      onOpenTonightsNeeds={onOpenTonightsNeeds}
    />
  );
}
