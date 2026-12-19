export type BriefingInput = {
  weather?: string;
  reminders?: string[];
  waiting?: number;
  note?: string;
};

/**
 * Get local hour in America/Chicago timezone.
 */
function getChicagoHour(now: Date): number {
  try {
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Chicago",
      hour: "numeric",
      hour12: false,
    });
    const parts = formatter.formatToParts(now);
    const hourPart = parts.find((p) => p.type === "hour");
    if (hourPart) {
      const h = parseInt(hourPart.value, 10);
      if (!isNaN(h)) return h;
    }
  } catch {
    // Fallback to local time if timezone formatting fails
  }
  return now.getHours();
}

/**
 * Format a concise morning, afternoon, or evening briefing for Jenny.
 */
export function formatBriefing(input: BriefingInput, now: Date): { title: string; body: string } {
  const hour = getChicagoHour(now);
  let timeGreeting = "morning";
  if (hour >= 12 && hour < 17) {
    timeGreeting = "afternoon";
  } else if (hour >= 17 || hour < 4) {
    timeGreeting = "evening";
  }

  const title = `Good ${timeGreeting}, Jenny`;

  const lines: string[] = [];

  if (input.weather && input.weather.trim()) {
    lines.push(input.weather.trim());
  }

  if (input.reminders && input.reminders.length > 0) {
    const validReminders = input.reminders.filter((r) => r && r.trim()).slice(0, 3);
    for (const r of validReminders) {
      lines.push(r.trim());
    }
  }

  if (typeof input.waiting === "number" && input.waiting > 0) {
    const draftWord = input.waiting === 1 ? "draft" : "drafts";
    lines.push(`${input.waiting} ${draftWord} waiting for you.`);
  }

  if (input.note && input.note.trim()) {
    lines.push(input.note.trim());
  }

  let body = lines.join(" ");
  if (!body) {
    body = "Hope you have a wonderful day ahead.";
  }

  // Trim reminders first if over 300 chars, while keeping greeting/waiting/notes if possible
  if (body.length > 300 && input.reminders && input.reminders.length > 0) {
    const nonReminderLines: string[] = [];
    if (input.weather && input.weather.trim()) nonReminderLines.push(input.weather.trim());
    if (typeof input.waiting === "number" && input.waiting > 0) {
      const draftWord = input.waiting === 1 ? "draft" : "drafts";
      nonReminderLines.push(`${input.waiting} ${draftWord} waiting for you.`);
    }
    if (input.note && input.note.trim()) nonReminderLines.push(input.note.trim());

    body = nonReminderLines.join(" ");
    if (!body) {
      body = "Hope you have a wonderful day ahead.";
    }
  }

  if (body.length > 300) {
    body = body.slice(0, 299).trim() + "…";
  }

  return { title, body };
}
