// Validates every saved report before it can be committed. Exits 1 with one line per problem.
//   pnpm --filter @long-tail/token-room validate-reports        (honours REPORTS_DIR)
import { REPORTS_DIR } from "../lib/server/store";
import { validateReports } from "../lib/server/validate";

const { reports, problems } = validateReports(REPORTS_DIR);
if (problems.length > 0) {
  console.error(`Report validation failed (${problems.length} problem(s) in ${REPORTS_DIR}):`);
  for (const p of problems) console.error(`- ${p}`);
  process.exit(1);
}
console.log(`Validated ${reports} report(s) in ${REPORTS_DIR}.`);
