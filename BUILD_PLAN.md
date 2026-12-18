# Blanket Run — Step-by-step build plan

## 1. Prepare

1. Read `PRD.md` and agree on the coordinator's workflow. Use labeled fictional shelters and collection points.
2. If possible, ask a volunteer whether this workflow is realistic; report feedback honestly.
3. Check AWS account and DynamoDB access, choose a region, configure a budget alert, and check the official hackathon rules.

## 2. Create the project

4. Initialize Next.js and TypeScript in this repository while preserving the planning files. Install AWS SDK v3 DynamoDB clients and a schema validator.
5. Create a DynamoDB table and scoped IAM permissions. Add `.gitignore`, `.env.example` containing names only, and setup instructions. Keep credentials server-side and use the AWS standard credential chain.
6. Implement the models and accounting invariants described in the PRD.

## 3. Build the backend

7. Add validated create/list APIs for collection points, shelters, inventory and requests.
8. Calculate suggested matches and shortages per item and selected collection point.
   Add needed-by time, normal/urgent priority and last confirmation. Sort by priority, deadline and creation time; warn on stale/past-due entries without hiding them. Choose a suggested point by maximum coverage with deterministic ties and show the math.
9. Implement claim creation with one conditional DynamoDB transaction reserving inventory and demand together, plus an idempotency key. Reject conflicts without partial writes.
10. Implement conditional claimed → picked up → delivered transitions and claimed → cancelled. Update inventory and demand atomically and exactly once.
11. Test concurrent claims, identical retries, invalid quantities, invalid transitions and cancellation against a test table; check all accounting invariants.
   For deployed multi-user access, add managed identity, verified server sessions and coordinator/volunteer authorization on each server endpoint and object. Add audit records and validate unauthorized and cross-organization access. For a local-only MVP, use synthetic data and restrict access until security is complete.

## 4. Build the interface

12. Create a mobile-friendly dashboard, inventory and shelter forms, and sample-data labels.
   Make Tonight's Coverage the first screen: urgency, needed-by time, stale warning, outstanding need, stock coverage and reason for each recommendation. Keep reserved and delivered totals separate.
13. Add a match screen with quantities, shortages, claim action and a clear conflict message.
14. Add delivery status controls and cancellation. Validate on the server even if buttons are disabled in the UI.
15. Show loading, empty and error states, and verify keyboard and phone use.

## 5. Verify and submit

16. Run the 30 blankets/5 jackets versus 20 blankets/10 jackets scenario from the PRD. Test competing claims from two clients, retry behavior, pickup, delivery and reload persistence.
17. Record an app demo under three minutes: show an urgent stale request, reconfirm it, explain the coverage recommendation, claim, demonstrate a competing claim being rejected, deliver, and show the actual AWS integration. Identify the data as simulated and show security only if implemented. A cooking video is not required.
18. Complete README, architecture, limitations, AI-tool disclosure and credits. Prepare a public repository, YouTube demo and writeup; verify links and submit through the official form.

**Suggested schedule:** December 18: AWS setup and transactional backend; December 19: complete the interface and end-to-end flow; December 20: testing, demo and early submission. Check the current [event page](https://www.wemakedevs.org/aws/winter) for the actual deadline. If behind, cut optional features first and retain the working reservation flow. Keep an unauthenticated demo local or restricted; secure it before public deployment.
