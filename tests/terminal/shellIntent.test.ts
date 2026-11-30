import test from "node:test";
import assert from "node:assert/strict";
import { isShellIntent } from "../../src/terminal/shellIntent.ts";
import { isSelfFixIntent } from "../../src/terminal/selfFixIntent.ts";

/** Same order as the main chat: app self-changes first, then commands/code, else normal chat. */
const route = (t: string) => (isSelfFixIntent(t, { mode: "chat" }) ? "selffix" : isShellIntent(t) ? "shell" : "chat");

test("commands and coding go to the Terminal agent", () => {
  const asks = [
    "what OS and how much disk do you have?",
    "write a python script that prints the first 10 primes and run it",
    "clone butterflyeffect007/Wilson and count its TypeScript files",
    "um wilson can you run a speed test",
    "pip install requests and fetch the bitcoin price",
    "check if butterflyeffect007.github.io has a valid SSL certificate",
    "build me a scraper that grabs the top Hacker News headlines",
    "calculate the 1000th prime using python",
    "$ uname -a",
    "use the root shell to list the files in /etc",
    "can you code a bash script that backs up a folder",
    "ping google.com",
  ];
  for (const a of asks) assert.equal(route(a), "shell", a);
});

test("simple questions and conversation stay in chat", () => {
  const chats = [
    "how does the moon glow?",
    "do you like your name?",
    "what is bash?",
    "how does docker work?",
    "tell me about linux",
    "good morning wilson",
    "what should I eat for dinner",
    "write me a poem about the ocean",
    "what's your favorite song",
    "I had a rough day",
    "what do you remember about me",
    "explain what a python script is",
  ];
  for (const c of chats) assert.equal(route(c), "chat", c);
});

test("app self-changes still go to the Terminal self-fix, not the shell", () => {
  for (const a of ["fix the mic button", "change your orb glow", "make the Back button in the Observatory bigger", "open the terminal"]) {
    assert.equal(route(a), "selffix", a);
  }
});

import { parseFileBlocks, hideFileBlobs } from "../../src/terminal/fileBlocks.ts";
test("sandbox file dumps turn back into files for the self-fix handoff", () => {
  const b64 = Buffer.from("export const x = 'héllo';\n").toString("base64");
  const out = `BUILD_EXIT=0\n@@WILSON-FILE src/a.ts\n${b64}\n@@WILSON-FILE src/cut.ts\n%%%\n`;
  assert.deepEqual(parseFileBlocks(out), [{ path: "src/a.ts", content: "export const x = 'héllo';\n" }]);
  assert.equal(hideFileBlobs(out).includes(b64), false);
});
