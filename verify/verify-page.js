/* Drives /verify/: loads a capture or a local file and renders the result of
 * verify/tdx-verify.js. Every value shown comes from the verifier's result
 * object and is written with textContent, never as markup.
 */
import { verifyTdxQuote } from './tdx-verify.js';
import { checkKeyBinding } from './key-binding.js';
import { render } from './verify-render.js';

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

async function run(bytes, label, record) {
  $('run-status').textContent = `Verifying ${label}`;
  const result = await verifyTdxQuote(bytes);
  render(result, label, bytes.byteLength, record ? await checkKeyBinding(result, record, bytes) : null);
}

async function fetchOk(file, label) {
  const response = await fetch(new URL(file, import.meta.url));
  if (!response.ok) throw new Error(`could not load ${label} (HTTP ${response.status})`);
  return response;
}

async function runCapture(key) {
  const capture = CAPTURES[key];
  try {
    const quote = new Uint8Array(await (await fetchOk(capture.file, capture.label)).arrayBuffer());
    const record = capture.record ? (await (await fetchOk(capture.record, 'the TRACE record')).json()).record : null;
    await run(quote, capture.label, record);
  } catch (error) {
    $('term-body').replaceChildren(line(error.message, 'alert'));
  }
}

document.querySelectorAll('[data-capture]').forEach((button) => {
  button.addEventListener('click', () => runCapture(button.getAttribute('data-capture')));
});

const input = $('quote-file');
$('load-file').addEventListener('click', () => input.click());
input.addEventListener('change', async () => {
  const file = input.files && input.files[0];
  if (!file) return;
  await run(new Uint8Array(await file.arrayBuffer()), file.name);
  input.value = '';
});

$('verifier').hidden = false;
runCapture('keybind');
