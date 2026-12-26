import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const ROOT = join(import.meta.dirname, '..');
const e = process.env;

const dataDir = e.HOD_DATA_DIR || join(ROOT, 'data');
mkdirSync(dataDir, { recursive: true });
// Choices made in Settings. They win over .env.
const setupFile = join(dataDir, 'setup.json');
const setup = existsSync(setupFile) ? JSON.parse(readFileSync(setupFile, 'utf8')) : {};
export function saveSetup(change) {
  Object.assign(setup, change);
  writeFileSync(setupFile, JSON.stringify(setup), { mode: 0o600 });
  // Google details apply at once. Changing school needs a restart, because each has its own database.
  if (change.googleId) { config.googleId = change.googleId; config.googleSecret = change.googleSecret; }
}
export const title = () => setup.title || 'Your Job For You';
export const nextMode = () => setup.mode ?? config.mode;

export const config = {
  mode: (setup.mode ?? e.SCHOOL_DATA) === 'real' ? 'real' : 'sample',
  provider: e.AI_PROVIDER === 'gemini' ? 'gemini' : 'openai',
  geminiKey: e.GEMINI_API_KEY || '',
  geminiModel: e.GEMINI_MODEL || 'gemini-3.5-flash-lite',
  openaiKey: e.OPENAI_API_KEY || '',
  openaiModel: e.OPENAI_MODEL || 'gpt-6-luna',
  billing: e.GEMINI_BILLING === 'paid' ? 'paid' : 'free',
  googleId: setup.googleId || e.GOOGLE_CLIENT_ID || '',
  googleSecret: setup.googleSecret || e.GOOGLE_CLIENT_SECRET || '',
  tz: e.TIMEZONE || 'Asia/Singapore',
  retryMs: 4000,
  port: Number(e.PORT) || 4310,
  dataDir,
  schoolDir: e.HOD_SCHOOL_DIR || join(ROOT, 'school'),
};

// The key pasted into Settings is kept in this file on this computer, and wins over .env.
const aiFile = e.HOD_AI_FILE || join(config.dataDir, 'ai.json');
const useAi = ({ provider, key, model }) => {
  config.provider = provider;
  config[`${provider}Key`] = key;
  if (model) config[`${provider}Model`] = model;
};
if (existsSync(aiFile)) useAi(JSON.parse(readFileSync(aiFile, 'utf8')));
/** Tries the new settings first and only keeps them if they work. */
export async function saveAi(next, check) {
  const { provider, geminiKey, openaiKey, geminiModel, openaiModel } = config;
  useAi(next);
  try { await check(); } catch (err) { Object.assign(config, { provider, geminiKey, openaiKey, geminiModel, openaiModel }); throw err; }
  writeFileSync(aiFile, JSON.stringify(next), { mode: 0o600 });
}
export function forgetAi() { rmSync(aiFile, { force: true }); config.openaiKey = config.geminiKey = ''; }

/** The AI in use right now: its name, key and model. */
export const ai = () => config.provider === 'openai'
  ? { name: 'OpenAI', key: config.openaiKey, model: config.openaiModel, free: false }
  : { name: 'Gemini', key: config.geminiKey, model: config.geminiModel, free: config.billing !== 'paid' };

/** Date and time in the school's time zone. */
export function schoolNow(date = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: config.tz, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short',
  }).formatToParts(date).map(x => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}`, day: p.weekday };
}
export const daysUntil = d => Math.round((Date.parse(d) - Date.parse(schoolNow().date)) / 864e5);
