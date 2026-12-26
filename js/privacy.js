const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Every name the school files know about, whole and in parts. */
export function knownNames(s, extra = []) {
  const full = [...s.students.flatMap(x => [x.name, x.parent_name, x.teacher]), ...s.staff.map(x => x.name), ...extra].filter(Boolean);
  const titles = /^(mr|mrs|ms|miss|mdm|madam|dr)\.?$/i;
  return [...new Set(full.flatMap(n => [n, ...n.split(/\s+/)]))].filter(n => n.length > 1 && !titles.test(n));
}

/** Swaps names, emails and phone numbers for placeholders. `restore` puts them back. */
export function pseudonymiser(names) {
  const tokens = new Map(), back = new Map();
  const fulls = [...new Set(names.filter(n => /\s/.test(n)))], parts = new Map();
  /** "Arjun" gets [[NAME3B]] when only one person, [[NAME3]], has that name, so the AI can tell they are the same. */
  const partOf = v => { const whose = fulls.filter(n => n !== v && n.split(/\s+/).includes(v)); if (whose.length !== 1) return null; const base = token(whose[0], 'NAME').slice(2, -2), n = (parts.get(base) ?? 0) + 1; parts.set(base, n); return n < 26 ? `[[${base}${String.fromCharCode(65 + n)}]]` : null; };
  const token = (v, p) => {
    if (!tokens.has(v)) { const t = p === 'NAME' && partOf(v) || `[[${p}${tokens.size + 1}]]`; tokens.set(v, t); back.set(t, v); }
    return tokens.get(v);
  };
  const sorted = [...names].sort((a, b) => b.length - a.length);
  const nameRe = sorted.length ? new RegExp(`(?<![\\p{L}\\p{N}])(?:${sorted.map(esc).join('|')})(?![\\p{L}\\p{N}])`, 'gu') : null;
  const hideText = t => {
    t = t.replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, v => token(v, 'EMAIL'))
      .replace(/(?<![\w[])\+?\d(?:[ -]?\d){7,}(?!\w)/g, v => /^\d{4}-\d\d-\d\d$/.test(v) ? v : token(v, 'PHONE'));
    return nameRe ? t.replace(nameRe, v => token(v, 'NAME')) : t;
  };
  const walk = (x, f) => typeof x === 'string' ? f(x) : Array.isArray(x) ? x.map(y => walk(y, f))
    : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, walk(v, f)])) : x;
  // The AI sometimes makes up a short code for a person's first name. That's clear when the name has two parts. If not, the full name is used.
  const short = m => { const full = /[A-Z]\]\]$/.test(m) && back.get(m.replace(/[A-Z]\]\]$/, ']]')), w = full ? full.split(/\s+/) : []; return w.length === 2 ? w[0] : full || undefined; };
  return {
    hide: x => walk(x, hideText),
    restore: x => walk(x, t => t.replace(/\[\[[A-Z]+\d+[A-Z]?\]\]/g, m => back.get(m) ?? short(m) ?? m).replace(/(?<![\w[])(?:NAME|EMAIL|PHONE)\d+[A-Z]?(?![\w\]])/g, m => back.get(`[[${m}]]`) ?? m)),
  };
}

const ANY = /self[- ]?harm|suicid|kill (?:my|him|her|them)sel|end (?:my|his|her|their) life|not want to (?:live|be alive)|(?:don'?t|doesn'?t) want to (?:live|be here any ?more|be alive)|\babus(?:e|ed|ive|ing)\b|sexual|molest|touched (?:me|him|her)|(?:hits?|hitting|hurts?|hurting|beats?|beating) (?:me|him|her|them|my(?:self)?|himself|herself)\b|unsafe at home|afraid (?:to go|of going) home|scared (?:to go|of going) home|eating disorder|not eating|cutting (?:my|him|her)self|run(?:ning)? away from home|groom(?:ed|ing)|violen(?:t|ce) at home|domestic violence/i;
const FIRST_PERSON = /\b(?:I|I'm|I am|I've)\b[^.!?]{0,40}(?:self[- ]?harm|suicidal|kill myself|end my life|cut(?:ting)? myself|hurt(?:ing)? myself|not want to live|don'?t want to (?:live|be alive|be here any ?more)|scared to go home|afraid to go home|being abused|unsafe at home)|(?:hits|beats|hurts|touched|touches|abuses) me\b/i;

/**
 * Plain-code welfare check, so that a worrying message is flagged even if the AI misses it or is not available.
 * Essays use the narrower test, because set texts often deal with violence and suicide.
 * It is a safety net, not a guarantee: it only knows these phrases.
 */
export const welfareMatch = (text, kind) => text.replace(/[\u2018\u2019]/g, "'").match(kind === 'work' ? FIRST_PERSON : ANY)?.[0] ?? null;
