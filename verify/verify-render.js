/* Render the independent browser evidence checks without claiming record signature verification. */
const WORDS = { pass: ['PASS', 'ok'], fail: ['FAIL', 'alert'], 'not-run': ['not run', 'dim'] };

const $ = (id) => document.getElementById(id);

function line(text, kind) {
  const div = document.createElement('div');
  if (kind) div.className = kind;
  div.textContent = text;
  return div;
}

function row(name, value) {
  const tr = document.createElement('tr');
  const th = document.createElement('td');
  th.textContent = name;
  const td = document.createElement('td');
  const code = document.createElement('code');
  // A 96-character measurement has no natural break, so offer one every 16
  // characters rather than letting the table push a phone-width page sideways.
  (value.match(/.{1,16}/g) || ['']).forEach((chunk, i) => {
    if (i) code.append(document.createElement('wbr'));
    code.append(chunk);
  });
  td.append(code);
  tr.append(th, td);
  return tr;
}

export function render(result, label, size, binding) {
  $('term-title').textContent = `verify ${label}`;
  const body = $('term-body');
  body.replaceChildren(line(`quote: ${label}, ${size} bytes`, 'dim'));
  result.steps.forEach((step, i) => {
    const [word, kind] = WORDS[step.status];
    body.append(line(`${i === 0 ? 'profile' : `step ${i}`}: ${step.label}: ${word}`, kind));
    if (step.detail) body.append(line(step.detail, 'dim'));
  });
  if (result.quote) body.append(line(`REPORTDATA[0:32]: ${result.quote.reportData.slice(0, 64)}`, 'dim'));
  const bound = Boolean(binding && binding.bound && binding.sameQuote && binding.sameMeasurement);
  const quoteStatus = result.accepted ? 'ACCEPTED' : 'REJECTED';
  body.append(result.accepted
    ? line('TDX quote verification: ACCEPTED. The chain ends at the pinned Intel root.', 'ok')
    : line(`TDX quote verification: REJECTED. ${result.error}`, 'alert'));
  if (binding) {
    body.append(line(`record key SHA-256: ${binding.keyHash}`, 'dim'));
    const [word, kind] = WORDS[bound ? 'pass' : 'fail'];
    body.append(line(`TRACE record-to-quote key binding: ${word}. Checks the public key named in the record, the embedded quote and MRTD.`, kind));
  } else {
    body.append(line('TRACE record-to-quote key binding: NOT CHECKED (no record supplied).', 'dim'));
  }
  body.append(line('TRACE record signature verification: NOT CHECKED in this browser.', 'dim'));
  body.append(line(`checked ${result.checkedAt} against this device's clock`, 'dim'));

  const fields = $('fields');
  fields.replaceChildren();
  if (result.quote) {
    fields.append(row('MRTD', result.quote.mrtd));
    result.quote.rtmrs.forEach((value, i) => fields.append(row(`RTMR${i}`, value)));
    fields.append(row('REPORTDATA', result.quote.reportData));
  }
  result.chain.forEach((cert, i) => {
    fields.append(row(`Certificate ${i + 1}`, `${cert.subject}, valid ${cert.notBefore.slice(0, 10)} to ${cert.notAfter.slice(0, 10)}`));
  });
  const bindingStatus = binding ? (bound ? 'PASS' : 'FAIL') : 'NOT CHECKED (no record supplied)';
  $('run-status').textContent = `${label}: quote ${quoteStatus}; record binding ${bindingStatus}; record signature NOT CHECKED`;
}

export function renderLoadError(error) {
  $('term-body').replaceChildren(line(error.message, 'alert'));
}
