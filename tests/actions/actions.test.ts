import test from "node:test";
import assert from "node:assert/strict";
import { extractActions, stripActionTags, sanitizeAction, inferFromUser, collectActions, emailFromReply, actionCardsPrompt } from "../../src/actions/parse.ts";
import { cardView, buildIcs, smsLink, mailtoLink, shortcutLink, detectPlatform, appleMapsDirections, googleCalendarLink } from "../../src/actions/links.ts";
import { parseAndStripTags, stripTagsForDisplay } from "../../src/memory/LocalMemory.ts";
import { parseTime } from "../../src/lib/organizer.ts";

const NOW = new Date(2026, 10, 30, 5, 28); // Mon Nov 30 2026, 5:28 AM local

test("action lines are stripped from display, speech and the saved reply", () => {
  const raw = 'On my way.\n<action>{"type":"directions","to":"Barton Springs Pool"}</action>';
  assert.equal(stripActionTags(raw).trim(), "On my way.");
  assert.equal(parseAndStripTags(raw).clean, "On my way.");
  assert.equal(stripTagsForDisplay('Hi <action>{"type":"sea'), "Hi");
  assert.equal(stripTagsForDisplay("Hi <act"), "Hi");
});

test("extractActions keeps valid actions and drops junk", () => {
  const raw = [
    '<action>{"type":"directions","to":"Barton Springs Pool, Austin","mode":"walk"}</action>',
    "<action>not json</action>",
    '<action>{"type":"link","url":"javascript:alert(1)"}</action>',
    '<action>{"type":"nuke","to":"x"}</action>',
    '<action>{"type":"call","to":"Sam","phone":"call me maybe"}</action>',
  ].join("\n");
  const a = extractActions(raw);
  assert.deepEqual(a, [{ type: "directions", to: "Barton Springs Pool, Austin", mode: "walk" }, { type: "call", to: "Sam" }]);
});

test("sanitizeAction: emails, phones and times are validated, never invented", () => {
  assert.deepEqual(sanitizeAction({ type: "email", to: "myself", subject: "Waitlist", body: "Hi" }), { type: "email", subject: "Waitlist", body: "Hi" });
  assert.deepEqual(sanitizeAction({ type: "text", to: "+1 (512) 555-0100", body: "Late" }), { type: "text", to: "+1 (512) 555-0100", phone: "+15125550100", body: "Late" });
  assert.equal(sanitizeAction({ type: "calendar", title: "X", start: "Friday 3pm" }), null);
  assert.deepEqual(sanitizeAction({ type: "calendar", title: "Dentist", start: "2026-12-04T15:00:00-06:00" }), { type: "calendar", title: "Dentist", start: "2026-12-04T15:00" });
  assert.equal(sanitizeAction({ type: "link", url: "data:text/html,hi" }), null);
});

test("her own words: the four test prompts", () => {
  assert.deepEqual(inferFromUser("directions to Barton Springs", "", NOW), [{ type: "directions", to: "Barton Springs" }]);
  assert.deepEqual(inferFromUser("text Sam I'm running late", "", NOW), [{ type: "text", to: "Sam", body: "I'm running late" }]);
  assert.deepEqual(inferFromUser("remind me Friday 3pm dentist", "", NOW), [{ type: "calendar", title: "Dentist", start: "2026-12-04T15:00", end: "2026-12-04T15:30", alertMinutes: 0 }]);
  const reply = "Here's a draft.\n\nSubject: Waitlist update\n\nHi me,\n\nThe waitlist opens Friday.\n\n— Jenny";
  assert.deepEqual(inferFromUser("draft an email to myself about the waitlist", reply, NOW), [{ type: "email", subject: "Waitlist update", body: "Hi me,\n\nThe waitlist opens Friday.\n\n— Jenny" }]);
});

test("her own words: calls, shortcuts, search, links, and ordinary chat makes no cards", () => {
  assert.deepEqual(inferFromUser("call 512-555-0100", "", NOW), [{ type: "call", phone: "5125550100" }]);
  assert.deepEqual(inferFromUser("Call Mom", "", NOW), [{ type: "call", to: "Mom" }]);
  assert.deepEqual(inferFromUser("run my Morning shortcut", "", NOW), [{ type: "shortcut", name: "Morning" }]);
  assert.deepEqual(inferFromUser("search for best tacos in austin", "", NOW), [{ type: "search", query: "best tacos in austin" }]);
  assert.deepEqual(inferFromUser("how are you feeling tonight?", "", NOW), []);
  assert.deepEqual(inferFromUser("I called Sam yesterday", "", NOW), []);
});

test("collectActions: his cards first, her time wins, max three, one per kind", () => {
  const raw = 'Done.\n<action>{"type":"calendar","title":"Dentist appointment","start":"2026-12-05T15:00"}</action>';
  const a = collectActions("remind me Friday 3pm dentist", raw, NOW);
  assert.equal(a.length, 1);
  assert.deepEqual(a[0], { type: "calendar", title: "Dentist appointment", start: "2026-12-04T15:00", end: "2026-12-04T15:30" });
  const many = Array.from({ length: 5 }, (_, i) => `<action>{"type":"search","query":"q${i}"}</action>`).join("");
  assert.equal(collectActions("hi", many, NOW).length, 3);
});

test("links: maps, sms per platform, mailto, shortcuts", () => {
  assert.equal(appleMapsDirections("Barton Springs Pool"), "https://maps.apple.com/?daddr=Barton%20Springs%20Pool&dirflg=d");
  assert.equal(smsLink("ios", "", "I'm late"), "sms:&body=I'm%20late");
  assert.equal(smsLink("android", "+15125550100", "hi"), "sms:+15125550100?body=hi");
  assert.equal(mailtoLink("", "Waitlist", "a\nb"), "mailto:?subject=Waitlist&body=a%0D%0Ab");
  assert.equal(shortcutLink("Wilson Bridge", "lights off"), "shortcuts://run-shortcut?name=Wilson%20Bridge&input=text&text=lights%20off");
  assert.equal(detectPlatform("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)", 5), "ios");
  assert.equal(detectPlatform("Mozilla/5.0 (Linux; Android 14)", 5), "android");
  assert.equal(detectPlatform("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 5), "ios");
});

test("cards degrade gracefully off iPhone", () => {
  const sc = cardView({ type: "shortcut", name: "Morning" }, "other");
  assert.equal(sc.buttons.length, 0);
  assert.match(sc.note ?? "", /iPhone, iPad and Mac/);
  const tx = cardView({ type: "text", to: "Sam", body: "late" }, "other");
  assert.deepEqual(tx.buttons.map((b) => b.label), ["Copy text"]);
  const dir = cardView({ type: "directions", to: "Zilker Park" }, "android");
  assert.equal(dir.buttons[0].label, "Google Maps");
  assert.equal(cardView({ type: "directions", to: "Zilker Park" }, "ios").buttons[0].label, "Apple Maps");
  assert.equal(cardView({ type: "call", to: "Sam" }, "ios").buttons.length, 0);
});

test("ics: floating local time, escaped text, an alert", () => {
  const ics = buildIcs({ type: "calendar", title: "Dentist, cleaning; 30 min", start: "2026-12-04T15:00", alertMinutes: 0 }, "uid-1", new Date(Date.UTC(2026, 10, 30, 11, 28)));
  assert.match(ics, /DTSTART:20261204T150000\r\n/);
  assert.match(ics, /DTEND:20261204T160000\r\n/);
  assert.match(ics, /SUMMARY:Dentist\\, cleaning\\; 30 min\r\n/);
  assert.match(ics, /TRIGGER:-PT0M\r\n/);
  assert.match(googleCalendarLink({ type: "calendar", title: "Dentist", start: "2026-12-04T15:00" }), /dates=20261204T150000\/20261204T160000/);
});

test("parseTime understands weekdays and bare times", () => {
  assert.equal(parseTime("Friday 3pm dentist", NOW).due?.toString(), new Date(2026, 11, 4, 15, 0).toString());
  assert.equal(parseTime("Friday 3pm dentist", NOW).rest, "dentist");
  assert.equal(parseTime("at 7 call Charlie", NOW).due?.getHours(), 7);
  assert.equal(parseTime("in 20 minutes stretch", NOW).due?.getTime(), NOW.getTime() + 20 * 60e3);
  assert.equal(parseTime("water the plants", NOW).due, null);
});

test("emailFromReply and the prompt", () => {
  assert.deepEqual(emailFromReply("No subject here."), {});
  const p = actionCardsPrompt(NOW);
  assert.match(p, /<action>/);
  assert.match(p, /Monday, November 30, 2026/);
  assert.match(p, /never say you sent/);
});

test("a reply that is only an action line still gets a sentence", async () => {
  const { actionsOnlyReply } = await import("../../src/actions/parse.ts");
  assert.match(actionsOnlyReply('<action>{"type":"text","to":"Sam","body":"Running late"}</action>'), /press Send/);
  assert.equal(actionsOnlyReply("<action>junk</action>"), "");
});

test("multi-line email bodies inside the JSON still parse", () => {
  const raw = '<action>{"type":"email","subject":"Waitlist","body":"Hi me,\n\nOpen it Friday.\n— J",}</action>';
  assert.deepEqual(extractActions(raw), [{ type: "email", subject: "Waitlist", body: "Hi me,\n\nOpen it Friday.\n— J" }]);
});

test("her words fill in who a text is to when his card left it out", () => {
  const raw = '<action>{"type":"text","body":"Running about 10 late!"}</action>';
  assert.deepEqual(collectActions("text Sam I'm running late", raw, NOW), [{ type: "text", to: "Sam", body: "Running about 10 late!" }]);
});

test("an unreadable action line still yields a sentence when her words make the card", async () => {
  const { actionsOnlyReply } = await import("../../src/actions/parse.ts");
  assert.match(actionsOnlyReply("<action>{oops</action>", "directions to Zilker Park"), /route/);
  assert.equal(actionsOnlyReply("<action>{oops</action>", "how are you"), "");
});
