export function learnedWhen(iso: string, now: Date = new Date()): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (isNaN(date.getTime())) return "";

  const chicagoOpts = { timeZone: "America/Chicago" };
  const nowStr = now.toLocaleDateString("en-US", chicagoOpts);
  const dateStr = date.toLocaleDateString("en-US", chicagoOpts);

  const nowDate = new Date(nowStr);
  const targetDate = new Date(dateStr);

  if (isNaN(nowDate.getTime()) || isNaN(targetDate.getTime())) return "";

  const diffTime = nowDate.getTime() - targetDate.getTime();
  const diffDays = Math.round(diffTime / (1000 * 60 * 60 * 24));

  if (diffDays === 0) {
    return "earlier today";
  }
  if (diffDays === 1) {
    return "yesterday";
  }
  if (diffDays > 1 && diffDays < 7) {
    const weekday = date.toLocaleDateString("en-US", { ...chicagoOpts, weekday: "long" });
    return `on ${weekday}`;
  }

  const targetYear = date.toLocaleDateString("en-US", { ...chicagoOpts, year: "numeric" });
  const nowYear = now.toLocaleDateString("en-US", { ...chicagoOpts, year: "numeric" });
  const monthDay = date.toLocaleDateString("en-US", { ...chicagoOpts, month: "short", day: "numeric" });

  if (targetYear === nowYear) {
    return `on ${monthDay}`;
  }

  return `on ${monthDay}, ${targetYear}`;
}
