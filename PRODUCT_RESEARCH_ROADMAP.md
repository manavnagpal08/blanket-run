# Blanket Run — research-backed expansion roadmap

Research snapshot: 18 December 2026. Proposals below are not implemented or validated. Preserve the working MVP and integrate only after the current changed-need work is complete and reviewed.

## Research findings

1. Winter Hacks explicitly identifies simultaneous claims and changed shelter needs during delivery as the hard parts of Blanket Run. Judges score impact, AWS, usability, execution and the recorded demonstration. [Event](https://www.wemakedevs.org/aws/winter)
2. An earlier winner turned data into a single actionable decision; another was described as having a real pilot. This supports focused utility and honest user feedback, but is not a formula for winning. [Organizer recap](https://www.wemakedevs.org/blogs/environmental-hacks-recap-what-india-built-for-the-planet)
3. Sphere's humanitarian supply-chain guidance recommends sharing stock/arrival information and promptly reporting delays or deviations. This is general humanitarian guidance, not proof of a specific Indian NGO's needs. [Sphere Handbook](https://www.unicef.org/media/61556/file#page=36)
4. Relief supplies should address expressed needs and unsuitable donations can create bottlenecks. [Logistics Cluster](https://logcluster.org/sites/default/files/public/logisticsclusterubdspositionpaper_151014.pdf)
5. Transaction-based concurrent updates require explicit conflict handling and correct reads; a scan is not a transactionally consistent multi-item snapshot. [DynamoDB transactions](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/transaction-apis.html)

## Product direction

**Blanket Run: a night-shift coordination workspace that helps volunteers know what is needed, make a safe commitment, and resolve changes before supplies are misdirected.** The value is a coherent, reliable workflow; do not imply a verified impact or unique market position without evidence.

## Prioritized extensions

### 1. Change and exception resolution — highest priority

Complete the current requested changed-need warning. Add a coordinator exception queue showing the request, prior and proposed need, committed quantities, affected claims and time of change. No stock or claim changes until the coordinator takes an explicit permitted action. Before pickup, cancel a claim to release stock/demand and retry the change. After pickup, flag for manual coordination; no claim of automatic notification or rerouting. Conditional transactions and version checks prevent stale resolutions. Test simultaneous claim/need edits, repeated resolution, persistence and no double release. This responds directly to the event's hard problem.

### 2. Recipient confirmation and partial delivery — only if core is stable

Allow a designated authorized coordinator or shelter representative to record actual received quantities, with timestamp and an optional discrepancy reason. Capture the actor's identity if real auth exists. One person self-reporting is not independent verification. Support partial delivery only with a fully specified atomic accounting flow: delivered `d` moves from inventory reserved to delivered and request reserved to fulfilled; remaining unreceived units are either explicitly retained for a later delivery or explicitly returned to available stock and outstanding demand. Each item line needs a defined state and replay-safe updates. Tests cover `0 <= d <= reserved`, partials, retries, concurrency, and invariants. If scope is too large, show self-reported full receipt and defer partials; do not ship misleading totals or a fake confirmation.

### 3. Need quality and trust

Retain last-confirmed time, human-set priority and an explanation of suggested supply. Add a clear coordinator-entered condition requirement only if users confirm it is useful, e.g. clean and usable, with stock tagged accordingly; don't imply inspections actually happened. Show an honest stale flag with a configurable threshold. Avoid claiming emergency triage or a risk prediction.

### 4. Identity and real authorization

Before public or multi-user use: managed identity, verified sessions, coordinator/volunteer/shelter roles provisioned by an authorized admin; organization membership and object-level checks; CSRF protection for cookie sessions; least-privilege IAM; security headers; appropriate rate limits; audit logging and sensitive-data minimization. Server checks every mutation. Test cross-user/cross-org attempts, unauthenticated routes, forged roles, expired sessions and secrets in client bundles. If not complete, retain a local restricted demo with synthetic data. Access is not secured merely by hiding buttons.

### 5. Demo reliability and feedback

Rehearse two clean seeded scenarios with names clearly marked fictional. A test may create short-lived isolated records and clean up only its own keys; do not clear the real table. Record response times and failures if measured, without inventing percentages or impact. Ask a volunteer for a 10-minute workflow review, obtain permission to quote them and report limitations honestly. Demonstrate the working AWS integration and actual state in the video.

## Explicit deferrals

Live routing, automatic resource prioritization, messaging/WhatsApp, offline synchronization and weather alerts each introduce service availability, reliability, security, or correctness work. Only select one if the basic workflow and security are verified and a user need is validated. Do not claim shelter confirmation, timely notification, or a real pilot without evidence.

## Suggested sequencing

1. Finish current changed-need implementation; review and test real AWS.
2. Build the exception queue as a focused extension, or improve existing warning UI if it already does this.
3. Implement authenticated roles before any public use. If blocked, keep demo local.
4. Decide whether honest receipt confirmation fits; fully specify and test partials or defer them.
5. User feedback, end-to-end test, demo video, documentation and submission.

## Evidence and deadlines

Use public sources as context, not evidence that Blanket Run has deployed or saved lives. The [event rules](https://www.wemakedevs.org/aws/winter/rules) require a public repository, YouTube demo under three minutes and short writeup; show AWS and disclose AI coding tools. Verify event timing and eligibility on the official event page before submission.
