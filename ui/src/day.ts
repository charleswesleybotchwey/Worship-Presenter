/** A day as the calendar here says it (2026-12-29). `toISOString` gives the day in London's
 *  winter time, which is another day late at night or early in the morning elsewhere. */
export const isoDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
