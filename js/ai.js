import { config } from './config.js';

export class QuotaError extends Error {}
/** Running totals, used by the scenario test. */
export const usage = { calls: 0, input: 0, output: 0 };
const wait = ms => new Promise(r => setTimeout(r, ms));

/** OpenAI's strict mode needs every object to say that nothing extra is allowed. */
const strict = x => Array.isArray(x) ? x.map(strict) : x && typeof x === 'object'
  ? { ...Object.fromEntries(Object.entries(x).map(([k, v]) => [k, strict(v)])), ...(x.type === 'object' && { additionalProperties: false }) } : x;

const answer = j => (j.output ?? []).filter(o => o.type === 'message').flatMap(o => o.content ?? []).filter(c => c.type === 'output_text').map(c => c.text).join('');

const BAD_KEY = 'OpenAI did not accept the key. Copy it again and check nothing is missing.';
/** OpenAI hides some refusals from web pages, so the reason has to be worked out with a second, simpler question. */
async function explain(e, key) {
  if (e.name === 'TimeoutError') return new Error('OpenAI took too long to answer. Try again.');
  const r = await fetch('https://api.openai.com/v1/models', { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(20_000) }).catch(() => null);
  if (!r) return new Error('Could not reach OpenAI. Check your internet connection.');
  if (r.status === 401) return new Error(BAD_KEY);
  return new QuotaError('OpenAI refused the request. Check that your account has credit under Billing on the OpenAI website. It will be tried again later.');
}

/** One structured answer. The agent gets no tools: it can only return text for review. */
export async function ask({ system, input, schema }, key = config.key) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(120_000),
      body: JSON.stringify({ model: config.model, instructions: system, input, store: false, text: { format: { type: 'json_schema', name: 'draft', strict: true, schema: strict(schema) } } }),
    }).catch(async e => { throw await explain(e, key); });
    const body = await res.text();
    if (res.status === 401) throw new Error(BAD_KEY);
    if (/insufficient_quota|billing_hard_limit/.test(body)) throw new QuotaError('Your OpenAI account has no credit left. Add some under Billing on the OpenAI website.');
    if ((res.status === 429 || res.status >= 500) && attempt < 2) { await wait(config.retryMs * 3 ** attempt); continue; }
    if (res.status === 429) throw new QuotaError('OpenAI usage limit reached. The rest will be tried again later.');
    if (!res.ok) throw new Error(`OpenAI returned ${res.status}: ${body.slice(0, 300)}`);
    const json = JSON.parse(body), text = answer(json);
    usage.calls++; usage.input += json.usage?.input_tokens ?? 0; usage.output += json.usage?.output_tokens ?? 0;
    if (!text) throw new Error('OpenAI returned an empty answer.');
    try { return JSON.parse(text); } catch { throw new Error('OpenAI returned an answer that was cut short.'); }
  }
}
