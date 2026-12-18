# Blanket Run — Sub-3-Minute Demo Script

**Total target length:** ~2 minutes 45 seconds.  
**Pre-demo note to state clearly:** All organization names shown are fictional demo data. The app runs locally against real AWS DynamoDB (`us-east-1`, table `blanket-run`) with Cognito coordinator and volunteer roles in a single-organization demo. Do not show passwords or credentials in the recording.

---

## 0:00 – 0:25 | Tonight's Coverage & Stale Request
- **Show:** Open `http://localhost:3000` in **Sample Demo** mode first.
- **Point out:**
  - The **"Fictional Sample Data"** banner and separate **Available Stock**, **Outstanding Need**, **Reserved**, and **Delivered** cards.
  - Ranked urgent requests, the explicit **"Why this order"** explanation, and the **Needs reconfirmation (>24h)** warning on Cedar Street Warming Center (30 blankets / 5 jackets vs 20 blankets / 10 jackets → 20/5 suggested cover, 5 jackets shortage).
  - Click **Reconfirm Need (Sample)** to show the warning clears without hiding the request.

## 0:25 – 1:10 | Live AWS: Volunteer Claim & Competing-Claim Protection
- **Show:** Switch to **Live AWS** in the top bar (two browser tabs open side-by-side, using fictional shelter/point names).
- **Action:**
  - In Tab 1, show a Collection Point with `20 blankets` and a Shelter requesting `20 blankets`.
  - Click **Reserve Suggested Pickup (20 units)** in Tab 1 → succeeds (`Reserved 20 blankets in DynamoDB`).
  - Immediately click **Reserve Suggested Pickup (20 units)** in Tab 2 (before refreshing) → Tab 2 displays the **`409 Conflict`** message and refreshes with `0` available, proving no double-booking or partial writes.

## 1:10 – 2:15 | Coordinator Exception Queue & Changed Need After Pickup
- **Action (Pre-pickup `CLAIMED` flow):**
  - Propose reducing `blankets` to `10` while `20` are `CLAIMED` → the **Coordinator Exception Queue** shows `1 unresolved` with current (`20`), proposed (`10`), reserved (`20`), and the `CLAIMED` pickup.
  - Explain the effect shown on the card, click **Cancel Claim to Release**, then click **Retry Proposed Reduction (20 → 10)** → resolves cleanly.
- **Action (Post-pickup `PICKED_UP` flow):**
  - Reserve `10 blankets` again, click **Mark Picked Up** (`CLAIMED → PICKED_UP`), then propose reducing `blankets` to `5`.
  - Reload (`F5`) to show the **Coordinator Exception Queue** entry persists from DynamoDB.
  - **Point out honestly:** Because the claim is `PICKED_UP`, the app **does not** auto-cancel, reroute, send any notification, or mark the issue resolved—the coordinator must contact the volunteer manually (or explicitly click **Withdraw Proposal** if the shelter keeps the original `10`).

## 2:15 – 2:45 | Real AWS Verification & Honest Limitations
- **Show:** Briefly show the `blanket-run` DynamoDB table in `us-east-1` and the transaction code or the real concurrency test. Explain which evidence is being shown.
- **Optional if time permits:** On a separate prepared pickup, record a partial self-reported receipt and show how the coordinator accounts for the remainder as returned or written off. Do not imply that the receipt independently verifies delivery.
- **Optional:** Show the coordinator's CSV needs snapshot or the urgent/stale request filter if the recorded demo remains under three minutes.
- **Close:** State clearly that this is a local single-organization demo; organization isolation and production-grade security are not implemented.
