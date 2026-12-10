import test from 'node:test';
import assert from 'node:assert/strict';
import { mergePacks, type MemoryPack } from '../../src/lib/memoryPackMerge.ts';
import { splitSystemContext } from '../../src/lib/systemSplit.ts';

const emptySoy = { summary: '', vibes: [], turns: [], pending: 0, updatedAt: null };
const emptyQ = { intent: '', pacing: [] as string[], threads: [] as never[], recaps: [] as never[], updatedAt: 0 };

function pack(p: Partial<MemoryPack>): MemoryPack {
  return { updatedAt: 1, lessons: [], stateOfYou: emptySoy, quietMemory: emptyQ, facts: [], ...p };
}

test('mergePacks unions lessons and facts, keeping newer text', () => {
  const a = pack({
    updatedAt: 10,
    lessons: [{ id: '1', text: 'Call them Jenny.', ts: '2026-11-01' }],
    facts: [{ id: 'f1', text: 'Charlie is her dog', speakerId: 'default', emotion: null, ts: '2026-11-01' }],
  });
  const b = pack({
    updatedAt: 20,
    lessons: [{ id: '2', text: 'Be calmer about storms.', ts: '2026-11-20' }, { id: '3', text: 'call them Jenny.', ts: '2026-11-21' }],
    facts: [{ id: 'f2', text: 'Caitlin lives in Austin', speakerId: 'default', emotion: null, ts: '2026-11-20' }],
  });
  const m = mergePacks(a, b);
  assert.equal(m.updatedAt, 20);
  assert.equal(m.lessons.length, 2);
  assert.ok(m.lessons.some((l) => l.text === 'Call them Jenny.'));
  assert.ok(m.lessons.some((l) => /storms/.test(l.text)));
  assert.equal(m.facts.length, 2);
});

test('splitSystemContext keeps short prompts whole and splits long ones under 7800', () => {
  assert.deepEqual(splitSystemContext(''), []);
  assert.deepEqual(splitSystemContext('hello'), ['hello']);
  const long = Array.from({ length: 20 }, (_, i) => `Section ${i}. ${'x'.repeat(500)}`).join('\n\n');
  const parts = splitSystemContext(long);
  assert.ok(parts.length >= 2);
  assert.ok(parts.every((p) => p.length <= 7800));
  assert.equal(parts.join('\n\n'), long);
});

test('memory pack merge preserves every unique record beyond former retention ceilings and does not truncate any records', () => {
  const lessons = Array.from({ length: 75 }, (_, i) => ({ id: 'lesson-' + i, text: 'Lesson ' + i, ts: String(i).padStart(4, '0') }));
  const facts = Array.from({ length: 250 }, (_, i) => ({ id: 'fact-' + i, text: 'Fact ' + i, speakerId: 'default', emotion: null, ts: String(i).padStart(4, '0') }));
  const vibes = Array.from({ length: 225 }, (_, i) => ({ v: 'calm', ts: i }));
  const turns = Array.from({ length: 425 }, (_, i) => ({ ts: i, len: i }));
  const threads = Array.from({ length: 12 }, (_, i) => ({ id: 'thread-' + i, title: 'Thread ' + i, status: 'active', next: '', decision: '', date: String(i) }));
  const recaps = Array.from({ length: 9 }, (_, i) => ({ id: 'recap-' + i, date: String(i), text: 'Recap ' + i }));
  const a = pack({
    lessons,
    facts,
    stateOfYou: { ...emptySoy, vibes, turns },
    quietMemory: { ...emptyQ, threads, recaps, pacing: Array.from({ length: 8 }, (_, i) => 'Preference ' + i) },
  });
  const merged = mergePacks(a, pack({}));
  assert.equal(merged.lessons.length, 75);
  assert.equal(merged.facts.length, 250);
  assert.equal(merged.stateOfYou.vibes.length, 225);
  assert.equal(merged.stateOfYou.turns.length, 425);
  assert.equal(merged.quietMemory.threads.length, 12);
  assert.equal(merged.quietMemory.recaps.length, 9);
  assert.equal(merged.quietMemory.pacing.length, 8);
});
