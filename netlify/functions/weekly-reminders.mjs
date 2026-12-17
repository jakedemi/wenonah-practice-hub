// Runs every hour. It only sends at the day and time chosen on the Reminders page (Eastern time), once per day.
import { scheduledReminders } from "../../lib/app.mjs";
export default async () => {
  const fakeReq = new Request((process.env.SITE_URL || process.env.URL || "https://example.com") + "/api/reminders");
  const r = await scheduledReminders(fakeReq);
  console.log("Reminders:", JSON.stringify(r));
};
export const config = { schedule: "0 * * * *" };
