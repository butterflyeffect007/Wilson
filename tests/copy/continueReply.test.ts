import test from 'node:test';
import assert from 'node:assert/strict';
import {
  looksMidSentence, shouldContinue, trimContinuationOverlap, continueAddedNothing,
  unspokenTail,
  REPLY_MAX_TOKENS, MAX_CONTINUES,
} from '../../src/lib/continueReply.ts';

test('token budget is a high safety cap, and several continues are allowed', () => {
  assert.equal(REPLY_MAX_TOKENS, 16384);
  assert.equal(MAX_CONTINUES, 3);
});

test('Jenny-style mid-sentence cuts are detected', () => {
  const strip = 'A careful historian would say we need to strip';
  const historical = 'A historian would compare the ledgers for each historical';
  const apply = 'Contradictory accounts cannot be taken at face value. Instead, they apply';
  assert.equal(looksMidSentence(strip), true);
  assert.equal(looksMidSentence(historical), true);
  assert.equal(looksMidSentence(apply), true);
  assert.equal(looksMidSentence('The method ends here.'), false);
  assert.equal(looksMidSentence('Shall we keep going?'), false);
  assert.equal(looksMidSentence('Wow!'), false);
});

test('shouldContinue: length always continues; stop needs a strong mid-clause; missing finish + mid-sentence continues', () => {
  const cut = 'A careful historian would say we need to strip';
  const dangling = 'Contradictory accounts cannot be taken at face value. Instead, they apply';
  const done = 'That is the whole method.';
  const noPeriod = 'That is the whole method';
  assert.equal(shouldContinue('length', done), true);
  assert.equal(shouldContinue(undefined, cut), true);
  assert.equal(shouldContinue('stop', dangling), true);
  // A complete answer that just forgot a period must not trigger another pass (that causes repetition).
  assert.equal(shouldContinue('stop', noPeriod), false);
  assert.equal(shouldContinue('stop', done), false);
  assert.equal(shouldContinue('aborted', cut), false);
  assert.equal(shouldContinue('content_filter', cut), false);
  assert.equal(shouldContinue(undefined, ''), false);
});

test('trimContinuationOverlap drops a repeated tail and a continue preamble', () => {
  const prev = 'A careful historian would say we need to strip';
  const incoming = 'we need to strip the rhetoric and compare the ledgers.';
  assert.equal(trimContinuationOverlap(prev, incoming), 'the rhetoric and compare the ledgers.');
  assert.equal(
    trimContinuationOverlap(prev, 'Continuing: we need to strip the rhetoric.'),
    'the rhetoric.',
  );
  assert.equal(trimContinuationOverlap(prev, 'Sure, continuing: we need to strip the rhetoric.'), 'the rhetoric.');
  assert.equal(trimContinuationOverlap(prev, 'Sure. The next idea is new.'), 'Sure. The next idea is new.');
  assert.equal(trimContinuationOverlap('Hello.', 'Brand new sentence.'), 'Brand new sentence.');
  assert.equal(continueAddedNothing(incoming, ''), true);
  assert.equal(continueAddedNothing(incoming, 'the rhetoric and compare the ledgers.'), false);
});

test('unspokenTail: a long already-spoken prefix is not replayed from the start', () => {
  const start = 'Hey Jenny. ' + 'This is a long thought that keeps going with more detail. '.repeat(40);
  const ending = 'And this is the closing I really want you to hear, all the way to the last word.';
  const final = (start + ending).replace(/\s+/g, ' ').trim();
  const already = final.slice(0, final.length - ending.length).trim();
  assert.ok(already.length > 1200, 'setup: already must be longer than the old 1200-char search cap');
  assert.equal(unspokenTail(already, final), ending);
  // The old trimContinuationOverlap helper would have returned the whole reply.
  const old = trimContinuationOverlap(already, final);
  assert.equal(old.startsWith('Hey Jenny.'), true);
});

test('unspokenTail: leftover markdown in the buffer does not restart the reply', () => {
  const spoken = 'Hello Jenny. This is the first part.';
  const buffer = 'And **here** is the last bit that did not get flushed.';
  // finish() normalizes the buffer the same way spoken pieces are normalized
  const already = [spoken, buffer.replace(/\*\*/g, '')].join(' ');
  const final = 'Hello Jenny. This is the first part. And here is the last bit that did not get flushed.';
  assert.equal(unspokenTail(already, final), '');
  // Mismatched markdown still only yields the unspoken tail, never the opening.
  assert.equal(
    unspokenTail(spoken + ' ' + buffer, final),
    'here is the last bit that did not get flushed.',
  );
});

test('unspokenTail: a short ending is still spoken, and a full match queues nothing', () => {
  assert.equal(unspokenTail('Hello Jenny. I can do that.', 'Hello Jenny. I can do that. Yes.'), 'Yes.');
  assert.equal(unspokenTail('Hello Jenny. I can do that.', 'Hello Jenny. I can do that.'), '');
  assert.equal(unspokenTail('', 'Hello Jenny.'), 'Hello Jenny.');
});

test('unspokenTail: never restarts from the top when the texts do not line up', () => {
  const already = 'Hey Jenny. I was just telling you about the first half of this idea in some detail.';
  const unrelated = 'Something completely different starts here and goes on for a while.';
  assert.equal(unspokenTail(already, unrelated), '');
});
