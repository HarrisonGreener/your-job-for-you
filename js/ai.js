import { config } from './config.js';
import { local } from './local.js';

export class QuotaError extends Error {}
/** Running totals, used by the scenario test. */
export const usage = { calls: 0, input: 0, output: 0 };

/** OpenAI's strict mode needs every object to say that nothing extra is allowed. */
const strict = x => Array.isArray(x) ? x.map(strict) : x && typeof x === 'object'
  ? { ...Object.fromEntries(Object.entries(x).map(([k, v]) => [k, strict(v)])), ...(x.type === 'object' && { additionalProperties: false }) } : x;

/** One structured answer from the user's ChatGPT plan. */
export async function ask({ system, input, schema }) {
  let r;
  try { r = await local('ask', { body: { system, input, schema: strict(schema) } }); }
  catch (e) {
    if (e.signIn) config.ai = false;
    if (e.limit) config.limit = true;
    throw e.quota ? new QuotaError(e.message) : e;
  }
  config.limit = false; usage.calls++; usage.input += r.usage.input; usage.output += r.usage.output;
  try { return JSON.parse(r.text); } catch { throw new Error('ChatGPT returned an answer that was cut short.'); }
}
/** Asks who is signed in and which models the plan has. */
export async function checkSignIn() {
  const s = await local('status', { method: 'GET' });
  config.ai = s.signedIn; config.account = s; config.google = s.google; config.outlook = s.outlook;
  return s;
}
