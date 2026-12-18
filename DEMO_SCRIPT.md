# Blanket Run — Sub-3-Minute Demo Script

**Total target length:** ~2 minutes 40 seconds.  
**Pre-demo note to state clearly:** All organization names shown are fictional demo data, and authentication/authorization (Phase 4) is not yet implemented, so the app is running locally against real AWS DynamoDB (`us-east-1`, table `blanket-run`).

---

## 0:00 – 0:25 | Tonight's Coverage & Stale Request
- **Show:** Open `http://localhost:3000` in **Sample Demo** mode first.
- **Point out:**
  - The **"Fictional Sample Data"** banner and separate **Available Stock**, **Outstanding Need**, **Reserved**, and **Delivered** cards.
  - Ranked #1/#2 urgent requests, the explicit **"Why this order"** explanation, and the **Needs reconfirmation (>24h)** warning on Cedar Street Warming Center (30 blankets / 5 jackets vs 20 blankets / 10 jackets → 20/5 suggested cover, 5 jackets shortage).
  - Click **Reconfirm Need (Sample)** to show the warning clears without hiding the request.

## 0:25 – 1:15 | Live AWS: Volunteer Claim & Competing-Claim Protection
- **Show:** Switch to **Live AWS** in the top bar (two browser tabs open side-by-side).
- **Action:**
  - In Tab 1, show a Collection Point with `20 blankets` and a Shelter requesting `20 blankets`.
  - Click **Reserve Suggested Pickup (20 units)** in Tab 1 → succeeds (`Reserved 20 blankets in DynamoDB`).
  - Immediately click **Reserve Suggested Pickup (20 units)** in Tab 2 (before refreshing) → Tab 2 displays the **`409 Conflict`** message and refreshes with `0` available, proving no double-booking or partial writes.

## 1:15 – 2:05 | Changed Need After Pickup & Coordinator Review Warning
- **Action:**
  - In **Volunteer Claims & Delivery Status**, click **Mark Picked Up** (`CLAIMED → PICKED_UP`).
  - On the request card under **Adjust requested need**, enter `10` for `blankets` and click **Propose Need**.
- **Point out:**
  - The persisted **"Coordinator review needed (blankets)"** alert: `proposed 10, but 20 already committed (including PICKED_UP stock)`.
  - Explicitly note: the app does **not** silently alter counts, auto-cancel, or claim a notification was sent—it flags manual volunteer coordination.
  - Reload the browser (`F5`) to show the review warning persists from DynamoDB.

## 2:05 – 2:40 | Actual AWS Integration & Wrap-Up
- **Show:**
  - Click **Mark Delivered** on the `PICKED_UP` claim → **Reserved** moves to **Delivered**.
  - Briefly show the AWS Console / CLI `blanket-run` DynamoDB table in `us-east-1` (or `npm test` output) confirming real `TransactWriteItems` persistence.
- **Close:** State honestly that Phase 4 Cognito authentication is the next step before any public deployment.
