import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';

class Element {
  children = [];
  events = {};
  className = '';
  value = '';
  set textContent(value) { this.children = [String(value)]; }
  get textContent() { return this.children.map(x => typeof x === 'string' ? x : x.textContent).join(''); }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  addEventListener(name, callback) { this.events[name] = callback; }
  getAttribute() { return this.key; }
}
const turn = () => new Promise(setImmediate);
function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
const response = () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(1),
  json: async () => ({ record: {} }) });
const result = () => ({ accepted: true, steps: [], chain: [], checkedAt: 'fixed',
  quote: { reportData: '00'.repeat(64), mrtd: '00'.repeat(48), rtmrs: [] } });
const binding = () => ({ bound: true, sameQuote: true, sameMeasurement: true, keyHash: 'key' });

async function page() {
  const elements = Object.fromEntries(['term-title', 'term-body', 'fields', 'run-status',
    'quote-file', 'load-file', 'verifier'].map(id => [id, new Element()]));
  const buttons = Object.fromEntries(['keybind', 'plain', 'manifest'].map(key =>
    [key, Object.assign(new Element(), { key })]));
  const seams = { fetch: async () => response(), verify: async () => result(), bind: async () => binding() };
  const context = vm.createContext({ URL, Uint8Array, Error,
    document: { getElementById: id => elements[id], createElement: () => new Element(),
      querySelectorAll: () => Object.values(buttons) }, fetch: (...args) => seams.fetch(...args) });
  const source = await readFile(new URL('./verify-page.js', import.meta.url), 'utf8');
  const module = new vm.SourceTextModule(source, { context,
    initializeImportMeta(meta) { meta.url = 'https://example.test/verify/verify-page.js'; } });
  await module.link(async specifier => {
    if (specifier === './tdx-verify.js') return new vm.SyntheticModule(['verifyTdxQuote'], function () {
      this.setExport('verifyTdxQuote', (...args) => seams.verify(...args));
    }, { context });
    if (specifier === './key-binding.js') return new vm.SyntheticModule(['checkKeyBinding'], function () {
      this.setExport('checkKeyBinding', (...args) => seams.bind(...args));
    }, { context });
    // Link the real renderer in the same DOM context as the controller.
    if (specifier === './verify-render.js') return new vm.SourceTextModule(
      await readFile(new URL('./verify-render.js', import.meta.url), 'utf8'), { context });
    throw new Error(`Unexpected import ${specifier}`);
  });
  await module.evaluate();
  await turn(); // settle the initial capture's already-resolved promises
  assert.match(elements['run-status'].textContent, /keybind_quote.bin/);
  assert.ok(elements.fields.children.length > 0);
  return { elements, seams, select: key => buttons[key].events.click(),
    file(file) { elements['quote-file'].files = [file]; return elements['quote-file'].events.change(); } };
}
function selected(p, label) {
  assert.match(p.elements['run-status'].textContent, new RegExp(label.replaceAll('.', '\\.')));
  assert.equal(p.elements['term-title'].textContent, `verify ${label}`);
}
function failed(p, label) {
  selected(p, label);
  assert.equal(p.elements['run-status'].textContent, `${label}: could not verify`);
  assert.equal(p.elements.fields.children.length, 0);
  assert.equal(p.elements['term-body'].children[0].className, 'alert');
}

test('new selection immediately clears the previous outcome and measurements', async () => {
  const p = await page(); const read = deferred();
  p.seams.fetch = () => read.promise;
  const pending = p.select('plain');
  selected(p, 'tdx_quote.bin');
  assert.equal(p.elements['run-status'].textContent, 'tdx_quote.bin: loading');
  assert.equal(p.elements.fields.children.length, 0);
  assert.equal(p.elements['term-body'].textContent, 'Loading tdx_quote.bin');
  read.resolve(response()); await pending;
  assert.ok(p.elements.fields.children.length > 0);
});

for (const kind of ['http', 'network', 'json', 'verification', 'binding']) {
  test(`${kind} failure clears stale evidence and allows a later retry`, async () => {
    const p = await page();
    if (kind === 'http') p.seams.fetch = async () => ({ ok: false, status: 503 });
    if (kind === 'network') p.seams.fetch = async () => { throw new Error('offline'); };
    if (kind === 'json') p.seams.fetch = async () => ({ ...response(), json: async () => { throw new Error('bad record'); } });
    if (kind === 'verification') p.seams.verify = async () => { throw new Error('verifier unavailable'); };
    if (kind === 'binding') p.seams.bind = async () => { throw new Error('binding unavailable'); };
    await p.select('keybind');
    failed(p, 'keybind_quote.bin');
    p.seams.fetch = async () => response(); p.seams.verify = async () => result(); p.seams.bind = async () => binding();
    await p.select('plain');
    selected(p, 'tdx_quote.bin');
    assert.ok(p.elements.fields.children.length > 0);
    assert.doesNotMatch(p.elements['run-status'].textContent, /loading|could not verify/);
  });
}

test('local file read errors clear results and reset the input for same-file retries', async () => {
  const p = await page(); p.elements['quote-file'].value = 'failed.bin';
  await p.file({ name: 'failed.bin', arrayBuffer: async () => { throw new Error('file unreadable'); } });
  failed(p, 'failed.bin');
  assert.equal(p.elements['quote-file'].value, '');
  await p.file({ name: 'failed.bin', arrayBuffer: async () => new ArrayBuffer(1) });
  selected(p, 'failed.bin'); assert.ok(p.elements.fields.children.length > 0);
});

for (const stage of ['fetch', 'verify', 'bind']) {
  test(`late ${stage} completion cannot replace a newer selection`, async () => {
    const p = await page(); const old = deferred(); let calls = 0;
    if (stage === 'fetch') p.seams.fetch = () => ++calls === 1 ? old.promise : Promise.resolve(response());
    if (stage === 'verify') p.seams.verify = () => ++calls === 1 ? old.promise : Promise.resolve(result());
    if (stage === 'bind') p.seams.bind = () => old.promise;
    const pending = p.select('keybind'); await turn();
    await p.select('manifest');
    const status = p.elements['run-status'].textContent;
    const body = p.elements['term-body'].textContent;
    old.resolve(stage === 'fetch' ? response() : stage === 'verify' ? result() : binding());
    await pending;
    selected(p, 'tdx_quote_manifest.bin');
    assert.equal(p.elements['run-status'].textContent, status);
    assert.equal(p.elements['term-body'].textContent, body);
  });
}

test('late failure cannot replace a newer successful result', async () => {
  const p = await page(); const old = deferred(); let calls = 0;
  p.seams.fetch = () => ++calls === 1 ? old.promise : Promise.resolve(response());
  const pending = p.select('plain');
  await p.select('manifest');
  const status = p.elements['run-status'].textContent;
  old.reject(new Error('old request offline')); await pending;
  selected(p, 'tdx_quote_manifest.bin');
  assert.equal(p.elements['run-status'].textContent, status);
  assert.ok(p.elements.fields.children.length > 0);
});

test('capture selection supersedes an in-flight local file read', async () => {
  const p = await page(); const old = deferred();
  const pending = p.file({ name: 'old.bin', arrayBuffer: () => old.promise });
  await p.select('manifest');
  old.resolve(new ArrayBuffer(1)); await pending;
  selected(p, 'tdx_quote_manifest.bin');
});

test('local file selection supersedes an in-flight capture', async () => {
  const p = await page(); const old = deferred();
  p.seams.fetch = () => old.promise;
  const pending = p.select('plain');
  await p.file({ name: 'latest.bin', arrayBuffer: async () => new ArrayBuffer(1) });
  old.resolve(response()); await pending;
  selected(p, 'latest.bin');
});

// Reject only after the old operation has actually entered the selected stage.
for (const stage of ['verify', 'bind', 'file']) {
  test(`late ${stage} rejection leaves the newer result intact`, async () => {
    const p = await page();
    const old = deferred(), entered = deferred();
    const stall = () => { entered.resolve(); return old.promise; };
    if (stage === 'verify') {
      let calls = 0;
      p.seams.verify = () => ++calls === 1 ? stall() : Promise.resolve(result());
    }
    if (stage === 'bind') p.seams.bind = stall;
    const pending = stage === 'file'
      ? p.file({ name: 'old.bin', arrayBuffer: stall })
      : p.select('keybind');
    await entered.promise;
    await p.select('manifest');
    const before = Object.fromEntries(['run-status', 'term-body', 'term-title', 'fields']
      .map(id => [id, p.elements[id].textContent]));
    assert.match(before['run-status'], /quote ACCEPTED; record binding NOT CHECKED/);
    assert.ok(p.elements.fields.children.length > 0);
    old.reject(new Error('old selection failed'));
    await pending;
    selected(p, 'tdx_quote_manifest.bin');
    for (const [id, value] of Object.entries(before)) assert.equal(p.elements[id].textContent, value);
  });
}
