import { RELEASE_OVERRIDE_TOKEN, releaseWindowProblem } from "@/platform/dates";

/**
 * CI guard for releases into the `production` branch (.github/workflows/release.yml):
 * fails on days 1 to 3 of the month, Chisinau time, unless the release title
 * carries the override token. RELEASE_TEXT is the PR title or the merge commit message.
 */
const problem = releaseWindowProblem(new Date(), process.env.RELEASE_TEXT ?? "");
if (problem) {
  console.error(
    `No production deploys on days 1 to 3 of the month (billing close, Chisinau time). ` +
      `To release anyway, put ${RELEASE_OVERRIDE_TOKEN} in the release PR title.`,
  );
  process.exit(1);
}
console.log("Release window open.");
