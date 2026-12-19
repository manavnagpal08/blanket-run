# Deploying Blanket Run

The existing AWS Amplify app is connected to `manavnagpal08/blanket-run`. Pushes to the `master` branch trigger a build for the production environment at https://blanket-run-1gobed.amplify.app. A successful build is required before the new version appears. Other branches target the preview environment; they do not automatically replace production.

Before pushing, run `npm test`, `npm run typecheck`, and `npm run build`. Review changes and pull the latest branch before pushing. Never commit `.env.local`, account credentials, session secrets, or private operational data. Production configuration and secrets are managed in the AWS Amplify environment, not in Git.

Check the Amplify console's deployment history if a push does not appear, and inspect its build logs before retrying. Amplify builds and connected AWS services consume resources; the existing budget alerts do not impose a hard spending limit. The published application currently uses fictional demonstration data and is not a production-ready service. See `PRODUCTION_REVIEW.md` for its remaining limitations.
