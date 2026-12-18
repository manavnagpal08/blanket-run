# Blanket Run — research and judging strategy

Research snapshot: 18 December 2026. This document proposes improvements; it does not claim that any feature has been implemented or validated with users.

## What the organizers say

- [Winter Hacks](https://www.wemakedevs.org/aws/winter) evaluates idea/impact, AWS use, usability, execution and the demo. It explicitly suggests Blanket Run and identifies two hard problems: concurrent claims and shelter needs changing mid-route.
- The [rules](https://www.wemakedevs.org/aws/winter/rules) require a new project started during the event, real AWS use shown in the video, a public repo, a YouTube demo under three minutes and a short writeup. AI coding tools must be listed. Check the official page for current details and deadlines.
- The organizer's [Environmental Hacks recap](https://www.wemakedevs.org/blogs/environmental-hacks-recap-what-india-built-for-the-planet) describes The Vayu Project as a small problem solved well, turning data into a clear decision. JunkSnap is described as having a real pilot. These examples suggest a focused workflow and honest user validation may be persuasive; they do not establish a formula or guarantee a win. The same recap says more than 330 teams used Bedrock, so adding AI alone should not be treated as a differentiator.

## Evidence behind the problem

- The [Logistics Cluster guidance](https://logcluster.org/sites/default/files/public/logisticsclusterubdspositionpaper_151014.pdf) notes that unsolicited or unsuitable relief goods can create logistical problems. This is disaster-response guidance, not direct evidence about our specific users. It supports exploring a needs-first workflow, not claiming measured local impact.
- [Infosys' Hyderabad blanket drive](https://www.infosys.com/about/esg/social/education/blankets-donation-drive.html) describes volunteers distributing blankets to different groups and locations. It shows the use case exists; it does not prove the app will help them or that Infosys is a partner.
- We do not yet know whether a local coordinator experiences the proposed problem or whether the design fits their workflow. Ask one for feedback if accessible; do not invent interviews, partnerships or deployment results.

## Positioning

**Blanket Run: know what is needed tonight, reserve it once, and adapt when the need changes.**

Today's Coverage provides a human-set priority, a needed-by time, a reconfirmation warning, and a transparent stock suggestion. Do not say the system calculates medical urgency or the nearest route. Demonstrate the key decision with fictional sample data.

## Recommended improvement after the core is working

### Changed need while a volunteer is en route

The organizers explicitly mention needs changing mid-route. Add a coordinator action to request a reduction in demand and a clear **review needed** warning on affected active claims. Preserve reservations and accounting; never silently discard a claim or imply a delivery was redirected. Simplest safe implementation: if a proposed total is below `fulfilled + reserved`, do not apply the reduction. Show the amount already committed and ask a coordinator to resolve the affected claim manually. For a `CLAIMED` claim, cancellation can release reservations using the existing transaction; after `PICKED_UP`, show that manual coordination is required and do not automate rerouting. Once commitments permit it, apply the lower request with a conditional transaction. Store the requested change and an audit event, checking authorization and concurrent updates. This is not a live notification unless a notification channel actually exists.

**Demo:** shelter requests 20 blankets; volunteer has picked up 20; coordinator proposes 10; app shows 20 already committed and flags manual review; no counters change. Show a separate pre-pickup cancellation and accepted reduction only if implemented and tested. This directly answers the organizer's hard part without adding external integrations.

### Recipient acknowledgement (optional)

If the core and change handling are complete, allow an authorized coordinator to record an acknowledgement (quantity, timestamp, name/role without collecting unnecessary personal information). Label it self-reported, not independently verified. If an actual shelter-side confirmation is implemented, test its identity and permissions. Do not require beneficiary photos.

## User research: five short questions

Ask a real volunteer or shelter coordinator, without promising or contacting them automatically:
1. How do you currently record supplies and requests?
2. What happens when someone claims the same stock or a need changes during pickup?
3. What information must you confirm before sending a volunteer?
4. What information should a volunteer be allowed to see?
5. Looking at our mockup, what would stop you using it?

Record only responses they consent to share; distinguish an informal interview from a real-world pilot and avoid personal details.

## Demo structure

0–20 seconds: describe one coordinator, one winter evening, one shortage. 20–65 seconds: show a stale request and reconfirmation, coverage calculation. 65–110 seconds: claim and actual conflicting claim protection. 110–140 seconds: show the changed-need warning if built. 140–165 seconds: delivery and actual AWS component. End with limitations and an honest next step. Keep the actual upload under three minutes; adjust timing to what truly works. Explain sample data and pre-run steps.

## Priorities

1. Complete real AWS-backed end-to-end flow and correct concurrent claims.
2. If time permits, demonstrate changed-need handling above.
3. Get real feedback and improve clarity; keep security controls appropriate to demo/deployment.
4. Polish the video and verify submission requirements. Avoid new AI, maps or external APIs unless the core is finished and they solve a demonstrated problem.
