import test from "node:test";
import assert from "node:assert/strict";
import { isSelfFixIntent, isOpenTerminalOnly, titleFromRequest } from "../../src/terminal/selfFixIntent.ts";

test("fix mode treats every message as a self-fix request", () => {
  assert.equal(isSelfFixIntent("plot a sine wave in python", { mode: "fix" }), true);
});

test("app / look / code asks are self-fix even in Python mode or main chat", () => {
  const asks = [
    "add a subtle shimmer effect to the chat title",
    "do shimmer",
    "change your orb glow",
    "make the Back button in the Observatory bigger",
    "update your welcome message",
    "fix your code so the title shimmers",
    "change the look of the header",
  ];
  for (const a of asks) {
    assert.equal(isSelfFixIntent(a, { mode: "python" }), true, a);
    assert.equal(isSelfFixIntent(a, { mode: "chat" }), true, a);
  }
});

test("ordinary Python work is not treated as a self-fix", () => {
  const asks = [
    "write a python script that plots a sine wave",
    "use matplotlib to graph a spiral",
    "calculate fibonacci",
    "install numpy and print hello world",
    "run this code",
  ];
  for (const a of asks) {
    assert.equal(isSelfFixIntent(a, { mode: "python" }), false, a);
    assert.equal(isSelfFixIntent(a, { mode: "chat" }), false, a);
  }
});

test("simple questions and conversation stay in chat", () => {
  const asks = [
    "what's the capital of France?", "how are you?", "what should I eat tonight?", "tell me a joke",
    "what can you do?", "what do you think about your future?", "give me your honest opinion on Mars",
    "do you like your name?", "what would you change about yourself?", "how does the moon glow?",
    "describe your look", "How do you feel about your orb?", "give me a design idea for my logo",
    "make me a playlist with a chill theme", "build me a workout plan", "Can you change your mind about Mars?",
  ];
  for (const a of asks) assert.equal(isSelfFixIntent(a, { mode: "chat" }), false, a);
});

test("explicit build / fix / open-terminal asks still open the Terminal", () => {
  const asks = [
    "open the terminal", "open Wilson's terminal", "fix the bug in the mic button",
    "Hey Wilson, can you fix the mic button?", "please make your orb pink", "build a new settings page",
    "code a new feature for the app", "deploy the fix", "edit your code to add a dark mode", "fix yourself",
  ];
  for (const a of asks) assert.equal(isSelfFixIntent(a, { mode: "chat" }), true, a);
});

test("spoken and casual asks aimed at the Terminal or his app open it", () => {
  const asks = [
    "um wilson can you open the terminal", "go into the terminal", "pull up the terminal", "terminal mode", "terminal",
    "self-fix", "self fix", "let's code", "let's code a new feature", "work on yourself", "change your font",
    "add a feature", "um can you add a feature where i can pin chats", "update the app", "update yourself",
    "make it so the mic doesn't auto send", "i need you to fix the mic button", "I'd like you to add dark mode",
    "so um wilson i want you to fix the keyboard jumping", "the mic button is broken fix it", "implement chat search",
    "there's a bug in the app can you fix it", "i want to change your look",
  ];
  for (const a of asks) assert.equal(isSelfFixIntent(a, { mode: "chat" }), true, a);
});

test("questions about him, the orb, or terminals stay in chat", () => {
  const asks = [
    "do you like the new orb?", "what do you think of the app?", "what features should I add to wilson?",
    "should we add a feature for pinning chats?", "what's a terminal velocity", "how do airport terminals work",
    "can you tell me what a terminal is", "do you like coding?", "help me fix my car", "please change the subject",
    "i need you to tell me a story", "i want you to update me on the news",
  ];
  for (const a of asks) assert.equal(isSelfFixIntent(a, { mode: "chat" }), false, a);
});

test("a bare open-the-terminal ask opens it without starting a fake change", () => {
  for (const a of ["open the terminal", "um wilson can you pull up the terminal", "terminal mode", "terminal"]) {
    assert.equal(isOpenTerminalOnly(a), true, a);
  }
  for (const a of ["open the terminal and fix the mic button", "fix the bug in the mic button", "let's code"]) {
    assert.equal(isOpenTerminalOnly(a), false, a);
  }
});

test("titles come from her words, not a model invention", () => {
  assert.equal(
    titleFromRequest("add a subtle shimmer effect to the chat title", "Sparkle cleanup"),
    "Add a subtle shimmer effect to the chat title",
  );
  assert.equal(titleFromRequest(""), "Wilson self-update");
});
