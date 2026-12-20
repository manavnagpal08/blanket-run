# RELAY — The Blanket Run

## The problem

On a winter relief run, a coordinator must connect donated blankets and jackets with shelters that need them tonight. Chat messages and spreadsheets can make it hard to tell what is still available, whether another volunteer has claimed it, or what to do when a shelter changes its request while a pickup is already underway.

## The solution

RELAY gives coordinators a shared view of collection-point stock, shelter requests and deliveries. Its priority view explains the order of requests, flags stale confirmations, and produces a shared-stock suggestion without counting the same available item twice. Volunteers can reserve a pickup and update its status; coordinators can record self-reported partial receipts and reconcile the remainder.

The distinguishing workflow is **changed need during a delivery**. If a proposed reduction is below the quantity already reserved and fulfilled, RELAY preserves the accounting and puts the request into coordinator review. For a picked-up delivery it identifies the affected claim and calls for manual coordination, rather than silently cancelling stock that is already in transit.

## Where AWS fits

- **AWS Amplify** hosts the HTTPS Next.js app and deploys updates from the repository.
- **Amazon Cognito** supports sign-in and role-based coordinator and volunteer workflows.
- **Amazon DynamoDB** stores live requests, stock, claims, and session/control data. Conditional transactions reserve stock and demand together, protecting against competing claims; idempotency handling protects supported retries.
- **Amazon S3** stores organization-scoped shift handoff archives. CloudWatch provides operational logs and a transaction-failure alarm.

The app separates in-browser fictional practice data from live AWS data. The hosted demo and its sample organizations are fictional. A real AWS integration test covers competing claims; an opt-in integration test also checks organization isolation using temporary tables.

## Scope and limitations

This is a hackathon demonstration, not a claim of production readiness. Priority and stock suggestions are decision support, not a route or safety recommendation. Receipts are self-reported; the app does not automatically notify or reroute a volunteer after a need change. It has not been independently security-reviewed; see `PRODUCTION_REVIEW.md` for operational limitations.

## Links

- App: https://blanket-run-1gobed.amplify.app/
- Public repository: https://github.com/manavnagpal08/blanket-run
- Demo video: **[Add the public or unlisted YouTube link after recording]**

## Tools and credits

Built with Antigravity and OpenAI Codex, with Next.js, React, TypeScript, Tailwind CSS, Zod, Vitest and the AWS SDK for JavaScript. Team members should verify this list and add any other tools, assets, licences or credits they used before submitting.
