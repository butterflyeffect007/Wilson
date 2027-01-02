/**
 * Determine Chicago local hour for quiet hours check.
 */
function getChicagoHour(date: Date): number {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Chicago",
    hour: "numeric",
    hour12: false,
  });
  const parts = formatter.formatToParts(date);
  const hourPart = parts.find((p) => p.type === "hour");
  return hourPart ? parseInt(hourPart.value, 10) % 24 : 0;
}

/**
 * Check if a date falls within Chicago quiet hours (default 10 PM to 7 AM).
 */
export function isQuietHour(date: Date, startHour = 22, endHour = 7): boolean {
  const hour = getChicagoHour(date);
  if (startHour === endHour) return false;
  if (startHour < endHour) {
    return hour >= startHour && hour < endHour;
  }
  // Crosses midnight (e.g. 22 to 7)
  return hour >= startHour || hour < endHour;
}

/**
 * Return the first moment at or after date that is outside quiet hours.
 */
export function nextAllowedTime(date: Date, startHour = 22, endHour = 7): Date {
  const result = new Date(date.getTime());
  // Check hour by hour up to 25 times to find the first non-quiet hour
  for (let i = 0; i < 25; i++) {
    if (!isQuietHour(result, startHour, endHour)) {
      return result;
    }
    result.setHours(result.getHours() + 1, 0, 0, 0);
  }
  return result;
}
