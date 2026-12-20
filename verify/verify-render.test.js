import assert from 'node:assert/strict';
import { test } from 'node:test';
import { render } from './verify-render.js';

// The renderer uses only these DOM operations. Inspect the resulting text and
// classes rather than searching its source for a verdict string.
class Element {
  children = [];
  className = '';
  set textContent(value) { this.children = [String(value)]; }
  get textContent() { return this.children.map(x => typeof x === 'string' ? x : x.textContent).join(''); }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
}

function renderOutcome(t, accepted, binding) {
  const elements = Object.fromEntries(['term-title', 'term-body', 'fields', 'run-status'].map(id => [id, new Element()]));
  const previous = globalThis.document;
  globalThis.document = { getElementById: id => elements[id], createElement: () => new Element() };
  try {
    render({ accepted, error: 'quote rejected', steps: [], chain: [], checkedAt: '2026-12-20',
      quote: { reportData: '00'.repeat(64), mrtd: '00'.repeat(48), rtmrs: [] } }, 'capture.bin', 1, binding);
  } finally {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  }
  assert.match(elements['term-body'].textContent, /TRACE record signature verification: NOT CHECKED in this browser/);
  assert.match(elements['run-status'].textContent, /record signature NOT CHECKED/);
  assert.doesNotMatch(elements['term-body'].textContent, /key that signed|verdict: ACCEPTED/);
  return elements;
}

const validBinding = { bound: true, sameQuote: true, sameMeasurement: true, keyHash: '00'.repeat(32) };
for (const field of ['bound', 'sameQuote', 'sameMeasurement']) {
  test(`accepted quote with ${field} failure reports failed record binding`, t => {
    const elements = renderOutcome(t, true, { ...validBinding, [field]: false });
    assert.match(elements['term-body'].textContent, /TDX quote verification: ACCEPTED/);
    const failure = elements['term-body'].children.find(x => x.textContent?.startsWith('TRACE record-to-quote'));
    assert.match(failure.textContent, /key binding: FAIL/);
    assert.equal(failure.className, 'alert');
    assert.match(elements['run-status'].textContent, /quote ACCEPTED; record binding FAIL/);
  });
}
test('accepted quote and matching key commitment are reported independently', t => {
  const elements = renderOutcome(t, true, validBinding);
  assert.match(elements['term-body'].textContent, /key binding: PASS/);
  assert.match(elements['run-status'].textContent, /quote ACCEPTED; record binding PASS/);
});
test('bare quote does not claim a record was checked', t => {
  const elements = renderOutcome(t, true, null);
  assert.match(elements['term-body'].textContent, /key binding: NOT CHECKED \(no record supplied\)/);
  assert.match(elements['run-status'].textContent, /record binding NOT CHECKED/);
});
test('rejected quote remains visibly rejected with failed binding', t => {
  const elements = renderOutcome(t, false, { ...validBinding, bound: false });
  assert.match(elements['term-body'].textContent, /TDX quote verification: REJECTED. quote rejected/);
  assert.match(elements['run-status'].textContent, /quote REJECTED; record binding FAIL/);
});
test('rejected bare quote retains both unchecked record outcomes', t => {
  const elements = renderOutcome(t, false, null);
  assert.match(elements['run-status'].textContent, /quote REJECTED; record binding NOT CHECKED/);
});
