/**
 * Runs once when the server starts. Used for one thing: the background check
 * that renews Instagram tokens before they lapse (lib/tokenRenewal.ts).
 * Node only — it reads and writes the data folder.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("./lib/tokenRenewalSchedule");
  }
}
