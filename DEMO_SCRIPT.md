# RELAY — The Blanket Run: 2:40 demo script

Record under three minutes. All names and quantities are fictional. Practice mode runs in the browser; show the live AWS mode separately and do not imply practice changes persist to AWS. Hide passwords, tokens, account identifiers and private console details.

## Before recording

1. Open https://blanket-run-1gobed.amplify.app/ and choose **Try the fictional demo**. Refresh for the initial fictional data. Increase browser zoom if needed for legibility.
2. In a separate browser window, sign in as the coordinator *before* recording; keep credentials and any password manager popup off screen. Open the live dashboard and the coordinator's Activity & system details view. Check that the live data is fictional.
3. Run `npx vitest run src/lib/db/claims.test.ts` with valid local AWS credentials and leave the result visible if you plan to show concurrency evidence. Rehearse first; do not claim to show a race if you only show a test result.
4. Record the screen and your own narration. Do not show AWS account IDs, credentials, or real organization data.

## 0:00–0:20 — Problem and promise

**Show:** Tonight’s needs in practice mode.

**Say:** “On a cold night, coordinators need to know what shelters still need, what volunteers have picked up, and whether the same blankets have already been promised. RELAY helps them make those decisions from one place.”

## 0:20–0:50 — Understand the situation

**Show:** Ready to give, Still needed, Set aside and Delivered; expand **View priority distribution** and select a shelter. Point to **Why this order** and the stale or overdue warning.

**Say:** “This is fictional practice data. RELAY ranks the requests, explains the order, and gives a shared-stock plan: it counts available items once and shows the remaining shortfall. This is a planning suggestion, not an automatic reservation or route.”

## 0:50–1:35 — The hard part: need changes in transit

**Show:** Select **Riverbend Overnight Shelter (Sample)**. Under **Adjust requested need**, keep blankets selected, enter **5**, then click **Propose Need**. Open **Needs attention** and show the conflict and the picked-up claim.

**Say:** “Four blankets are already reserved and two have been delivered. When the shelter’s request drops to five, that is below the six already committed. RELAY blocks the reduction and shows the affected pickup for coordinator review. The coordinator must contact the volunteer; the app does not automatically notify or reroute them.”

## 1:35–2:05 — Delivery and accounting

**Show:** Open **Deliveries**; show the in-progress pickup and the completed sample delivery. If you have rehearsed a receipt in live mode, show the receipt and its quantities; otherwise describe only what is visible.

**Say:** “The delivery workspace keeps pickup status and recorded delivery quantities visible. A coordinator can record partial receipts and account for the remainder. Receipts are self-reported, so this does not independently prove delivery.”

## 2:05–2:30 — Real AWS and concurrency evidence

**Show:** Switch to the already-signed-in organisation workspace window; show the live dashboard and Activity & system details / health status. Show the successful `claims.test.ts` result if you ran it; show the source test name if it is legible.

**Say:** “The deployed app runs on AWS Amplify. Cognito handles sign-in, and DynamoDB stores the live data. A conditional transaction reserves stock and shelter demand together. This integration test exercises competing claims against AWS so the same units cannot be reserved twice.”

## 2:30–2:40 — Close

**Show:** Return to the dashboard and the URL.

**Say:** “RELAY helps volunteers see the need, reserve supplies safely, and respond when the situation changes.”

## Recording and upload checklist

- Record one clear take or edit the clips into one video shorter than 3:00; target 2:40 and leave a buffer.
- Show working behavior, not slides alone. Keep practice and live AWS labels visible when switching.
- Upload to YouTube as **unlisted** or **public**. Test the exact video URL in a signed-out/private browser.
- Keep the public repository, short writeup, video URL, and team information ready for the submission form. Do not publish passwords or AWS credentials.
- If a step fails during the recording, do not claim it succeeded. Use a verified fallback or re-record.
