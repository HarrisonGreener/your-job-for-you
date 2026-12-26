import { ai, config } from './config.mjs';

export class QuotaError extends Error {}
/** Running totals, used by the scenario test. */
export const usage = { calls: 0, input: 0, output: 0 };
const wait = ms => new Promise(r => setTimeout(r, ms));

/** OpenAI's strict mode needs every object to say that nothing extra is allowed. */
const strict = x => Array.isArray(x) ? x.map(strict) : x && typeof x === 'object'
  ? { ...Object.fromEntries(Object.entries(x).map(([k, v]) => [k, strict(v)])), ...(x.type === 'object' && { additionalProperties: false }) } : x;

const PROVIDERS = {
  gemini: {
    url: 'https://generativelanguage.googleapis.com/v1beta/interactions',
    headers: key => ({ 'x-goog-api-key': key, 'Api-Revision': '2026-05-20' }),
    body: ({ system, input, schema }, model) => ({ model, system_instruction: system, input, store: false, response_format: { type: 'text', mime_type: 'application/json', schema } }),
    text: j => (j.steps ?? []).filter(s => s.type === 'model_output').flatMap(s => s.content ?? []).filter(c => c.type === 'text').map(c => c.text).join(''),
  },
  openai: {
    url: 'https://api.openai.com/v1/responses',
    headers: key => ({ authorization: `Bearer ${key}` }),
    body: ({ system, input, schema }, model) => ({ model, instructions: system, input, store: false, text: { format: { type: 'json_schema', name: 'draft', strict: true, schema: strict(schema) } } }),
    text: j => (j.output ?? []).filter(o => o.type === 'message').flatMap(o => o.content ?? []).filter(c => c.type === 'output_text').map(c => c.text).join(''),
  },
};

/** One structured answer. The agent gets no tools: it can only return text for review. */
export async function ask(request) {
  const p = PROVIDERS[config.provider], { name, key, model } = ai();
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(p.url, {
      method: 'POST', headers: { 'content-type': 'application/json', ...p.headers(key) },
      body: JSON.stringify(p.body(request, model)), signal: AbortSignal.timeout(120_000),
    });
    const body = await res.text();
    if (res.status === 401 || /API_KEY_INVALID/.test(body)) throw new Error(`${name} did not accept the key. Copy it again and check nothing is missing.`);
    if (/insufficient_quota|billing_hard_limit/.test(body)) throw new QuotaError(`Your ${name} account has no credit left. Add some under Billing on the ${name} website.`);
    if ((res.status === 429 || res.status >= 500) && attempt < 2) { await wait(config.retryMs * 3 ** attempt); continue; }
    if (res.status === 429) throw new QuotaError(`${name} usage limit reached. The rest will be tried again later.`);
    if (!res.ok) throw new Error(`${name} returned ${res.status}: ${body.slice(0, 300)}`);
    const json = JSON.parse(body), text = p.text(json);
    usage.calls++; usage.input += json.usage?.input_tokens ?? json.usage?.total_input_tokens ?? 0; usage.output += json.usage?.output_tokens ?? json.usage?.total_output_tokens ?? 0;
    if (!text) throw new Error(`${name} returned an empty answer.`);
    try { return JSON.parse(text); } catch { throw new Error(`${name} returned an answer that was cut short.`); }
  }
}
