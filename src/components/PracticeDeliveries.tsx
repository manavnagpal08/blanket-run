"use client";

import { useState } from "react";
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

export function PracticeDeliveries({
  claims,
  points = [],
  shelters = [],
  requests = [],
  inventory = [],
  referenceNow,
  focusRing = "",
  onTransition,
  onClaimCoverage,
  onOpenTonightsNeeds,
}: {
  claims: Claim[];
  points?: CollectionPoint[];
  shelters?: Shelter[];
  requests?: ShelterRequest[];
  inventory?: InventoryRecord[];
  referenceNow?: Date;
  focusRing?: string;
  onTransition: (id: string, status: Exclude<ClaimStatus, "CLAIMED">) => void;
  onClaimCoverage?: (input: {
    collectionPointId: string;
    shelterId: string;
    requestId: string;
    lines: ClaimLine[];
  }) => Promise<void>;
  onOpenTonightsNeeds?: () => void;
}) {
  const [ackLabelByClaim, setAckLabelByClaim] = useState<Record<string, string>>({});

  return (
    <DeliveriesWorkspace
      mode="sample"
      claims={claims}
      points={points}
      shelters={shelters}
      requests={requests}
      inventory={inventory}
      referenceNow={referenceNow}
      viewerRole="coordinator"
      submitting={false}
      focusRing={focusRing}
      ackLabelByClaim={ackLabelByClaim}
      setAckLabelByClaim={setAckLabelByClaim}
      handleTransitionClaim={async (id, status) => {
        onTransition(id, status);
      }}
      handleClaimCoverage={onClaimCoverage}
      onOpenTonightsNeeds={onOpenTonightsNeeds}
    />
  );
}
