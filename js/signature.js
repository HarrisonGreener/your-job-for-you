// How the user's emails end. It's added here, so none of it is sent to ChatGPT.
import { listItems, setSetting, setting, updateItem } from './db.js';

export const SIGN_OFFS = ['Kind regards', 'Best wishes', 'Warm regards', 'Many thanks', 'Yours sincerely'];
const ROLE = 'Deputy Head (Academic)', tidy = (t, max) => String(t ?? '').replace(/[^\S\n]+/g, ' ').trim().slice(0, max);
/** The user's choices. An empty sign-off lets each reply use the one that suits it. */
export const ending = () => ({ off: '', role: ROLE, school: '', phone: '', extra: '', ...setting('ending', {}), name: setting('my_name', '') });
const lines = e => [e.name, e.role, e.school, e.phone, e.extra].filter(Boolean).join('\n');
const CLOSE = /\n([A-Z][a-z]+(?: [a-z]+)?),?[ \t]*\n+$/;

const SIGNED = /\n(?:kind regards|best wishes|warm regards|best regards|many thanks|with thanks|regards|thanks|thank you|yours sincerely|yours faithfully|all the best|best),?[ \t]*$/i;
/** Gives a draft the user's own ending. `always` adds one even if the AI left it off or wrote only "Kind regards". */
export function sign(text, e = ending(), always = true) {
  let at = text.trimEnd().replace(/\nDeputy Head(?:,? Academic)?$/, `\n${ROLE}`);
  if (!at.endsWith(`\n${ROLE}`)) {
    if (SIGNED.test(at)) at = `${at.replace(/,$/, '')},\n${ROLE}`;
    else if (always && at && !at.split('\n').slice(-4).some(l => SIGNED.test('\n' + l))) at = `${at}\n\n${e.off || 'Kind regards'},\n${ROLE}`;
    else return text;
  }
  let top = at.slice(0, -ROLE.length); if (e.off && CLOSE.test(top)) top = top.replace(CLOSE, () => `\n${e.off},\n`);
  return top.trimEnd() + '\n' + (lines(e) || ROLE);
}
/** The reverse, for when ChatGPT rewrites a reply. */
export function unsign(text, e = ending()) { const at = text.trimEnd(), end = '\n' + lines(e); return end.length > 1 && at.endsWith(end) ? `${at.slice(0, -end.length)}\n${ROLE}` : text; }

/** Saves the ending, and puts it on the replies that are waiting. Ones whose ending was changed by hand are left alone. */
export function saveEnding(b) {
  const old = ending(), e = { off: SIGN_OFFS.includes(b.off) ? b.off : '', role: tidy(b.role, 80).replace(/\n/g, ' '), school: tidy(b.school, 80).replace(/\n/g, ' '), phone: tidy(b.phone, 40).replace(/\n/g, ' '), extra: tidy(b.extra, 300).replace(/\n{2,}/g, '\n') };
  const plain = listItems(i => i.action === 'send_email' && i.status === 'pending').map(i => [i, unsign(i.draft, old)]);
  setSetting('my_name', tidy(b.name, 60).replace(/\n/g, ' ')); setSetting('ending', e);
  for (const [i, text] of plain) { const draft = sign(text, ending(), false); if (draft !== i.draft) updateItem(i.id, { draft }); }
}
