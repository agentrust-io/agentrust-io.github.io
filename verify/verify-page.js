/* Drives /verify/: loads a capture or a local file and renders the result of
 * verify/tdx-verify.js. Every value shown comes from the verifier's result
 * object and is written with textContent, never as markup.
 */
import { verifyTdxQuote } from './tdx-verify.js';
import { checkKeyBinding } from './key-binding.js';
import { line, render } from './verify-render.js';

const CAPTURES = {
  keybind: {
    file: 'fixtures/gcp-tdx-2026-09-14-keybind_quote.bin',
    label: 'keybind_quote.bin',
    record: 'fixtures/gcp-tdx-2026-09-14-keybind_record.json',
  },
  plain: { file: 'fixtures/gcp-tdx-2026-07-21-tdx_quote.bin', label: 'tdx_quote.bin' },
  manifest: { file: 'fixtures/gcp-tdx-2026-07-21-tdx_quote_manifest.bin', label: 'tdx_quote_manifest.bin' },
};

const $ = (id) => document.getElementById(id);

// A result belongs only to the most recently selected input. Reads and
// verification may finish out of order; stale completions never update the UI.
let latestRequest = 0;

function requestMessage(text, kind) {
  $('term-body').replaceChildren(line(text, kind));
}

async function run(load, label) {
  const request = ++latestRequest;
  $('term-title').textContent = `verify ${label}`;
  requestMessage(`Loading ${label}`, 'dim');
  $('fields').replaceChildren();
  $('run-status').textContent = `${label}: loading`;
  try {
    const { bytes, record } = await load();
    if (request !== latestRequest) return;
    $('run-status').textContent = `Verifying ${label}`;
    const result = await verifyTdxQuote(bytes);
    if (request !== latestRequest) return;
    const binding = record ? await checkKeyBinding(result, record, bytes) : null;
    if (request !== latestRequest) return;
    render(result, label, bytes.byteLength, binding);
  } catch (error) {
    if (request !== latestRequest) return;
    requestMessage(error instanceof Error ? error.message : String(error), 'alert');
    $('fields').replaceChildren();
    $('run-status').textContent = `${label}: could not verify`;
  }
}

async function fetchOk(file, label) {
  const response = await fetch(new URL(file, import.meta.url));
  if (!response.ok) throw new Error(`could not load ${label} (HTTP ${response.status})`);
  return response;
}

function runCapture(key) {
  const capture = CAPTURES[key];
  return run(async () => {
    const bytes = new Uint8Array(await (await fetchOk(capture.file, capture.label)).arrayBuffer());
    const record = capture.record ? (await (await fetchOk(capture.record, 'the TRACE record')).json()).record : null;
    return { bytes, record };
  }, capture.label);
}

document.querySelectorAll('[data-capture]').forEach((button) => {
  button.addEventListener('click', () => runCapture(button.getAttribute('data-capture')));
});

const input = $('quote-file');
$('load-file').addEventListener('click', () => input.click());
input.addEventListener('change', async () => {
  const file = input.files && input.files[0];
  if (!file) return;
  // Reset immediately so retrying the same file fires change, even after a read error.
  input.value = '';
  await run(async () => ({ bytes: new Uint8Array(await file.arrayBuffer()) }), file.name);
});

$('verifier').hidden = false;
runCapture('keybind');
