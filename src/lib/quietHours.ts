/**
 * Determine whether a moment falls inside quiet hours (America/Chicago time)
 * and find the next allowed time outside quiet hours.
 */

function getChicagoHour(date: Date): number {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Chicago",
    hour: "numeric",
    hour12: false,
  });
  const parts = formatter.formatToParts(date);
  const hourPart = parts.find((p) => p.type === "hour");
  const hr = hourPart ? parseInt(hourPart.value, 10) : date.getHours();
  return isNaN(hr) ? 0 : hr;
}

export function isQuietHour(date: Date, startHour = 22, endHour = 7): boolean {
  const hour = getChicagoHour(date);
  if (startHour === endHour) return false;
  if (startHour < endHour) {
    return hour >= startHour && hour < endHour;
  } else {
    return hour >= startHour || hour < endHour;
  }
}

export function nextAllowedTime(date: Date, startHour = 22, endHour = 7): Date {
  let candidate = new Date(date.getTime());
  let guard = 0;
  while (isQuietHour(candidate, startHour, endHour) && guard < 48) {
    candidate = new Date(candidate.getTime() + 3600 * 1000);
    const hr = getChicagoHour(candidate);
    if (hr === endHour) {
      // Fast forward past the hour boundary if we just hit endHour exactly
    }
    guard++;
  }
  return candidate;
}
