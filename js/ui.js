import { flush, routes, start } from './api.js';
import { decode, DOCUMENTS, readDocument } from './documents.js';
import { SIGN_OFFS } from './signature.js';
import { calendar, isDay, MODES } from './calendar.js';
import { autoName, craftFor, isAuto, MAX_TEXT, YEARS, yearIn } from './experts.js';
import { REPEATS } from './schedule.js';
import { lessonsOn } from './timetable.js';
import { CHOICES, fontCss, makePdf, markSheet } from './pdf.js';
import { hold, local, LocalError, onPhone, UNREACHABLE } from './local.js';
import { qr } from './qr.js';
import { FOLDERS, folderOf } from './folders.js';
import { gapIn, putBack, rubricText, tick, UserError } from './runner.js';

const $ = s => document.querySelector(s);
/** Builds elements. Text always goes in as text, so nothing in an email can run as code. */
function h(tag, props = {}, ...kids) {
  const [name, ...cls] = tag.split('.'), el = document.createElement(name);
  if (cls.length) el.className = cls.join(' ');
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v === true) el.setAttribute(k, ''); else if (k === 'value') el.value = v;
    else if (v !== false && v != null) el.setAttribute(k, v);
  }
  el.append(...kids.flat(9).filter(x => x != null && x !== false && x !== ''));
  return el;
}
const ICONS = {
  home: 'M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z', emails: 'M3 6h18v12H3zM3 7l9 7 9-7',
  create: 'M4 20l1-4L16 5l3 3L8 19zM14 7l3 3', mark: 'M4 13l5 5L20 6',
  cover: 'M8 7a3 3 0 1 0 6 0 3 3 0 0 0-6 0M4 20c0-4 3-6 7-6M14 17h7M18 14l3 3-3 3', students: 'M6 8a3 3 0 1 0 6 0 3 3 0 0 0-6 0M3 20c0-4 2-6 6-6s6 2 6 6M16 5a3 3 0 0 1 0 6M18 14c2 1 3 3 3 6',
  planning: 'M4 5h6a2 2 0 0 1 2 2v13a2 2 0 0 0-2-2H4zM20 5h-6a2 2 0 0 0-2 2v13a2 2 0 0 1 2-2h6z', department: 'M4 8h16v11H4zM9 8V5h6v3M4 13h16M12 12v2', agents: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  clubs: 'M7 4h10v5a5 5 0 0 1-10 0zM7 5H4v2a3 3 0 0 0 3 3M17 5h3v2a3 3 0 0 1-3 3M12 14v4M8 20h8',
  schedule: 'M4 6h16v14H4zM4 10h16M8 3v5M16 3v5M9 15l2 2 4-4',
  subjects: 'M4 4h5v16H4zM9 4h5v16H9zM14.5 5.5l4-1 3 14.5-4 1z', support: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M5.6 5.6l3.6 3.6M14.8 14.8l3.6 3.6M18.4 5.6l-3.6 3.6M9.2 14.8l-3.6 3.6',
  history: 'M12 7v5l3 2M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18', settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4', back: 'M15 5l-7 7 7 7',
};
function icon(n) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS(s.namespaceURI, 'path');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); p.setAttribute('d', ICONS[n]); s.append(p); return s;
}
let S, H, F, P, O, Q, last = '', timer, courses = [], ins = {};
const phone = matchMedia('(max-width:860px)');
const edits = new Map(); // unsaved changes, kept while the page refreshes
const edit = id => edits.get(id) ?? edits.set(id, {}).get(id);
const view = () => (location.hash.slice(1) || 'home').split('/');
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
function toast(t, undo) { $('#toast').replaceChildren(t, undo ? h('button', { type: 'button', async onclick() { try { toast((await api('reject/undo', { id: undo })).message); } catch (x) { toast(x.message); } await refresh(true); } }, 'Undo') : ''); clearTimeout(timer); timer = setTimeout(() => $('#toast').textContent = '', Math.max(4000, t.length * 60)); }
async function api(path, body = {}) {
  try { return await routes[path](body); }
  catch (e) { if (!(e instanceof UserError || e instanceof LocalError)) console.error(e); throw e; }
}
/** Offers some text as a file to save. */
function download(name, text, type = 'text/plain') {
  const url = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }));
  h('a', { href: url, download: name.replace(/[\\/:*?"<>|]+/g, '-') }).click(); setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
/** A button that opens the file chooser. */
const choose = (label, { accept, multiple, main, use }) => { const i = h('input', { type: 'file', accept, multiple, hidden: true, async onchange() { try { await use([...i.files]); } catch (e) { toast(e.message); } i.value = ''; await refresh(true); } }); return [i, h('button' + (main ? '.main' : ''), { type: 'button', onclick: () => i.click() }, label)]; };
/** A text box that also takes documents: drop them on it, or choose them. */
function dropBox(id, o) {
  const box = h('textarea', { id: 'f-' + id, placeholder: o.hint, value: o.value ?? '' }), said = h('span.small.soft', { role: 'status' }, 'or drop it in the box');
  const add = async files => {
    said.textContent = 'Reading...'; const done = [], bad = [];
    for (const f of files) try { const { text, cut } = await readDocument(f, { columns: o.columns }); box.value = [box.value.trim(), text].filter(Boolean).join('\n\n'); done.push(f.name + (cut ? ' (only the first part, because it is very long)' : '')); } catch (e) { bad.push(e.message); }
    said.textContent = [done.length && `Added ${done.join(', ')}.`, ...bad].filter(Boolean).join(' ');
  };
  const pick = h('input', { type: 'file', accept: DOCUMENTS, multiple: true, hidden: true, async onchange() { await add([...pick.files]); pick.value = ''; } });
  const wrap = h('div.drop', { ondragover: e => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); wrap.classList.add('over'); } }, ondragleave: () => wrap.classList.remove('over'),
    ondrop: e => { wrap.classList.remove('over'); if (e.dataTransfer.files.length) { e.preventDefault(); add([...e.dataTransfer.files]); } } }, box, h('div.row', {}, pick, h('button.plain', { type: 'button', onclick: () => pick.click() }, 'Add a document'), said));
  return wrap;
}
// A document dropped beside a box would otherwise open in place of the app.
for (const n of ['dragover', 'drop']) addEventListener(n, e => { if ([...e.dataTransfer?.types ?? []].includes('Files')) e.preventDefault(); });
/** Runs a button's action once, showing that it is working. */
const act = (label, busy, fn, cls = '') => h('button' + (cls && '.' + cls), { type: 'button', async onclick(e) {
  const b = e.currentTarget; b.disabled = true; b.textContent = busy; let ok = true;
  try { const r = await fn(); if (r?.reload || r?.go) return leave(r); if (r?.message) toast(r.message, r.undo); } catch (x) { ok = false; toast(x.message); }
  b.disabled = false; b.textContent = label;
  // After a problem, keep a filled-in form exactly as it was.
  if (ok || !b.closest('.card')?.querySelector('.form')) await refresh(true);
} }, label);
const when = t => t ? new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: S.tz }) : 'not yet';
/** Shows 2026-12-27 as 27 Dec. */
const dates = t => (t ?? '').replace(/\b\d{4}-\d\d-\d\d\b/g, d => Number.isNaN(Date.parse(d)) ? d : new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }));
const often = a => a.every === 'poll' ? 'Checks every 10 minutes' : a.every === 'day' ? `Works every day at ${a.at}` : `Works every ${{ Mon: 'Monday', Tue: 'Tuesday', Wed: 'Wednesday', Thu: 'Thursday', Fri: 'Friday' }[a.every.slice(0, 3)]} at ${a.every.slice(4)}`;
const agentName = id => S.agents.find(a => a.id === id)?.name ?? '';
const KINDS = [['parent', 'Parents'], ['student', 'Students'], ['staff', 'Staff'], ['other', 'Others']], kindOf = i => i.meta.from ?? 'parent';
let prefill = null; // carries a request from an email into the create form
/** The tabs. Each kind of work waits in its own one. `make` is the agent you can ask for something. */
const AREAS = {
  emails: { name: 'Emails', agents: ['inbox'] },
  create: { name: 'Create work', about: 'Worksheets, homework, quizzes', make: 'resources', ask: 'New', intro: 'Say what you need. You get the work, a marking rubric and teacher notes to check.', agents: ['resources'], tabs: ['Written work'] },
  mark: { name: 'Mark work', about: 'Marks and feedback', make: 'marking', ask: 'New', intro: 'Paste a piece of work. You get suggested marks and feedback to check.', agents: ['marking', 'reteach', 'moderation'], tabs: ['Marks', 'Class feedback', 'Moderation'] },
  cover: { name: 'Cover', about: 'Lessons for absent teachers', agents: ['cover'], tabs: ['Cover'] },
  students: { name: 'Students', about: 'Progress, reports and exams', agents: ['progress', 'reports', 'exams'], tabs: ['Progress', 'Reports', 'Exams'] },
  support: { name: 'Learning support', about: 'What helps each student', agents: ['support'], tabs: ['Support plans'] },
  planning: { name: 'Planning', about: 'Units, homework, options and results', agents: ['curriculum', 'homework', 'options', 'results'], tabs: ['Curriculum', 'Homework', 'Options', 'Results'] },
  clubs: { name: 'Clubs and programmes', about: 'Clubs, awards, competitions and trips', agents: ['clubs', 'enrichment'], tabs: ['Clubs and programmes', 'Events and trips'] },
  department: { name: 'Leadership', about: 'Meetings, training and budget', agents: ['briefing', 'quality', 'budget'], tabs: ['Meetings', 'Training', 'Budget'] },
};
const areaOf = i => Object.keys(AREAS).find(k => AREAS[k].agents.includes(i.agent)), waiting = k => queue(i => areaOf(i) === k).length;
/** The folder something belongs in: who an email is from, or the subject of the work. */
const KIND = { parent: 'Parents', student: 'Students', staff: 'Staff', other: 'Others' }, folder = i => isMail(i) ? KIND[kindOf(i)] : folderOf(i);
const ORDER = [...Object.values(KIND), ...FOLDERS], foldersIn = q => ORDER.filter(f => q.some(i => folder(i) === f));
const queue = f => S.pending.filter(f), isMail = i => i.agent === 'inbox';
const num = b => b.value === '' ? null : Number(b.value);
/** Opens the next thing waiting in the same list. */
function next(i) {
  if (isMail(i)) { const q = queue(x => isMail(x) && onTab(x, mailTab) && (!mailDept[mailTab] || x.dept === mailDept[mailTab])).sort((a, b) => arrived(b) - arrived(a)), n = q[q.findIndex(x => x.id === i.id) + 1] ?? q.find(x => x.id !== i.id); edits.delete(i.id); swap(n ? `emails/${n.id}` : mailTab === 'all' ? 'emails' : `emails/${mailTab}`); return; }
  const all = queue(x => areaOf(x) === areaOf(i)), same = all.filter(x => x.agent === i.agent), q = same.length > 1 ? same : all, n = q[q.findIndex(x => x.id === i.id) + 1] ?? q.find(x => x.id !== i.id);
  edits.delete(i.id); swap(`${areaOf(i)}${n ? '/' + n.id : '/' + i.agent}`);
}

/** Phones only offer the newer way of copying on encrypted pages. */
async function copy(box) { if (navigator.clipboard) return navigator.clipboard.writeText(box.value); box.focus(); box.select(); if (!document.execCommand('copy')) throw new Error('Could not copy. Select the reply and copy it yourself.'); }

/** One thing to do, with a tick box and, where it helps, a button that starts the job. */
function todo(t, showAbout) {
  return h('div.todo', {}, h('label', {}, h('input', { type: 'checkbox', async onchange(e) { try { await api('todo', { id: t.id, done: e.target.checked }); toast('Done.'); } catch (x) { toast(x.message); } setTimeout(() => refresh(true), 350); } }),
    h('span', {}, t.text, showAbout && t.about && h('small', {}, t.about))),
    t.button === 'create_work' && h('a.btn', { href: '#create', onclick: () => prefill = { topic: t.topic, notes: t.text, expert: t.suggest?.expert ? String(t.suggest.expert) : undefined, year: t.suggest?.year, why: t.suggest?.expert ? t.suggest.why : '' } }, 'Create it'));
}
const todosFor = i => S.todos.filter(t => t.item === i.id);

function detail(i) {
  const m = i.meta, e = edit(i.id), email = i.action === 'send_email', ack = i.action === 'acknowledge', marking = i.action === 'record_mark', copies = S.mode === 'real' && email && !i.sends;
  const draft = h('textarea.draft', { id: `d${i.id}`, value: e.draft ?? i.draft, oninput: x => e.draft = x.target.value });
  const total = h('span'), boxes = (m.marks ?? []).map((x, n) => h('input', { type: 'number', inputmode: 'numeric', min: 0, max: x.max, 'aria-label': `${x.name} mark`, value: (e.marks ?? m.marks.map(y => y.mark))[n], oninput() { e.marks = boxes.map(num); sum(); } }));
  const sum = () => total.textContent = m.marks ? `${boxes.reduce((a, b) => a + Number(b.value), 0)} out of ${m.marks.reduce((a, x) => a + x.max, 0)}` : '';
  sum();
  const rubric = m.rubric?.length && (e.rubric ??= m.rubric.map(c => ({ ...c })));
  const worth = h('span'), addUp = () => worth.textContent = `${rubric.reduce((a, c) => a + (c.max || 0), 0)} marks`;
  if (rubric) addUp();
  const go = act(ack ? 'I have dealt with this' : email ? copies ? 'Copy reply' : 'Send reply' : marking ? 'Approve marks' : 'Approve and save', email && !copies ? 'Sending' : 'Saving', async () => {
    const gap = !ack && gapIn(draft.value);
    if (gap) { draft.focus(); draft.setSelectionRange(gap.index, gap.index + gap[0].length); if (email) throw new Error(`Fill in ${gap[0]} before you send this.`); if (!confirm(`${gap[0]} still needs filling in. Save it anyway?`)) return { stay: true }; }
    if (email && m.from === 'staff' && S.quiet && !confirm(`Your school asks people not to email staff until ${S.quiet}. Send it now anyway?`)) return { stay: true };
    if (email && copies) await copy(draft);
    const r = await api('approve', { id: i.id, draft: ack ? undefined : draft.value, marks: m.marks && boxes.map(num), readWhole: e.read, teacherNotes: e.notes, rubric: rubric || undefined });
    next(i); return r;
  }, 'main');
  const note = h('input', { type: 'text', id: `n${i.id}`, placeholder: 'For example: make it shorter', value: e.note ?? '', oninput: x => e.note = x.target.value });
  const original = h('details', { open: ack || !phone.matches && (email || marking) }, h('summary', {}, email || ack ? 'Their message' : marking ? 'The student\u2019s work' : 'What this is based on'), h('div.text', { tabindex: 0 }, i.source));
  return h('article.item', {},
    h('div.row.tags', {}, i.priority === 'urgent' && h('span.tag.red', {}, 'Urgent'), (m.coursework || m.formal) && h('span.tag.gold', {}, m.coursework ? 'Coursework' : 'Test or exam'), h('span.tag', {}, m.expert ? `Made by ${m.expert.name}` : m.category || agentName(i.agent))),
    h('h2', {}, i.title), h('p.soft', {}, dates(i.summary)), mover(i), isMail(i) && i.meta.to?.includes('@') && [personLink(i.meta.to), pastBox(i.meta.earlier), noteBox('note' + i.id, i.meta.to.toLowerCase())],
    i.status === 'failed' && h('ul.warn.red', {}, h('li', {}, i.result)),
    m.warnings?.length > 0 && h('ul.warn' + (i.priority === 'urgent' && ack ? '.red' : ''), {}, m.warnings.slice(0, 4).map(w => h('li', {}, w)), m.warnings.length > 4 && h('details', {}, h('summary', {}, `${m.warnings.length - 4} more to check`), h('ul', {}, m.warnings.slice(4).map(w => h('li', {}, w))))),
    m.maybe_away && h('div.todos', {}, h('p', {}, `${m.maybe_away.teacher} says they will be away, but isn\u2019t in your staff list. Are they a teacher here?`), act('Yes, mark as away', 'Saving', () => api('away/add', { id: i.id }))),
    m.absence && S.away.some(a => a.teacher === m.absence.teacher && a.from === m.absence.from) && h('p.block', {}, `${m.absence.teacher} is marked as away. `, h('a', { href: '#cover' }, 'See the cover lessons')),
    todosFor(i).length > 0 && h('div.todos', {}, h('h4', {}, 'What you need to do'), todosFor(i).map(t => todo(t))), fromEmail(i),
    ack && original,
    !ack && [
      m.marks && [h('h4', {}, 'Marks: ', total), h('p.small.soft', {}, m.criteria, m.twice && `. ${m.twice.third != null ? `Marked three times: ${m.twice.first}, ${m.twice.second} and ${m.twice.third}` : `Marked twice: ${m.twice.first} and ${m.twice.second}`} out of ${m.twice.max}.${m.twice.between ? ' The marks shown are in between.' : ''}`), m.marks.map((x, n) => h('div.mark', {}, h('div', {}, boxes[n], ` / ${x.max}`), h('div', {}, h('strong', {}, `${x.code} ${x.name}`), x.second != null && h('span.small.soft', {}, ` Second mark: ${x.second}`), h('p', {}, x.reason), x.evidence && h('p.small.soft', {}, `\u201c${x.evidence}\u201d`))))],
      h('div.block', {}, h('label', { for: `d${i.id}` }, email ? 'Your reply' : marking ? 'Feedback to the student' : 'What it wrote'), email && h('p.small.soft', {}, `To ${m.to}`), email && m.from === 'staff' && S.quiet && i.status === 'pending' && h('p.small.late', {}, `It\u2019s outside school email hours. If it can wait, send this after ${S.quiet}. `, h('a', { href: '#settings/ending' }, 'Change the hours')), draft, email && !S.ending.name && h('p.small', {}, h('a', { href: '#settings/ending' }, 'Add your name to the end of your emails'))),
      (email || marking) && original,
      rubric && h('details', { open: true }, h('summary', {}, h('span', {}, 'Marking rubric, ', worth)), h('p.small.soft', {}, 'The marking agent follows this when the work is handed in.'),
        rubric.map(c => h('div.mark', {}, h('div', {}, h('input', { type: 'number', inputmode: 'numeric', min: 1, max: 100, value: c.max, 'aria-label': `Marks for ${c.name}`, oninput: x => { c.max = Number(x.target.value); addUp(); } }), ' marks'),
          h('div', {}, h('input', { type: 'text', value: c.name, 'aria-label': 'What is being marked', oninput: x => c.name = x.target.value }), h('textarea', { value: c.bands, 'aria-label': `How to award marks for ${c.name}`, oninput: x => c.bands = x.target.value }))))),
      m.teacher_notes && h('details', { open: e.notes != null }, h('summary', {}, 'Teacher notes and answers'), h('p.small.soft', {}, 'Saved separately from the student version.'), h('textarea', { 'aria-label': 'Teacher notes', value: e.notes ?? m.teacher_notes, oninput: x => e.notes = x.target.value })),
      m.sources?.length > 0 && h('details', {}, h('summary', {}, `Where the facts came from (${m.sources.length})`), h('ul', {}, m.sources.map(c => h('li', {}, `${c.claim}. `, h('span.soft', {}, `${c.label}: \u201c${c.quote}\u201d`), !c.found && h('strong', {}, ' Not found in the original.'))))),
      i.status === 'pending' && h('details', { open: e.note != null }, h('summary', {}, 'Ask for a rewrite'), h('label', { for: `n${i.id}` }, 'What should change?'), h('div.row', {}, h('div.grow', {}, note),
        act('Rewrite', 'Rewriting', async () => { const r = await api('revise', { id: i.id, note: note.value, draft: draft.value }); edits.delete(i.id); return r; })))],
    (m.coursework || m.formal) && h('label.check', {}, h('input', { type: 'checkbox', checked: !!e.read, onchange: x => e.read = x.target.checked }), 'I have read the whole piece, and these marks are my own judgement.'),
    !ack && !email && !marking && original,
    h('div.end'),
    h('div.actions', {}, go,
      !ack && act('Reject', 'Rejecting', async () => { const r = await api('reject', { id: i.id, note: e.note }); next(i); return r; }),
      h('span.small.soft', {}, i.written_by, m.checked && m.checked !== 'example' ? `. ${m.checked}.` : '')));
}
const mailItem = (i, on) => h('a.mail' + (on ? '.on' : ''), { href: `#emails/${i.id}`, 'aria-current': on && 'true' }, h('div.row', {}, h('span.from.grow', {}, senderOf(i)), h('time', {}, shortTime(i))), h('strong', {}, i.title), h('p', {}, dates(i.summary)), h('div.row.tags', {}, i.priority === 'urgent' && h('span.tag.red', {}, 'Urgent'), h('span.tag', {}, KINDS.find(k => k[0] === kindOf(i))[1].replace(/s$/, '')), i.dept && i.dept !== 'Whole school' && h('span.tag', {}, i.dept)));
const listItem = (i, on, plain) => h('a' + (on ? '.on' : ''), { href: `#${areaOf(i)}/${i.id}`, 'aria-current': on && 'true' }, h('div.row', {}, h('strong.grow', {}, i.title), plain ? h('span.tag', {}, AREAS[areaOf(i)].name) : i.priority === 'urgent' && h('span.tag.red', {}, 'Urgent')), h('p', {}, dates(i.summary)));
const clock = t => t && `${Number(t.slice(0, 2)) % 12 || 12}${t.slice(3) === '00' ? '' : ':' + t.slice(3)}${t < '12' ? 'am' : 'pm'}`, hours = e => e.start ? clock(e.start) + (e.end ? ` to ${clock(e.end)}` : '') : '';
const dayName = d => { const n = Math.round((Date.parse(d) - Date.parse(S.today)) / 864e5); return n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : new Date(d).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', ...(n > 300 && { year: 'numeric' }), timeZone: 'UTC' }); };
const whenAt = e => [e.date && dayName(e.date), hours(e), e.place].filter(Boolean).join(', ');
/** A question about something read from an email: add it, move it or take it off? */
const askEvent = (a, link) => h('div.todos.ask', {}, h('p', {}, h('strong', {}, a.change === 'cancelled' ? `Is ${a.old.title} cancelled?` : a.old ? `Has ${a.old.title} moved?` : `Are you going to this? ${a.title}`)),
  h('p.small', {}, a.old ? `It\u2019s on your schedule for ${dayName(a.old.date)}${a.old.start ? ', ' + clock(a.old.start) : ''}.${a.change === 'moved' ? ` This email says ${whenAt(a)}.` : ''}` : whenAt(a) + '.', a.clash && h('strong', {}, ` Same time as ${a.clash}.`)), link && h('p.small.soft', {}, `From ${a.who}. `, h('a', { href: '#emails/' + a.id }, 'Read the email')),
  h('div.row', {}, act(a.change === 'cancelled' ? 'Yes, take it off' : a.old ? 'Yes, move it' : 'Add to schedule', 'Saving', () => api('schedule/answer', { id: a.id, n: a.n, yes: true }), 'main'), act('No', 'Saving', () => api('schedule/answer', { id: a.id, n: a.n }))));
const eventRow = (e, day) => h('div.row.event', {}, h('div.grow', {}, h('strong', {}, e.title), e.due && h('span.tag.gold', {}, 'Due'), h('p.small.soft', {}, [day && dayName(e.date), hours(e), e.place, !day && e.note, !day && e.series && `${REPEATS.find(r => r[0] === e.repeat)[1].toLowerCase()} until ${dayName(e.until)}`].filter(Boolean).join(', ')), e.clash && h('p.small.red', {}, `Same time as ${e.clash}.`),
  !day && h('p.small.soft', {}, e.from === 'you' ? 'Added by ' : 'From ', e.item && [...S.pending, ...S.done].some(i => i.id === e.item) ? h('a', { href: '#emails/' + e.item }, `the email \u201c${e.from}\u201d`) : e.item ? `the email \u201c${e.from}\u201d` : e.from, '.')), !day && act(e.series ? 'Take off this one' : 'Take off', 'Removing', () => api('schedule/remove', { key: e.key })), !day && e.series && act('Take off all', 'Removing', async () => confirm(`Take every \u201c${e.title}\u201d off your schedule?`) ? api('schedule/remove', { key: e.key, all: true }) : null));
const SIGN = /\n+(?:kind regards|best wishes|many thanks|warm regards|best regards|regards|thanks|yours sincerely)\b[^\n]*\n/gi;
/** Offers free times in a reply, just above the sign-off. The user still reads it and sends it. */
function meet(i) {
  if (!i.meta.meet || i.status !== 'pending') return null;
  const e = edit(i.id), length = e.meet ?? 30, slots = S.free[length], say = slots.map(s => `${new Date(s.date).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })} at ${clock(s.start)}`);
  if (i.meta.offered) return h('p.block', {}, `You\u2019re offering ${i.meta.offered.map(s => `${dayName(s.date)}, ${clock(s.start)}`).join('; ')}. These times are being kept free.`);
  return h('div.todos', {}, h('h4', {}, 'They\u2019d like to meet'), !S.timetable.length ? h('p', {}, h('a', { href: '#schedule/timetable' }, 'Add your timetable'), ' to get times when you\u2019re free.') : !slots.length ? h('p', {}, 'No free times found in the next three weeks.') : [h('p', {}, `You\u2019re free on ${list(say)}.`),
    h('div.row', {}, h('select', { 'aria-label': 'How long', onchange: x => { e.meet = Number(x.target.value); x.target.blur(); render(); } }, [15, 30, 60].map(n => h('option', { value: n, selected: n === length }, `${n} minutes`))), act('Add these times to the reply', 'Adding', async () => {
      const text = e.draft ?? i.draft, line = `\n\nI could do ${list(say)}. ${slots.length > 1 ? 'Would one of those' : 'Would that'} suit you?`, at = [...text.matchAll(SIGN)].at(-1)?.index ?? text.trimEnd().length;
      const r = await api('schedule/offer', { id: i.id, slots }); e.draft = text.slice(0, at) + line + text.slice(at); return r; }))]);
}
const list = a => a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} or ${a.at(-1)}`;
/** Finds a gap for something the user wants to fit in. */
/** The user's name, job and anything else that goes at the end of every reply. */
function emailEnding() {
  const E = S.ending, get = () => Object.fromEntries(['name', 'off', 'role', 'school', 'phone', 'extra'].map(k => [k, val('end-' + k)]));
  const shown = h('div.text'), show = e => shown.textContent = [`${e.off || 'Kind regards'},`, ...[e.name, e.role, e.school, e.phone, e.extra].map(x => x.trim()).filter(Boolean)].join('\n'), row = (k, label, o) => field('end-' + k, label, { value: E[k], ...o });
  const off = field('end-off', 'Sign-off', { options: [{ value: '', label: 'Whatever suits the email' }, ...SIGN_OFFS] }); off.querySelector('select').value = E.off;
  const extra = h('div.wide-field', {}, h('label', { for: 'f-end-extra' }, 'Anything else (optional)'), h('textarea.short', { id: 'f-end-extra', maxlength: 300, placeholder: 'Office hours, room number or website', value: E.extra }));
  show(E); return h('div.card', { id: 'ending' }, h('h3', {}, 'How your emails end'), h('p.small.soft', {}, 'Added to every reply. This stays on your computer and isn\u2019t sent to ChatGPT.'),
    h('div.form', { oninput: () => show(get()) }, row('name', 'Your name', { max: 60, hint: 'Ms Tan' }), row('role', 'Job title', { max: 80, hint: 'Deputy Head (Academic)' }), row('school', 'School (optional)', { max: 80 }), row('phone', 'Phone (optional)', { max: 40, type: 'tel' }), off, extra),
    h('h4', {}, 'What people will see'), shown, h('div.row.block', {}, act('Save ending', 'Saving', () => api('ending', get()), 'main')));
}
/** The hours when the school asks people not to email staff. */
function emailHours() {
  const H = S.hours, box = (id, on, text) => h('label.check', {}, h('input', { type: 'checkbox', id, checked: on }), text), time = (id, label, v) => h('div', {}, h('label', { for: id }, label), h('input', { type: 'time', id, value: v }));
  return h('div.card.block', { id: 'hours' }, h('h3', {}, 'School email hours'), h('p.small.soft', {}, 'Reminds you before you email staff at a time your school asks people not to. You can still send it.'),
    box('hrs-on', H.on, 'Remind me'), h('div.form', {}, time('hrs-from', 'No emails from', H.from), time('hrs-to', 'until', H.to)), box('hrs-week', H.weekend, 'No emails at weekends'),
    h('div.row.block', {}, act('Save hours', 'Saving', () => api('hours', { on: $('#hrs-on').checked, weekend: $('#hrs-week').checked, from: $('#hrs-from').value, to: $('#hrs-to').value }), 'main')));
}
const COLOURS = [['#000000', 'Black'], ['#1f3a8a', 'Navy'], ['#1d6b43', 'Green'], ['#6b2fa0', 'Purple'], ['#a3271f', 'Red'], ['#7a4a12', 'Brown']];
const SAMPLE = { title: 'Example worksheet', parts: [{ text: 'Read this first\nThis is how your worksheets, rubrics and marked work will look when you download them.\n\nQuestions\n1. How does the writer make the reader feel uneasy? Use a quotation in your answer.\n2. Which word matters most, and why?' }] };
/** Font, size, spacing and colours for every PDF, with an example that changes at once. */
function pdfLook() {
  const L = S.pdf, set = style => async e => { e.target.blur?.(); try { toast((await api('pdf/style', { style: style(e.target.value) })).message); } catch (x) { toast(x.message); } await refresh(true); };
  const pick = (k, label) => h('div', {}, h('label', { for: 'pdf-' + k }, label), h('select', { id: 'pdf-' + k, onchange: set(v => ({ [k]: CHOICES[k].find(x => String(x[0]) === v)[0] })) }, CHOICES[k].map(([v, t]) => h('option', { value: String(v), selected: v === L[k] }, t))));
  const own = !COLOURS.some(c => c[0] === L.colour), page = h('div.sheet', { 'aria-label': 'Example' }), paint = (t, bold) => { const x = h(bold ? 'strong' : 'span', {}, t || '\u00a0'); if (bold) x.style.color = L.colour; return x; };
  Object.assign(page.style, { background: L.paper, fontFamily: fontCss(L.font), fontSize: L.size * 1.25 + 'px', lineHeight: String(L.spacing), padding: `24px ${Math.round(L.margin * 0.6)}px` });
  page.append(paint('Questions', true), paint('1. How does the writer make the reader feel uneasy? Use a quotation in your answer.'), paint('2. Which word matters most, and why?'));
  return h('div.card', { id: 'pdf' }, h('h3', {}, 'How PDFs look'), h('p.small.soft', {}, 'Used for created work, rubrics, teacher notes and marking.'), h('div.form', {}, pick('font', 'Font'), pick('size', 'Text size'), pick('spacing', 'Line spacing'), pick('margin', 'Margins'), pick('paper', 'Page colour'),
    h('div', {}, h('label', { for: 'pdf-colour' }, 'Heading colour'), h('div.row', {}, h('select.grow', { id: 'pdf-colour', onchange: e => e.target.value === 'own' ? $('#pdf-own').click() : set(v => ({ colour: v }))(e) }, COLOURS.map(([v, t]) => h('option', { value: v, selected: v === L.colour }, t)), h('option', { value: 'own', selected: own }, 'Choose my own')), h('input', { id: 'pdf-own', type: 'color', value: L.colour, 'aria-label': 'Your own heading colour', onchange: set(v => ({ colour: v })) })))),
    page, h('div.row.block', {}, pdfButton('Example worksheet', () => SAMPLE, 'Download an example'), act('Back to normal', 'Saving', () => api('pdf/style', { reset: true }))));
}
function findTime() {
  if (!S.timetable.length) return null;
  return h('div.card.block', {}, h('h3', {}, 'Find a time'), h('p.soft', {}, 'Suggests when you\u2019re free, going by your timetable and schedule.'), h('div.form', {}, field('fitwhat', 'What for?', { hint: 'Mark 11B essays' }), h('div', {}, h('label', { for: 'f-fitlong' }, 'How long?'), h('select', { id: 'f-fitlong', onchange: x => { findLength = Number(x.target.value); slots(); } }, [15, 30, 60].map(n => h('option', { value: n, selected: n === findLength }, `${n} minutes`))))), gaps);
}
const gaps = h('div.lines'), slots = () => gaps.replaceChildren(...(S.free[findLength].length ? S.free[findLength].map(s => h('div.row', {}, h('p.grow', {}, h('strong', {}, dayName(s.date)), `, ${hours(s)}`), act('Add', 'Adding', async () => { const r = await api('schedule/add', { title: val('fitwhat') || 'Kept free', ...s }); $('#f-fitwhat').value = ''; return r; }))) : [h('p.soft', {}, 'No gap that long in the next three weeks.')]));
const DAYS = [['Mon', 'Monday'], ['Tue', 'Tuesday'], ['Wed', 'Wednesday'], ['Thu', 'Thursday'], ['Fri', 'Friday'], ['Sat', 'Saturday'], ['Sun', 'Sunday']];
const EXAMPLE_WEEK = 'day,start,end,class,room,week\nMonday,08:30,09:25,12L,E4,A\nMonday,08:30,09:25,13L,E4,B\nTuesday,09:30,10:25,11A,E4,\nWednesday,10:50,11:45,9C,E2,\nThursday,13:15,14:10,8B,E1,\nFriday,09:30,10:25,11A,E4,';
let weekBusy = null;
/** The user's own timetable. What was read from a document is only saved after they've checked it. */
function myWeek() {
  const mine = S.timetable, R = S.repeats, two = again?.kind === 'two';
  const start = rows => { week = rows; again = rows.some(x => x.week) ? { kind: 'two', week: R.week } : { kind: R.kind === 'two' ? 'weekly' : R.kind, week: 'A', next: R.next }; };
  const choice = (label, value, options, set) => h('div', {}, h('label', { for: 'w-' + label.length }, label), h('select', { id: 'w-' + label.length, onchange: e => { set(e.target.value); e.target.blur(); render(); } }, options.map(([v, t]) => h('option', { value: v, selected: v === value }, t))));
  const how = () => h('div.form', {}, choice('Does it repeat?', again.kind, [['weekly', 'Same every week'], ['two', 'Two weeks, A and B'], ['once', 'No, I get a new one each week']], v => { again.kind = v; }),
    two && choice('Which week is it now?', again.week, [['A', 'Week A'], ['B', 'Week B']], v => { again.week = v; }), again.kind === 'once' && choice('Which week is this one for?', again.next ? 'next' : 'this', [['this', 'This week'], ['next', 'Next week']], v => { again.next = v === 'next'; }));
  const put = (x, k, type, label) => h('input', { type, value: x[k], 'aria-label': label, placeholder: type === 'text' ? label : null, maxlength: 80, oninput: e => { x[k] = e.target.value; } });
  const add = () => { week.push({ day: week.at(-1)?.day ?? 'Mon', start: week.at(-1)?.end ?? '', end: '', title: '', room: '', week: '' }); render(); };
  const editing = week && [h('p.soft', {}, week.some(x => x.check) ? 'Check every line against your timetable. The marked ones have a time or name that wasn\u2019t clear.' : 'Check every line, then save.'), how(), h('div.weekrows', {}, week.map((x, n) => h('div.weekrow' + (x.check ? '.check' : ''), {},
      h('select', { 'aria-label': 'Day', onchange: e => { x.day = e.target.value; } }, DAYS.map(([v, t]) => h('option', { value: v, selected: v === x.day }, t))), put(x, 'start', 'time', 'Starts'), put(x, 'end', 'time', 'Ends'), put(x, 'title', 'text', 'Class or activity'), put(x, 'room', 'text', 'Room'),
      two && h('select', { 'aria-label': 'Week', onchange: e => { x.week = e.target.value; } }, [['', 'Every week'], ['A', 'Week A'], ['B', 'Week B']].map(([v, t]) => h('option', { value: v, selected: v === x.week }, t))), h('button.plain', { type: 'button', onclick() { week.splice(n, 1); render(); } }, 'Remove')))),
    h('div.row.block', {}, h('button', { type: 'button', onclick: add }, 'Add a line'), act('Save timetable', 'Saving', async () => { const r = await api('timetable/save', { rows: week, repeat: again }); week = null; return r; }, 'main'), h('button', { type: 'button', onclick() { week = null; render(); } }, 'Cancel'))];
  const read = async text => { const r = await api('timetable/read', { text }); start(r.rows); return r; }, show = () => $('#timetable')?.scrollIntoView();
  return h('details.card.block', { id: 'timetable', open: weekOpen || !!week || !mine.length || R.ended, ontoggle: e => { weekOpen = e.target.open; } }, h('summary', {}, mine.length ? 'Your timetable' : 'Add your timetable'), editing || [
    R.ended && h('ul.warn', {}, h('li', {}, 'This timetable was for an earlier week. Add the new one so that the app knows when you\u2019re free.')),
    mine.length > 0 && h('div.row.block', {}, h('p.grow', {}, R.kind === 'two' ? `Two-week timetable. This is week ${R.week}.` : R.kind === 'once' ? `Only for the week of ${dates(R.from)}.` : 'Repeats every week.'), R.kind === 'two' && act(`No, it\u2019s week ${R.week === 'A' ? 'B' : 'A'}`, 'Saving', () => api('timetable/week', { week: R.week === 'A' ? 'B' : 'A' }))),
    h('h4', {}, mine.length ? 'Upload a new one' : 'Upload the one your school made'),
    weekBusy ? h('p', { role: 'status' }, `Reading ${weekBusy}. This can take a minute.`) : [h('ol.steps', {}, h('li', {}, 'Choose the PDF, Word or CSV file. It needs to show when each lesson starts and ends.'), h('li', {}, 'Check the lessons it finds.'), h('li', {}, 'Say if it repeats, then save.')),
      h('div.row.block', {}, choose('Upload a PDF or other file', { accept: DOCUMENTS, main: true, async use([f]) { if (!f) return; weekOpen = true; weekBusy = f.name; render(); try { toast((await read((await readDocument(f, { columns: true })).text)).message); } finally { weekBusy = null; render(); show(); } } }),
        S.mode === 'sample' && act('Try an example', 'Reading', () => read(EXAMPLE_WEEK))),
      S.mode === 'sample' && h('p.small.soft', {}, 'Reading a PDF uses ChatGPT, so it works once you\u2019ve signed in.')],
    h('h4', {}, mine.length ? 'Change it yourself' : 'Or add it yourself'), h('p.small.soft', {}, 'Type each lesson in. You can set it to repeat every week, or use weeks A and B.'),
    h('div.row', {}, h('button', { type: 'button', onclick() { start(mine.map(x => ({ ...x }))); if (!week.length) add(); else render(); } }, mine.length ? 'Edit lessons or repeats' : 'Type it in')),
    h('details.more', {}, h('summary', {}, 'Paste it instead'), h('div.form', {}, field('week', 'Your timetable', { area: true, wide: true, columns: true })), h('div.row', {}, act('Read my timetable', 'Reading', async () => { const r = await read(val('week')); $('#f-week').value = ''; return r; }, 'main'))),
    mine.length > 0 && h('details.more', {}, h('summary', {}, 'See your lessons'), h('div.lines', {}, DAYS.filter(([d]) => mine.some(x => x.day === d)).map(([d, t]) => h('div', {}, h('strong', {}, t), mine.filter(x => x.day === d).map(x => h('p.small', {}, `${hours(x)}: ${x.title}${x.room ? `, ${x.room}` : ''}${x.week ? ` (week ${x.week})` : ''}`))))))]);
}
/** What an email adds to the schedule and to the next department meeting. */
function fromEmail(i) {
  if (!isMail(i)) return null;
  const on = S.schedule.filter(e => e.item === i.id), there = S.agenda.some(a => a.item === i.id), e = edit(i.id);
  const box = h('input', { type: 'text', id: `a${i.id}`, value: e.raise ?? i.meta.raise ?? '', maxlength: 300, 'aria-label': 'What to discuss', placeholder: 'What to discuss', oninput: x => e.raise = x.target.value });
  const add = h('div.row.add', {}, h('div.grow', {}, box), act('Add to next meeting', 'Adding', async () => { const r = await api('agenda/add', { id: i.id, text: box.value }); delete e.raise; return r; }));
  return [meet(i), on.map(x => h('div.row.block', {}, h('p.grow', {}, 'On your ', h('a', { href: '#schedule' }, 'schedule'), `: ${x.title}. ${whenAt(x)}.`, x.clash && h('strong', {}, ` Same time as ${x.clash}.`)), act('Take off', 'Removing', () => api('schedule/remove', { key: x.key })))), S.asks.filter(a => a.id === i.id).map(a => askEvent(a)),
    there ? h('p.block', {}, 'This is on the list for your ', h('a', { href: '#department/briefing' }, 'next meeting'), '.') : kindOf(i) === 'staff' && i.action === 'send_email' && (i.meta.raise ? h('div.todos', {}, h('h4', {}, 'For your next Heads of Department meeting?'), add) : h('details', { open: e.raise != null }, h('summary', {}, 'Raise something from this at your next meeting'), add))];
}
/** What will be on the next agenda. Shown above the meeting drafts. */
function nextMeeting() {
  const box = h('input', { id: 'new-agenda', type: 'text', maxlength: 300, placeholder: 'Add something to discuss', 'aria-label': 'Add something to discuss' });
  return h('div.card.block', {}, h('h3', {}, 'For the next meeting'), S.agenda.length ? h('div.lines', {}, S.agenda.map(a => h('div.row', {}, h('div.grow', {}, a.text, a.by && h('p.small.soft', {}, `Raised by ${a.by}`)), act('Remove', 'Removing', () => api('agenda/remove', { id: a.id }))))) : h('p.soft', {}, 'Nothing yet. You can add things from staff emails, or type them here.'),
    h('div.row.add', {}, h('div.grow', {}, box), act('Add', 'Adding', () => api('agenda/add', { text: box.value }))));
}
/** Something already approved. It can be read and filed, but not changed. */
function finished(i) {
  const m = i.meta, email = i.action === 'send_email' || i.action === 'acknowledge';
  return h('article.item', {},
    h('div.row.tags', {}, h('span.tag', {}, 'Approved'), h('span.tag', {}, folder(i))), h('h2', {}, i.title), h('p.soft', {}, `${when(i.decided)}. ${i.result}`),
    todosFor(i).length > 0 && h('div.todos', {}, h('h4', {}, 'Still to do'), todosFor(i).map(t => todo(t))), fromEmail(i),
    i.draft && h('div.block', {}, h('h4', {}, email ? 'Your reply' : i.action === 'record_mark' ? 'Feedback to the student' : 'What you approved'), h('div.text.whole', {}, i.draft)),
    papers(i), h('details', {}, h('summary', {}, email ? 'Their message' : 'What this was based on'), h('div.text', { tabindex: 0 }, i.source)),
    h('div.end'), h('div.actions', {}, i.action === 'record_mark' && /^Criteria for /.test(m.criteria ?? '') && !S.marker.examples.some(x => x.from === i.id) && act('Use as an example', 'Adding', () => api('example/use', { id: i.id })), act('Move to History', 'Moving', async () => { const r = await api('file', { ids: [i.id] }); location.hash = '#' + homeOf(i) + '/approved'; return r; }, 'main')));
}
/** What each kind of draft is called on Home, and the button that opens it. */
const JOB = {
  'inbox/parent': ['reply to a parent', 'replies to parents', 'Check replies'], 'inbox/student': ['reply to a student', 'replies to students', 'Check replies'], 'inbox/staff': ['reply to a colleague', 'replies to colleagues', 'Check replies'], 'inbox/other': ['reply to someone else', 'replies to other people', 'Check replies'],
  inbox: ['reply', 'replies', 'Check reply'], cover: ['cover lesson', 'cover lessons', 'Check lesson'], marking: ['piece of marking', 'pieces of marking', 'Check marks'], reteach: ['class feedback page', 'class feedback pages', 'Check it'], resources: ['piece of new work', 'pieces of new work', 'Check work'],
  exams: ['exam briefing', 'exam briefings', 'Check it'], progress: ['student support plan', 'student support plans', 'Check plan'], reports: ['set of reports', 'sets of reports', 'Check reports'], moderation: ['set of moderation notes', 'sets of moderation notes', 'Check notes'], curriculum: ['unit plan', 'unit plans', 'Check plan'],
  support: ['support plan', 'support plans', 'Check plan'], homework: ['homework timetable', 'homework timetables', 'Check it'], options: ['option choices summary', 'option choices summaries', 'Check it'], results: ['results review', 'results reviews', 'Check review'], briefing: ['meeting agenda', 'meeting agendas', 'Check agenda'], quality: ['training plan', 'training plans', 'Check plan'], budget: ['budget check', 'budget checks', 'Check budget'], clubs: ['clubs notice', 'clubs notices', 'Check notice'], enrichment: ['event plan', 'event plans', 'Check plan'],
}, ORDERED = Object.keys(JOB);
let week = null, again = null, weekOpen = false, findLength = 30, addOpen = false, exOpen = false, find = '', peopleOpen = true, moreOpen = false, todosOpen = false;
/** Lower comes first: someone who may be at risk, then a class without a teacher, then people waiting for an answer, then the rest. */
const rank = i => i.meta.welfare || i.meta.warnings?.some(w => w.startsWith('Possible welfare concern')) ? 0 : i.agent === 'cover' ? 1 : isMail(i) ? 2 : 3;
/** What matches the search on the History page, wherever it is kept. */
function found() {
  const words = find.toLowerCase().split(/\s+/).filter(Boolean); if (!words.length) return [];
  const hits = [...S.pending, ...S.done, ...H.items].filter(i => { const t = [i.title, i.summary, i.draft, i.source, i.meta.from_name, i.meta.to].join(' ').toLowerCase(); return words.every(w => t.includes(w)); });
  return [h('p.soft.block', { role: 'status' }, hits.length ? plural(hits.length, 'match', 'matches') : 'Nothing found.'), h('div.card.lines', {}, hits.slice(0, 50).map(i => { const open = S.pending.includes(i) || S.done.includes(i);
    return h('div', {}, h('div.row', {}, h('strong.grow', {}, i.title), h('span.tag', {}, S.pending.includes(i) ? 'To approve' : i.status === 'rejected' ? 'Rejected' : 'Approved')), h('p.small.soft', {}, dates(i.summary)), open ? h('a', { href: `#${areaOf(i)}/${i.id}` }, 'Open it') : h('details', {}, h('summary', {}, 'Read it'), i.draft && h('div.text', {}, i.draft), i.source && h('div.text', {}, i.source))); }))].slice(0, hits.length ? 2 : 1);
}
const homeOf = i => `${areaOf(i)}/${isMail(i) ? kindOf(i) : i.agent}`;
const fileName = t => t.replace(/[\\/:*?"<>|\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100) || 'Document';
const pdfButton = (name, doc, label = 'Download PDF') => h('button', { type: 'button', 'aria-label': `${label}: ${name}`, onclick() { try { download(`${fileName(name)}.pdf`, makePdf(doc(), S.pdf), 'application/pdf'); } catch (e) { console.error(e); toast('The PDF could not be made. Download the text instead.'); } } }, label);
/** Approved work, ready to download. The student version, teacher notes and rubric are separate files. */
const papers = i => i.status === 'done' && (i.meta.docs?.length > 0 || i.action === 'record_mark') && [sheets(i), h('p.small', {}, h('a', { href: '#settings/pdf' }, 'Change how PDFs look'))];
const sheets = i => i.status === 'done' && (i.meta.docs?.length > 0 ? h('div.lines.papers', {}, i.meta.docs.map(d => h('div.row', {}, h('p.grow', {}, d.title), pdfButton(d.title, () => ({ title: d.title, parts: [{ text: d.text }] })), d.link ? link(d.link, 'Google Doc') : h('button.plain', { type: 'button', onclick: () => download(`${fileName(d.title)}.txt`, d.text) }, 'Text only'))))
  : i.action === 'record_mark' && i.meta.marks && h('div.row.papers', {}, h('p.grow', {}, 'Marks and feedback'), pdfButton(`${i.meta.student ?? ''} ${i.meta.piece ?? i.title}`, () => markSheet(i, new Date(i.decided).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: S.tz })))));
/** The rubric for everything approved so far, by year group. They stay here when the work moves to History. */
function rubricList() {
  const all = S.rubrics.map(r => ({ ...r, year: r.year ?? yearIn(`${r.course} ${r.title}`) })), years = [...new Set(all.map(r => r.year))].sort((a, b) => (a ?? 99) - (b ?? 99));
  const wait = queue(i => i.meta.rubric?.length > 0);
  return [!all.length && !wait.length && h('div.card.block', {}, 'No rubrics yet. When you approve a piece of work, its rubric appears here.'),
    wait.length > 0 && h('div.card.block', {}, h('h3', {}, 'Waiting for you'), h('p.small.soft', {}, 'Approve the work to download its rubric.'), h('div.lines', {}, wait.map(i => h('div.row', {}, h('p.grow', {}, i.title), h('a', { href: `#${areaOf(i)}/${i.id}` }, 'Check it'))))),
    ...years.map(y => h('div.card', {}, h('h3', {}, y ? `Year ${y}` : 'Other'), h('div.lines.papers', {}, all.filter(r => r.year === y).reverse().map(r => h('div.row', {}, h('div.grow', {}, h('strong', {}, r.title), h('p.small.soft', {}, `${r.criteria.reduce((a, c) => a + c.max, 0)} marks: ${r.criteria.map(c => c.name).join(', ')}`)), pdfButton(`${r.title} (rubric)`, () => ({ title: `Marking rubric: ${r.title}`, parts: [{ text: rubricText(r) }] })))))))];
}
/** Lets the user put work in a different folder from the one it was sorted into. */
const whoPicker = (id, email, kind, extra = []) => h('select', { id, 'aria-label': `Who ${email} is`, async onchange(e) { try { toast((await api('person', { email, kind: e.target.value === 'auto' ? null : e.target.value })).message); } catch (x) { toast(x.message); } e.target.blur(); await refresh(true); } }, [['parent', 'Parent'], ['student', 'Student'], ['staff', 'Teacher or staff'], ['other', 'Someone else'], ...extra].map(([v, t]) => h('option', { value: v, selected: v === kind }, t)));
/** Notes about a person that only the user sees. Saving doesn't redraw the page, so a click on Send straight after typing still counts. */
const pastLines = list => list.length ? list.map(x => h('div.past', {}, h('p.small.soft', {}, `${new Date(x.date + 'T12:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}. ${x.subject || '(no subject)'}`), h('p', {}, h('strong', {}, 'They wrote: '), x.they_wrote || x.starts || '(no text)'), x.your_reply && h('p', {}, h('strong', {}, 'You replied: '), x.your_reply))) : [h('p.small.soft', {}, 'No earlier emails with this person yet.')];
/** What the AI was told about earlier emails with someone when it wrote this draft. */
const pastBox = used => used && h('details.note-box', {}, h('summary', {}, `Earlier emails the AI used (${used.length})`), h('p.small.soft', {}, 'The start of up to six emails with this person, on the same topic where possible. Nobody else\u2019s are used.'), h('div.pasts', {}, pastLines(used)));
const personHref = email => '#person/' + encodeURIComponent(email.toLowerCase()), personLink = (email, text = 'See all their emails') => h('p', {}, h('a', { href: personHref(email) }, text));
/** One person: everything the app has from them, and what the AI has read. */
function personPage() {
  const { email, name, kind, messages } = Q, type = { parent: 'Parent', student: 'Student', staff: 'Staff' }[kind] ?? 'Other';
  const state = x => x.reply ? 'You replied' : x.status === 'pending' ? 'Reply to check' : x.status === 'rejected' ? 'No reply sent' : x.status === 'done' ? 'Dealt with' : '';
  return [h('h1', {}, name || email), h('p.soft', {}, [name && email, type].filter(Boolean).join('. ')), h('div.card.block', {}, noteBox('person-note', email)),
    h('h2', {}, plural(messages.length, 'email')), h('p.soft', {}, 'When they write again, the AI reads up to six of these to understand what they mean. It picks the ones on the same topic first, then the latest.'),
    h('div.card.lines.block', { id: 'person' }, messages.length ? messages.map(x => h('details', { async ontoggle(e) { const box = e.target.querySelector('.text'); if (!x.older || !e.target.open || box.dataset.got) return; box.dataset.got = '1'; try { box.textContent = (await api('older/read', { key: x.key })).text; } catch { delete box.dataset.got; } } },
      h('summary', {}, h('span.grow', {}, h('strong', {}, x.subject || '(no subject)'), h('span.small.soft', {}, [new Date(x.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: S.tz }), state(x)].filter(Boolean).join('. '))), x.worry ? h('span.tag.red', {}, 'Not given to the AI') : x.used && h('span.tag', {}, 'Used by the AI')),
      x.worry && h('p.small', {}, 'This may be about someone\u2019s safety, so the AI is not given it as background.'), h('p', {}, h('strong', {}, 'They wrote')), h('div.text', {}, x.text || '(no text)'), x.reply && [h('p', {}, h('strong', {}, 'You replied')), h('div.text', {}, x.reply)], x.status === 'pending' && h('p', {}, h('a.btn', { href: '#emails/' + x.item }, 'Open this email')))) : 'No emails from them yet.'),
    !S.older && S.mode === 'real' && h('p.small.soft', {}, 'Only emails since you connected are here. ', h('a', { href: '#emails/older' }, 'Sort older emails'), ' to add the rest.'), h('p.small.soft', {}, 'Replies you sent straight from Outlook or Gmail are not shown.')];
}
const noteBox = (id, email) => h('details.note-box', { open: !!S.notes[email] }, h('summary', {}, S.notes[email] ? 'Your private note' : 'Add a private note'), h('textarea', { id, rows: 3, maxlength: 4000, 'aria-label': `Private note about ${email}`, async onchange(e) { const text = e.target.value; try { toast((await api('note', { email, text })).message); S.notes[email] = text.trim(); } catch (x) { toast(x.message); } } }, S.notes[email] ?? ''),
  h('p.small.soft', {}, 'Only you see this. It\u2019s never put in a reply or sent to ChatGPT. It saves when you click away.'));
/** A box for someone's job, with this school's departments to choose from. */
const roleBox = (id, email, role) => [h('input', { id, list: id + 'l', value: role ?? '', placeholder: 'Role, such as Head of Maths', maxlength: 80, 'aria-label': `Role of ${email}`, autocomplete: 'off', async onchange(e) { try { toast((await api('role', { email, role: e.target.value })).message); } catch (x) { toast(x.message); } e.target.blur(); await refresh(true); } }),
  h('datalist', { id: id + 'l' }, S.departments.flatMap(d => /^Clubs|^Programmes/.test(d) ? [] : [`Head of ${d}`, `Teacher of ${d}`]).map(value => h('option', { value })))];
const mover = i => isMail(i) ? i.meta.to?.includes('@') && h('div.row.mover', {}, h('label', { for: 'who' + i.id }, 'From a'), whoPicker('who' + i.id, i.meta.to.toLowerCase(), kindOf(i)), kindOf(i) === 'staff' && [h('label', { for: 'role' + i.id }, 'Role'), roleBox('role' + i.id, i.meta.to.toLowerCase(), S.roles[i.meta.to.toLowerCase()])], i.dept && [h('label', { for: 'dept' + i.id }, 'Subject'), h('select', { id: 'dept' + i.id, async onchange(e) { try { toast((await api('dept', { id: i.id, dept: e.target.value })).message); } catch (x) { toast(x.message); } e.target.blur(); await refresh(true); } }, [...S.departments, 'Whole school'].map(d => h('option', { value: d, selected: d === i.dept }, d)))]) : h('div.row.mover', {}, h('label', { for: 'move' + i.id }, 'Folder'), h('select', { id: 'move' + i.id, async onchange(e) { try { toast((await api('folder', { id: i.id, folder: e.target.value })).message); } catch (x) { toast(x.message); } e.target.blur(); await refresh(true); } }, FOLDERS.map(f => h('option', { value: f, selected: f === folder(i) }, f))));
/** A list beside the open item, sorted into folders. On a phone it is one or the other. `mine` says what belongs on this page. */
function inbox(mine, id, sub, { title, intro, empty, button, tabs, back, extra, newest }) {
  const todoList = S.pending.filter(mine), doneList = S.done.filter(mine), was = doneList.some(i => i.id === Number(id)), done = was || sub === 'approved', all = newest ? [...done ? doneList : todoList].sort((a, b) => arrived(b) - arrived(a)) : done ? doneList : todoList.map((i, n) => [i.priority === 'urgent' ? rank(i) : 9, n, i]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(x => x[2]);
  const names = newest ? [] : foldersIn(all), q = newest ? all : names.flatMap(f => all.filter(i => folder(i) === f)), open = q.find(i => i.id === Number(id)), shown = open ?? (phone.matches ? null : q[0]), here = back + (done ? '/approved' : '');
  const pick = (t, on, href, n) => h('a' + (on ? '.on' : ''), { href, 'aria-current': on && 'true' }, t, n > 0 && h('b', {}, String(n)));
  return [h('div.listhead', {}, h('div.row', {}, h('h1.grow', {}, title), button), h('p.soft', {}, intro), tabs, extra,
    h('div.row.switch', {}, h('div.seg', { role: 'group', 'aria-label': 'Approved or not' }, pick('To approve', !done, back, todoList.length), pick('Approved', done, back + '/approved', doneList.length)),
      done && doneList.length > 1 && act('Move all to History', 'Moving', () => api('file', { ids: doneList.map(i => i.id) })))),
    q.length ? [open && h('a.back', { href: here }, icon('back'), title), h('div.split' + (open ? '.open' : ''), {},
      h('div.list', {}, newest ? all.map(i => mailItem(i, i === shown)) : names.map(f => [names.length > 1 && h('h3.folder', {}, f), all.filter(i => folder(i) === f).map(i => listItem(i, i === shown))])), shown && (done ? finished(shown) : detail(shown)))]
      : h('div.card.block', {}, done ? 'Nothing here. Work you approve waits here until you move it to History.' : empty)];
}
const field = (id, label, o = {}) => h('div' + (o.wide ? '.wide-field' : ''), {}, h('label', { for: 'f-' + id }, label),
  o.options ? h('select', { id: 'f-' + id }, o.options.map(x => h('option', { value: x.value ?? x, selected: !!o.value && (x.value ?? x) === o.value }, x.label ?? x))) : o.area ? dropBox(id, o) : h('input', { id: 'f-' + id, type: o.type ?? 'text', placeholder: o.hint, value: o.value ?? '', maxlength: o.max, autocomplete: 'off' }));
const val = id => $('#f-' + id)?.value ?? '';
const FORMS = {
  email: () => ({ title: 'Paste an email', button: 'Draft a reply', fields: [field('from', 'Who is it from?', { options: [{ value: 'parent', label: 'A parent' }, { value: 'student', label: 'A student' }, { value: 'staff', label: 'A colleague' }, { value: 'other', label: 'Someone else' }] }), field('from_name', 'Their name'), field('from_email', 'Their email address', { type: 'email' }), field('subject', 'Subject', { wide: true }), field('text', 'Email', { area: true, wide: true })], data: () => ({ from: val('from'), from_name: val('from_name'), from_email: val('from_email'), subject: val('subject'), text: val('text') }) }),
  work: () => ({ title: 'Paste a piece of work', button: 'Mark this', fields: [field('student', 'Student'), field('class', 'Class'), field('course', 'Mark against', { options: courses }), field('piece', 'Task or question', { wide: true, hint: 'Leave empty if the work has its own rubric' }), field('text', 'Student\u2019s work', { area: true, wide: true }), h('label.check.wide-field', {}, h('input', { type: 'checkbox', id: 'f-coursework' }), 'This is coursework that counts towards the final grade'), h('label.check.wide-field', {}, h('input', { type: 'checkbox', id: 'f-formal' }), 'This is an end of term test or an exam')], data: () => ({ student: val('student'), class: val('class'), course: val('course'), rubric: /^r\d+$/.test(val('course')) ? Number(val('course').slice(1)) : undefined, piece: val('piece'), text: val('text'), coursework: $('#f-coursework').checked, formal: $('#f-formal').checked }) }),
  request: () => ({ title: 'What do you need?', button: 'Write it', fields: [maker(), field('type', 'Type', { value: prefill?.type, options: ['Worksheet', 'Homework', 'Essay questions', 'Reading task', 'Quiz', 'Practice paper', 'Revision guide', 'Programme lesson', 'Club session'] }), field('topic', 'Topic or text', { wide: true, hint: 'Power and conflict in Macbeth', value: prefill?.topic }), h('label.check.wide-field', {}, h('input', { type: 'checkbox', id: 'f-support' }), 'Adapt it for learning support'), h('details.more.wide-field', { open: !!prefill?.notes }, h('summary', {}, 'More options'), h('div.form', {}, field('course', 'Course (optional)', { hint: 'GCSE English Literature' }), field('curriculum', 'Extra curriculum for this piece only (optional)', { area: true, wide: true, hint: 'Paste the part of the syllabus this should cover, or add the document' }), field('notes', 'Anything else (optional)', { area: true, wide: true, hint: 'Length, ability range, skills to practise, or an example to follow', value: prefill?.notes })))], data: () => { if (!val('year')) throw new Error('Choose the year group.'); if (!val('maker')) throw new Error('Choose the subject.'); return { type: val('type'), expert: val('maker') === 'none' ? '' : val('maker'), year: val('year'), subject: val('maker') === 'none' ? chosen.subject : '', support: $('#f-support').checked, course: val('course'), topic: val('topic'), curriculum: val('curriculum'), notes: val('notes') }; } }),
};
let chosen = {}; // kept when the page redraws
/** Every expert: the user's own, then a ready-made one for each course and year they haven't changed. */
const experts = () => [...S.experts, ...S.ready.map(x => ({ ...x, name: autoName(x.id), notes: craftFor(x.course), docs: [] }))];
const forYear = y => experts().filter(x => x.years.includes(y)).sort((a, b) => subjectOf(a).localeCompare(subjectOf(b)));
const subjectOf = x => (x.course ?? x.name).replace(/^(I?GCSE|A[- ]level)\s+/i, '');
/** The year, then the subject. Together they decide which expert makes the work. */
function maker() {
  if (prefill) { const x = experts().find(x => String(x.id) === prefill.expert); chosen = { who: prefill.expert, why: prefill.why, subject: x ? subjectOf(x) : prefill.subject, year: prefill.year ?? yearIn(`${prefill.topic ?? ''} ${prefill.notes ?? ''}`) ?? (x?.years.length === 1 ? x.years[0] : null) }; }
  const note = h('p.small.soft', { role: 'status' }), who = h('select', { id: 'f-maker', onchange: () => { const x = experts().find(x => String(x.id) === who.value); chosen = { ...chosen, who: who.value, subject: x ? subjectOf(x) : '' }; tell(); } });
  const year = h('select', { id: 'f-year', onchange: () => { chosen = { ...chosen, year: Number(year.value) || null }; fit(); } }, h('option', { value: '' }, 'Choose a year'), YEARS.map(y => h('option', { value: y, selected: y === chosen.year }, `Year ${y}`)));
  const tell = () => {
    const x = experts().find(x => String(x.id) === who.value), want = !x && experts().find(x => String(x.id) === chosen.who);
    note.replaceChildren(...(x ? [h('strong', {}, `${x.name} expert. `), chosen.why && prefer === who.value && `Recommended because ${chosen.why}. `, x.docs.length ? `It reads ${plural(x.docs.length, 'document')} before it writes.` : [h('a', { href: '#create/experts/' + encodeURIComponent(x.id) }, 'Give it your curriculum'), ' so that its work follows what you teach.']].flat().filter(Boolean)
      : want && !chosen.year ? [`${want.name} covers Year ${want.years.join(' and ')}. Choose which one.`] : chosen.subject && !chosen.year ? [h('strong', {}, `For ${chosen.subject}. `), 'Choose the year, and the right expert is picked for you.'] : who.value === 'none' ? ['Say the subject in the topic. This doesn\u2019t read any curriculum documents.'] : ['The expert for that year and subject will make it.']));
  };
  const prefer = prefill?.expert ?? chosen.prefer; chosen.prefer = prefer;
  const fit = () => {
    const all = chosen.year ? forYear(chosen.year) : [], on = all.find(x => String(x.id) === chosen.who) ?? all.find(x => chosen.subject && subjectOf(x).toLowerCase() === chosen.subject.toLowerCase());
    who.replaceChildren(h('option', { value: '' }, chosen.year ? 'Choose a subject' : 'Choose the year first'), ...all.map(x => h('option', { value: x.id, selected: x === on }, subjectOf(x))), ...(chosen.year ? [h('option', { value: 'none', selected: chosen.who === 'none' }, 'Something else')] : [])); who.disabled = !chosen.year; if (on) chosen.who = String(on.id); tell();
  };
  fit(); return h('div.maker.wide-field', {}, h('div', {}, h('label', { for: 'f-year' }, 'Year group'), year), h('div', {}, h('label', { for: 'f-maker' }, 'Subject'), who), note);
}
let expYear = 7; // the year open on the Experts page
/** The page for adding experts and giving them documents to read. */
function workAgents(arg) {
  const x = experts().find(e => String(e.id) === decodeURIComponent(arg ?? '')), fresh = arg === 'new', base = '#create/experts', made = x && isAuto(x.id), list = forYear(expYear), ready = experts().filter(e => e.docs.length).length;
  if (!x && !fresh) return [h('p.soft.block', {}, 'There\u2019s an expert for every course in every year. Choose a year, open a subject, and give it the PDFs that class works from. It reads them before it makes anything.'),
    h('div.row.block', {}, h('div.grow', {}, h('label', { for: 'exp-year' }, 'Year group'), h('select', { id: 'exp-year', onchange: e => { expYear = Number(e.target.value); render(); $('#exp-year')?.focus(); } }, YEARS.map(y => h('option', { value: y, selected: y === expYear }, `Year ${y}`)))), h('a.btn.foot', { href: base + '/new' }, 'Add your own')),
    h('p.small.soft', {}, `${plural(ready, 'expert has', 'experts have')} documents so far. The rest can still make work, but it won\u2019t follow your curriculum until you add it.`),
    h('div.agents', {}, list.map(e => h('a.agent', { href: `${base}/${encodeURIComponent(e.id)}` }, h('div.row', {}, h('h3.grow', {}, subjectOf(e)), e.docs.length ? h('span.tag', {}, plural(e.docs.length, 'document')) : h('span.tag.gold', {}, 'Add curriculum')), h('p', {}, `${e.name}${e.years.length > 1 ? `, Year ${e.years.join(' and ')}` : ''}`)))),
    h('details.card.block', { ontoggle: e => { rulesOpen = e.target.open; if (rulesOpen && ins.id !== 'resources') loadIns('resources').then(render); }, open: rulesOpen }, h('summary', {}, 'Instructions every expert follows'), h('p.soft', {}, 'These apply to all of them. The documents and notes you add are used as background for each piece of work.'), editor('resources'))];
  const boxes = YEARS.map(y => h('label.check', {}, h('input', { type: 'checkbox', value: y, checked: !!x?.years.includes(y) }), `Year ${y}`));
  const save = act(x ? 'Save' : 'Add expert', 'Saving', async () => { const r = await api('expert/save', { id: x?.id, name: val('exname'), years: made ? x.years : boxes.map(b => b.querySelector('input')).filter(b => b.checked).map(b => Number(b.value)), notes: val('exnotes'), course: x?.course }); if (!x) swap(`create/experts/${r.id}`); return r; }, x ? '' : 'main');
  const read = async (fs, old) => { if (!fs.length) return; const files = [], bad = []; docBusy = fs.length === 1 ? fs[0].name : plural(fs.length, 'document'); render(); try { for (const f of fs) try { files.push({ name: f.name, ...await readDocument(f, { max: MAX_TEXT }) }); } catch (e) { bad.push(e.message); } const r = files.length ? await api('expert/docs', { id: x.id, files, old }) : null; toast([r?.message, ...bad].filter(Boolean).join(' ')); } finally { docBusy = null; render(); } };
  return [h('p.block', {}, h('a', { href: base }, 'All experts')), h('h2', {}, x?.name ?? 'New expert'),
    x && h('div.card.block.drop', { ondragover: e => { if ([...e.dataTransfer.types].includes('Files')) e.preventDefault(); }, ondrop: async e => { if (!e.dataTransfer.files.length) return; e.preventDefault(); await read([...e.dataTransfer.files]); refresh(true); } }, h('h3', {}, 'What it reads'), h('p.soft', {}, 'Add the curriculum, schemes of work, book lists and good examples for this year. PDF, Word, PowerPoint and text files all work.'),
      x.docs.length > 0 && h('div.lines', {}, x.docs.map(d => h('div.row', {}, h('div.grow', {}, h('strong', {}, d.name), h('p.small.soft', {}, d.cut ? 'Very long, so only the first part was kept. Split it into smaller files to keep it all.' : `About ${plural(Math.max(1, Math.round(d.size / 2500)), 'page')} of text. Added ${when(d.added)}.`)), choose('Replace', { accept: DOCUMENTS, use: fs => read(fs, d.id) }), act('Remove', 'Removing', () => api('expert/undoc', { id: x.id, doc: d.id }))))),
      docBusy ? h('p', { role: 'status' }, `Reading ${docBusy}...`) : h('div.row.block', {}, choose('Add PDFs or other files', { accept: DOCUMENTS, multiple: true, main: !x.docs.length, use: read }), x.docs.length > 0 && h('a.btn.main', { href: '#create', onclick: () => prefill = { expert: String(x.id) } }, 'Make work with it'))),
    x?.docs.length > 0 && h('div.card.block', {}, h('h3', {}, 'When the curriculum changes'), h('p.soft', {}, 'Choose Replace next to a document to swap in the new one. The old one is forgotten straight away. For a whole new curriculum, start again and add the new files. Work you\u2019ve already approved isn\u2019t changed.'), act('Forget everything and start again', 'Forgetting', async () => confirm(`Remove everything ${x.name} has read, and what it learned from your changes?`) ? api('expert/fresh', { id: x.id }) : null)),
    h('div.card.block', {}, h('h3', {}, x ? 'About this expert' : 'Who is it for?'), made && h('p.soft', {}, `Makes work for Year ${x.years.join(' and ')} only.`), !made && h('fieldset.years', {}, h('legend', {}, 'Year groups'), boxes.slice(6)), !made && h('details.more', { open: !!x?.years.some(y => y < 7) }, h('summary', {}, 'Primary years (1 to 6)'), h('fieldset.years', { 'aria-label': 'Primary years' }, boxes.slice(0, 6))), h('div.form', {}, !made && field('exname', 'Name (optional)', { value: x?.name, max: 60, hint: 'Year 7 English', wide: true }), field('exnotes', made ? 'What it always does' : 'Anything it should always do (optional)', { area: true, wide: true, value: x?.notes, hint: 'Mixed ability. Always include a word bank and one stretch question.' })), save),
    x && (!made || S.experts.includes(x)) && h('p.block', {}, act(made ? 'Undo my changes' : 'Delete this expert', 'Deleting', async () => { if (!confirm(made ? `Remove the documents and notes you gave ${x.name}?` : `Delete ${x.name} and its documents from the app?`)) return null; swap('create/experts'); return api('expert/remove', { id: x.id }); }, 'plain'))];
}
let docBusy = null, rulesOpen = false;
const MAIN = ['students', 'staff', 'timetable'];
/** Leaves the made-up school and opens the part of Settings that was asked for. */
const mine = (part, label) => act(label, 'Opening', () => { history.replaceState(history.state, '', '#settings/' + part); return api('school', { mode: 'real' }); }, 'main');
/** `as` says which list a file is, whatever it's called. */
async function addFiles(fs, as) {
  const said = [];
  for (const f of fs) try { const doc = /\.(docx|pdf|pptx)$/i.test(f.name); if (as && !/\.csv$/i.test(f.name)) throw new Error(`${f.name}: save it as CSV first. In Excel, choose File, Save As, then CSV.`); said.push(...(await api('files/add', { files: [{ name: as ? as + '.csv' : doc ? f.name.replace(/\.\w+$/, '.txt') : f.name, text: doc ? (await readDocument(f)).text : decode(await f.arrayBuffer()) }] })).map(x => x.text)); } catch (e) { said.push(e.message); }
  toast(said.join(' '));
}
const sheet = f => h('div', {}, h('strong', {}, f.name.replace(/^./, x => x.toUpperCase())), f.rows != null && h('span.tag', {}, plural(f.rows, 'row')), h('p.small.soft', {}, f.about),
  h('div.row.links', {}, choose(f.rows != null ? 'Replace list' : 'Add list', { accept: '.csv', main: f.name === 'students' && f.rows == null, use: fs => addFiles(fs, f.name) }), get(f.name, 'blank', 'Get the blank list'), get(f.name, 'example', 'See an example'), f.rows != null && get(f.name, 'mine', 'Download yours')));
/** Who is away, and a way to add a lesson by hand. Shown above the cover lessons. */
function whosAway() {
  const day = d => new Date(d).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }), f = (n, t, o) => field(n, t, o);
  return [S.away.length > 0 && h('div.card.block', {}, h('h3', {}, 'Teachers away'), h('div.lines', {}, S.away.map(a => h('div.row', {}, h('div.grow', {}, h('strong', {}, a.teacher), h('p.small.soft', {}, `${day(a.from)}${a.to === a.from ? '' : ` to ${day(a.to)}`}. ${a.lessons ? `${plural(a.lessons, 'lesson')} to cover.` : 'Which lessons will they miss? Add them below.'}`), a.free.filter(l => l.who).map(l => h('p.small', {}, `${day(l.date)}, period ${l.period}, ${l.class}: `, l.who.length ? `${l.who.join(', ')} ${l.who.length === 1 ? 'has' : 'have'} no lesson then.` : 'everyone in your timetable is teaching.'))), act('Not away', 'Removing', async () => confirm(`Is ${a.teacher} no longer away? This removes their cover lessons that are waiting for approval.`) ? api('away/remove', { id: a.id }) : null))))),
    S.teachers.length > 0 && h('details.card.block', {}, h('summary', {}, 'Mark a teacher as away'), h('div.form', {}, f('awayname', 'Teacher', { options: S.teachers, wide: true }), f('awayfrom', 'First day', { type: 'date' }), f('awayto', 'Last day (if more than one)', { type: 'date' })),
      act('Mark as away', 'Saving', async () => { const r = await api('away/new', { teacher: val('awayname'), from: val('awayfrom'), to: val('awayto') }); for (const x of ['from', 'to']) $('#f-away' + x).value = ''; return r; }, 'main')),
    h('details.card.block', { open: S.away.some(a => !a.lessons) }, h('summary', {}, 'Add a lesson to cover'), h('div.form', {}, f('date', 'Date', { type: 'date' }), f('period', 'Period'), f('class', 'Class'), f('text', 'Book or text'), f('topic', 'Topic', { wide: true })),
      act('Write the lesson', 'Writing', async () => { const r = await api('add', { kind: 'lesson', ...Object.fromEntries(['date', 'period', 'class', 'text', 'topic'].map(x => [x, val(x)])) }); for (const x of document.querySelectorAll('.form input')) x.value = ''; return r; }, 'main'))];
}
/** How close the suggested marks have been, and the essays that show the marker the school's standard. */
function marker() {
  const M = S.marker, c = M.close;
  const boxes = h('div.row.marksfor.wide-field'), pick = () => { const r = M.criteria.find(x => x.name === val('excriteria')) ?? M.criteria[0]; boxes.replaceChildren(...(r?.criteria ?? []).map(x => h('div', {}, h('label', { for: 'exm-' + x.code }, `${x.code} (out of ${x.max})`), h('input', { id: 'exm-' + x.code, type: 'number', inputmode: 'numeric', min: 0, max: x.max, 'data-code': x.code, title: x.name })))); };
  const course = field('excriteria', 'Marked with', { options: M.criteria.map(x => ({ value: x.name, label: x.course })), wide: true }); course.querySelector('select').addEventListener('change', pick);
  const card = h('details.card.block', { open: exOpen, ontoggle: e => { exOpen = e.target.open; } }, h('summary', {}, `Show it how you mark${M.examples.length ? ` (${plural(M.examples.length, 'example')})` : ''}`),
    c && h('p', {}, c.changed ? `You changed ${c.changed} of the last ${plural(c.pieces, 'piece', 'pieces')} it marked. ${c.average ? `On average you gave ${Math.abs(c.average)} ${c.average < 0 ? 'less' : 'more'} than it suggested.` : 'On average your totals matched.'}` : `You agreed with every mark on the last ${plural(c.pieces, 'piece', 'pieces')}.`),
    h('p.soft', {}, 'Add essays your teachers have already marked. A low, a middle and a high one for each course works best. You can also open approved marking and choose Use as an example.'),
    M.examples.length > 0 && h('div.lines', {}, M.examples.map(x => h('div.row', {}, h('div.grow', {}, h('strong', {}, x.task), h('p.small.soft', {}, `${x.criteria.replace('Criteria for ', '')}. ${x.mark} out of ${x.max}.`)), act('Remove', 'Removing', () => api('example/remove', { id: x.id }))))),
    M.criteria.length ? [h('div.form', {}, course, field('extask', 'Task or question', { wide: true }), boxes, field('exstudent', 'Student\u2019s name (so it can be hidden)'), field('excomment', 'Teacher\u2019s comment (optional)'), field('extext', 'The student\u2019s work', { area: true, wide: true })),
      act('Add example', 'Adding', async () => { const marks = Object.fromEntries([...boxes.querySelectorAll('input')].map(x => [x.dataset.code, num(x)])); const r = await api('example/add', { criteria: val('excriteria'), task: val('extask'), student: val('exstudent'), comment: val('excomment'), text: val('extext'), marks }); for (const x of card.querySelectorAll('.form input, .form textarea')) x.value = ''; return r; }, 'main')] : h('p', {}, 'Add your marking criteria under Settings first.'),
    h('label.check', {}, h('input', { type: 'checkbox', checked: M.twice, async onchange(e) { toast((await api('mark-twice', { on: e.target.checked })).message); refresh(true); } }), 'Mark each piece twice and compare (uses more of your ChatGPT allowance)'));
  pick(); return card;
}
const GROUPS = [['Every day', ['resources', 'inbox', 'marking', 'reteach', 'cover']], ['Students', ['progress', 'support', 'reports', 'moderation', 'exams']], ['Planning', ['curriculum', 'homework', 'options', 'results']], ['Leadership', ['briefing', 'quality', 'budget']], ['Clubs and programmes', ['clubs', 'enrichment']]];
const agentCard = a => { const n = queue(i => i.agent === a.id).length; return h('a.agent', { href: `#agents/${a.id}` }, h('div.row', {}, h('h3.grow', {}, a.name), n > 0 && h('span.tag', {}, `${n} waiting`), !a.enabled && h('span.tag.gold', {}, 'Off')), h('p', {}, a.does)); };

/** The box for reading and changing instructions. */
function editor(id) {
  const box = h('textarea', { id: 'ins', value: ins.draft ?? ins.text ?? '', oninput: e => ins.draft = e.target.value });
  return [h('label', { for: 'ins' }, 'What this agent is told to do'), h('p.small.soft', {}, 'Change anything you like. Words in quotation marks or with_underscores are labels the app needs, so leave those as they are.'), box,
          h('div.row.block', {}, act('Save instructions', 'Saving', async () => { const r = await api('instructions/save', { agent: id, text: box.value }); await loadIns(id); return r; }, 'main'), ins.custom && act('Restore original', 'Restoring', async () => { const r = await api('instructions/save', { agent: id }); await loadIns(id); return r; }))];
}

/** Which part of a tab is open: an agent's work, or 'new' for asking for something. */
function part(k, arg) {
  const a = AREAS[k], open = [...S.pending, ...S.done].find(i => i.id === Number(arg) && areaOf(i) === k);
  return open?.agent ?? (a.agents.includes(arg) ? arg : a.make ? 'new' : a.agents.find(x => queue(i => i.agent === x).length) ?? a.agents[0]);
}
function area(k, arg, sub) {
  const a = AREAS[k], on = part(k, arg), agent = S.agents.find(x => x.id === on), count = x => queue(i => i.agent === x).length;
  const tab = (id, t, n, here = id === on && !['experts', 'rubrics'].includes(arg)) => h('a' + (here ? '.on' : ''), { href: id === 'new' ? '#' + k : `#${k}/${id}`, 'aria-current': here && 'true' }, t, n > 0 && h('b', {}, String(n)));
  const tabs = (a.make || a.agents.length > 1) && h('div.tabs', { role: 'group', 'aria-label': a.name }, a.make && tab('new', a.ask), a.agents.map((x, n) => tab(x, a.tabs[n], count(x))), k === 'create' && h('a' + (arg === 'experts' ? '.on' : ''), { href: '#create/experts', 'aria-current': arg === 'experts' && 'true' }, 'Experts'), k === 'create' && h('a' + (arg === 'rubrics' ? '.on' : ''), { href: '#create/rubrics', 'aria-current': arg === 'rubrics' && 'true' }, 'Rubrics'));
  if (k === 'create' && arg === 'rubrics') return [h('h1', {}, a.name), h('p.soft', {}, 'Every piece of work comes with a marking rubric, written for the year it\u2019s for. Download them here to print or share.'), tabs, ...rubricList()];
  if (k === 'create' && arg === 'experts') return [h('h1', {}, a.name), h('p.soft', {}, 'Each course and year has its own expert, so nobody gets work meant for another year.'), tabs, ...workAgents(sub)];
  if (on === 'new') return VIEWS.agents(a.make, { title: a.name, intro: a.intro, tabs });
  return inbox(i => i.agent === on, arg, sub, { title: a.name, extra: k === 'cover' ? whosAway() : k === 'support' ? supportList() : k === 'clubs' ? clubList(S.clubs) : on === 'marking' ? marker() : on === 'briefing' && nextMeeting(), back: `#${k}/${on}`, tabs, intro: [agent.does, ' ', h('a', { href: '#agents/' + on }, 'Change how this works')], empty: agent.blocked || 'Nothing waiting for you here.',
    button: on !== a.make && act('Run now', 'Working on it', () => api('run', { agent: on })) });
}

/** Clubs and activities, with anything that needs sorting out first. */
function clubList(all, open = true) {
  const rows = [...all].sort((a, b) => b.flags.length - a.flags.length), sort = rows.filter(c => c.flags.length).length;
  return h('details.card.block', { open }, h('summary', {}, `Clubs and activities (${rows.length})${sort ? `, ${sort} to look at` : ''}`), rows.length ? h('div.lines', {}, rows.map(c => h('div', {}, h('div.row', {}, h('strong.grow', {}, c.club), c.flags.map(f => h('span.tag.gold', {}, f)), c.kind && h('span.tag', {}, c.kind)),
    h('p.small.soft', {}, [[c.day, c.time].filter(Boolean).join(', '), c.place, c.years && `Years ${c.years}`, c.leader, c.places != null && c.signed_up != null && `${c.signed_up} of ${c.places} places`].filter(Boolean).join('. ')), h('a', { href: '#create', onclick: () => prefill = { type: 'Club session', subject: c.subject, topic: `${c.club}: ` } }, 'Plan a session')))) : h('p.soft', {}, 'No clubs yet. ', h('a', { href: '#settings/lists' }, 'Add your Clubs list'), '.'));
}
/** Everyone with learning support: what helps them, and when to look at it again. */
function supportList(dept) {
  const all = S.supported.filter(x => !dept || x.dept === dept);
  return h('details.card.block', { open: supOpen, ontoggle: e => { supOpen = e.target.open; } }, h('summary', {}, `Students with support (${all.length})`), all.length ? h('div.lines', {}, all.map(x => h('div', {}, h('div.row', {}, h('strong.grow', {}, x.name), h('span.tag', {}, `Year ${x.year}`)), h('p', {}, x.what_helps || 'Nothing written down yet.'), h('p.small.soft', {}, [x.need, x.exam_arrangements && `Exams: ${x.exam_arrangements}`, x.review_date && `Review ${dayName(x.review_date)}`].filter(Boolean).join('. '))))) : h('p.soft', {}, 'Nobody yet. ', h('a', { href: '#settings/lists' }, 'Add your Learning support list'), '.'));
}
let supOpen = false, mailDept = {}, mailTab = 'all';
const MAIL_TABS = [['all', 'All'], ['urgent', 'Urgent'], ...KINDS], onTab = (i, t) => t === 'all' || (t === 'urgent' ? i.priority === 'urgent' : kindOf(i) === t);
/** When an email arrived. Older ones, and ones typed in, only have the time the app saw them. */
const arrived = i => Number(i.meta.received ?? i.meta.at) || Date.parse(i.created) || 0;
/** The time for today's emails and the date for older ones. */
const shortTime = i => { const d = new Date(arrived(i)), day = x => x.toLocaleDateString('en-CA', { timeZone: S.tz }); return day(d) === S.today ? d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: S.tz }) : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: S.tz }); };
const senderOf = i => i.source?.match(/^From: (.*?) </)?.[1] ?? i.meta.to ?? '';
/** Buttons that show one subject's emails at a time. Left out when there is only one. */
let old = { kind: '', dept: '', q: '', most: 50 }, oldDays = '90', sorting = '';
/** Older emails, sorted by who sent them. Changing a filter only redraws the list, so typing in the box isn't interrupted. */
function olderPage() {
  const show = async change => { old = { ...old, most: 50, ...change }; const mine = old, got = await api('older', old); if (mine !== old) return; O = got; $('#older')?.replaceChildren(...parts()); };
  const real = S.mode === 'real', can = S.google.linked || S.outlook.linked;
  const sort = async () => {
    let next = null, added = 0, r; const days = oldDays;
    try { do { r = await api('older/sort', { days, next }); next = r.next; added += r.added; sorting = `Sorting. ${plural(r.total, 'email')} so far. Keep this page open.`; const s = $('#sorting'); if (s) s.textContent = sorting; } while (next); } finally { sorting = ''; }
    return { message: `${plural(added, 'older email')} sorted.${r.full ? ' The list is full, so the oldest were left out.' : ''}` };
  };
  const one = x => h('details', { async ontoggle(e) { const box = e.target.querySelector('.text'); if (!e.target.open || box.dataset.got) return; box.dataset.got = '1'; try { box.textContent = (await api('older/read', { key: x.key })).text; } catch (y) { delete box.dataset.got; box.textContent = y.message; } } },
    h('summary', {}, h('span.grow', {}, h('strong', {}, x.name), ` ${x.subject || '(no subject)'}`, h('span.small.soft', {}, `${new Date(x.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: S.tz })}${x.dept ? `, ${x.dept}` : ''}`)), x.worry && h('span.tag.red', {}, 'Please read')),
    h('div.text', {}, 'Opening'), h('div.row.mover', {}, h('label', { for: 'ow' + x.key }, 'From a'), whoPicker('ow' + x.key, x.email.toLowerCase(), x.kind)),
    h('div.row.block', {}, act('Write a reply', 'Writing', async () => { const r = await api('older/reply', { key: x.key }); if (r.id) location.hash = 'emails/' + r.id; return r; })), personLink(x.email), noteBox('on' + x.key, x.email.toLowerCase()));
  const parts = () => [
    h('div.seg', { role: 'group', 'aria-label': 'Who they are from' }, [['', 'All'], ...KINDS].map(([k, t]) => h('button.pill' + (k === old.kind ? '.on' : ''), { type: 'button', 'aria-pressed': String(k === old.kind), onclick: () => show({ kind: k, dept: '' }) }, t, h('b', {}, String(k ? O.counts[k] : O.total))))),
    O.depts.length > 1 && h('div.form', {}, h('div', {}, h('label', { for: 'old-dept' }, 'Subject'), h('select', { id: 'old-dept', onchange: e => show({ dept: e.target.value }) }, h('option', { value: '' }, 'All subjects'), O.depts.map(([d, n]) => h('option', { value: d, selected: d === old.dept }, `${d} (${n})`))))),
    h('div.card.lines.block', {}, O.items.length ? O.items.map(one) : O.total ? 'No emails match.' : 'Nothing here yet.'),
    O.found > O.items.length && h('button', { type: 'button', onclick: () => show({ most: old.most + 50 }) }, `Show more (${O.found - O.items.length} left)`)].filter(Boolean);
  return [h('h1', {}, 'Older emails'), h('p.soft', {}, 'Emails from before, sorted into parents, students, staff and others. No reply is written unless you ask for one.'),
    h('div.tabs', { role: 'group', 'aria-label': 'Which emails to show' }, MAIL_TABS.map(([k, t]) => h('a', { href: k === 'all' ? '#emails' : '#emails/' + k }, t)), h('a.on', { href: '#emails/older', 'aria-current': 'true' }, 'Older')),
    h('div.card.block', {}, h('h3', {}, 'Sort older emails'), h('p', {}, 'Recommended after you connect your email. It learns who people are, and gives new replies some background. Sorting doesn\u2019t use ChatGPT.'),
      !real ? h('p.small.soft', {}, 'This is the made-up school, so these are examples.') : !can ? h('p', {}, h('a', { href: '#settings/email' }, 'Connect your email first')) : [
        h('div.form', {}, h('div', {}, h('label', { for: 'old-days' }, 'How far back'), h('select', { id: 'old-days', disabled: !!sorting, onchange: e => { oldDays = e.target.value; e.target.blur(); } }, [['30', '30 days'], ['90', '3 months'], ['365', '1 year']].map(([v, t]) => h('option', { value: v, selected: v === oldDays }, t))))),
        h('p.small.soft', { id: 'sorting', role: 'status' }, sorting), h('div.row', {}, !sorting && act('Sort older emails', 'Sorting', sort, 'main'), O.total > 0 && !sorting && act('Empty this list', 'Emptying', () => api('older/clear')))]),
    O.total > 0 && h('input', { id: 'old-q', type: 'search', placeholder: 'Search older emails', 'aria-label': 'Search older emails', value: old.q, oninput: e => show({ q: e.target.value }) }), h('div.block', { id: 'older' }, parts())];
}
function deptPick(kind, all, on) {
  const names = [...S.departments, 'Whole school'].filter(d => all.some(i => i.dept === d)); if (names.length < 2) return null;
  const to = d => e => { e.preventDefault(); mailDept = { ...mailDept, [kind]: d }; if (location.hash === `#emails/${kind}`) render(); else location.hash = `emails/${kind}`; };
  const n = d => queue(i => all.some(x => x.id === i.id) && (!d || i.dept === d)).length;
  return h('div.seg.subjects', { role: 'group', 'aria-label': 'Subject' }, ['', ...names].map(d => h('a' + (d === on ? '.on' : ''), { href: '#emails/' + kind, onclick: to(d), 'aria-current': d === on && 'true' }, d || 'All', n(d) > 0 && h('b', {}, String(n(d))))));
}
const VIEWS = {
  /** The whole school, one subject at a time. */
  subjects(arg) {
    const name = decodeURIComponent(arg ?? ''), d = S.subjects.find(x => x.name === name), at = x => '#subjects/' + encodeURIComponent(x);
    const waits = x => queue(i => i.dept === x.name).length, tabs = d && h('div.row.block', {}, h('label', { for: 'dept-pick' }, 'Department'), h('select', { id: 'dept-pick', onchange: e => { location.hash = e.target.value ? at(e.target.value) : '#subjects'; } }, h('option', { value: '' }, 'All departments'), S.subjects.map(x => h('option', { value: x.name, selected: x === d }, x.name + (waits(x) ? ` (${waits(x)} waiting)` : '')))));
    const line = c => `${c.course}: ${c.average == null ? 'no marks yet' : `average ${c.average}%${c.target == null ? '' : `, target ${c.target}%`}`}. ${c.of ? `${c.on} of ${c.of} on or above target.` : plural(c.students, 'student')}`;
    if (!d) return [h('h1', {}, 'Departments'), h('p.soft', {}, 'Choose one to see its staff, courses, results and anything waiting for you.'),
      S.subjects.length ? h('div.agents', {}, S.subjects.map(x => h('a.agent', { href: at(x.name) }, h('div.row', {}, h('h3.grow', {}, x.name), waits(x) > 0 && h('span.tag', {}, `${waits(x)} waiting`), x.support.length > 0 && h('span.tag.gold', {}, `${x.support.length} to support`)), h('p', {}, x.people[0] ? `${x.people[0].name}, ${x.people[0].role}` : x.name === 'Programmes and skills' ? 'Taught across the school' : 'No teacher listed'), x.taught.length > 0 && h('p.small.soft', {}, x.taught.map(c => c.course).join(', ')), x.courses.map(c => h('p.small.soft', {}, line(c))), ['Learning support', 'English support'].includes(x.name) && h('p.small.soft', {}, `${plural(S.supported.filter(y => y.dept === x.name).length, 'student')} with support`)))) : h('p.card.block', {}, 'Nothing here yet. ', h('a', { href: '#settings/lists' }, 'Add your staff and student lists'), ' to see each subject.')];
    const wait = queue(i => i.dept === d.name), done = S.done.filter(i => i.dept === d.name), rows = (title, list, each, none) => h('section', {}, h('h2', {}, title), h('div.card.lines', {}, list.length ? list.map(each) : h('p.soft', {}, none)));
    const help = ['Learning support', 'English support'].includes(d.name);
    return [h('h1', {}, d.name), h('p.soft', {}, 'Everything about this department in one place.'), tabs,
      h('div.row.block', {}, help ? h('a.btn.main', { href: '#support' }, 'See support plans') : [h('a.btn.main', { href: '#create', onclick: () => prefill = { subject: d.taught[0]?.course ?? d.name } }, 'Create work'), h('a.btn', { href: '#mark' }, 'Mark work')]),
      rows('Waiting for you', wait, i => listItem(i, false, true), 'Nothing waiting for this department.'),
      d.taught.length > 0 && rows('Courses', d.taught, c => h('p', {}, h('strong', {}, c.course), [c.years && `Years ${c.years}`, c.type, c.board].filter(Boolean).map(x => `, ${x}`).join(''))),
      d.courses.length > 0 && rows('Results', d.courses, c => h('p', {}, line(c))),
      d.support.length > 0 && rows('Students to support', d.support, x => h('p', {}, h('strong', {}, x.name), `, ${x.class}. Latest ${x.latest}%, target ${x.target}%.`)),
      help && supportList(d.name),
      rows('Staff', d.people, p => h('p', {}, h('strong', {}, p.name), `, ${p.role}`, p.found && h('span.small.soft', {}, '. Found in your emails')), 'Nobody listed yet.'),
      d.units.length > 0 && rows('Units', d.units, u => h('p', {}, h('strong', {}, u.unit), `, ${u.year}, ${u.term}`, /needed|review/i.test(u.status) && h('span.tag.gold', {}, u.status === 'needed' ? 'To write' : 'To review'))),
      d.homework.length > 0 && rows('Homework', d.homework, x => h('p', {}, `${x.year}, ${x.subject}: ${x.how_often}, ${x.minutes} minutes`)),
      d.clubs.length > 0 && clubList(d.clubs),
      done.length > 0 && rows('Approved', done.slice(0, 10), i => listItem(i, false, true))];
  },
  /** One list of things to do, most important first. */
  home() {
    const add = h('input', { id: 'new-todo', type: 'text', placeholder: 'Add your own', 'aria-label': 'Add your own to-do', onkeydown: e => { if (e.key === 'Enter' && e.target.value.trim()) save.click(); } });
    const save = act('Add', 'Adding', async () => { const r = await api('todo', { text: add.value }); return r; });
    const first = queue(i => i.priority === 'urgent').map((i, n) => [rank(i), n, i]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(x => x[2]), ids = new Set(first.map(i => i.id));
    const rest = Map.groupBy(queue(i => !ids.has(i.id)), i => isMail(i) ? `inbox/${kindOf(i)}` : i.agent), alone = S.todos.filter(x => x.first && !ids.has(x.item)), others = S.todos.filter(x => !ids.has(x.item) && !x.first);
    const row = i => h('article.do', {}, icon(areaOf(i)), h('div.grow', {}, h('h3', {}, i.title), h('p.soft', {}, dates(i.summary)), todosFor(i).map(x => todo(x))), h('a.btn.main', { href: `#${areaOf(i)}/${i.id}` }, i.action === 'acknowledge' ? 'Read it now' : JOB[i.agent]?.[2] ?? 'Check it'));
    const soon = S.schedule.filter(e => Date.parse(e.date) - Date.parse(S.today) <= 7 * 864e5).slice(0, 4);
    const need = setup(), nothing = !first.length && !rest.size && !alone.length;
    return [h('h1', {}, 'What needs you'), h('p.soft', {}, nothing ? 'You\u2019re up to date.' : [first.length + alone.length && `${plural(first.length + alone.length, 'thing')} to do first`, rest.size && `${plural(S.pending.length - first.length, 'draft')} to check`].filter(Boolean).join(', then ') + '.'),
      need && (S.mode === 'sample' || !S.ai || !S.students) && need,
      first.length + alone.length > 0 && h('section', {}, h('h2', {}, 'Do first'), alone.length > 0 && h('div.card.todos.alone', {}, alone.map(x => todo(x, true))), h('div.dos', {}, first.slice(0, 3).map(row)), first.length > 3 && h('details.more', { open: moreOpen, ontoggle: e => { moreOpen = e.target.open; } }, h('summary', {}, `${first.length - 3} more to do first`), h('div.dos', {}, first.slice(3).map(row)))),
      h('section', {}, h('h2', {}, 'Your to-do list'), h('div.card.todos', {}, others.length ? others.slice(0, 5).map(x => todo(x, true)) : h('p.soft', {}, 'Nothing else to do.'), others.length > 5 && h('details.more', { open: todosOpen, ontoggle: e => { todosOpen = e.target.open; } }, h('summary', {}, `${others.length - 5} more`), others.slice(5).map(x => todo(x, true))), h('div.row.add', {}, h('div.grow', {}, add), save))),
      S.repeats.ended && h('p.note', {}, 'Your timetable was for an earlier week. ', h('a', { href: '#schedule/timetable' }, 'Add the new one')),
      soon.length + S.asks.length > 0 && h('section', {}, h('div.row', {}, h('h2.grow', {}, 'Coming up'), h('a', { href: '#schedule' }, 'See your schedule')), h('div.card.lines', {}, soon.map(e => eventRow(e, true)), S.asks.length > 0 && h('div.row', {}, h('p.grow', {}, `${plural(S.asks.length, 'thing')} from your emails to confirm`), h('a.btn', { href: '#schedule' }, 'Check')))),
      rest.size > 0 && h('section', {}, h('h2', {}, 'Then check these'), h('div.dos', {}, [...rest].sort((a, b) => ORDERED.indexOf(a[0]) - ORDERED.indexOf(b[0])).map(([k, q]) => { const [one, many, button] = JOB[k] ?? ['draft', 'drafts', 'Check it'];
        return h('article.do.small', {}, icon(areaOf(q[0])), h('div.grow', {}, h('h3', {}, plural(q.length, one, many)), h('p.soft', {}, q.length === 1 ? q[0].title : q.slice(0, 2).map(i => i.title).join('; ') + (q.length > 2 ? `; and ${q.length - 2} more` : ''))), h('a.btn', { href: `#${areaOf(q[0])}/${q[0].id}` }, button)); }))),
      need && S.mode === 'real' && S.ai && S.students > 0 && need];
  },
  /** Every email in one list, newest first, with tabs to narrow it down. */
  person: () => personPage(),
  emails(arg, sub) {
    if (arg === 'older') return olderPage();
    const mail = queue(isMail), every = [...S.pending, ...S.done].filter(isMail), open = every.find(i => i.id === Number(arg));
    if (MAIL_TABS.some(k => k[0] === arg)) mailTab = arg; else if (!open || !onTab(open, mailTab)) mailTab = 'all';
    const tab = mailTab, all = every.filter(i => onTab(i, tab)), split = !['all', 'urgent'].includes(tab); if (open && mailDept[tab] && open.dept !== mailDept[tab] || !all.some(i => i.dept === mailDept[tab])) mailDept[tab] = '';
    const only = split ? mailDept[tab] ?? '' : '';
    return inbox(i => isMail(i) && onTab(i, tab) && (!only || i.dept === only), arg, sub, { title: 'Emails', newest: true, back: tab === 'all' ? '#emails' : '#emails/' + tab,
      tabs: h('div.tabs', { role: 'group', 'aria-label': 'Which emails to show' }, MAIL_TABS.map(([k, t]) => { const n = mail.filter(i => onTab(i, k)).length; return h('a' + (k === tab ? '.on' : ''), { href: k === 'all' ? '#emails' : '#emails/' + k, 'aria-current': k === tab && 'true' }, t, n > 0 && h('b', {}, String(n))); }), h('a', { href: '#emails/older' }, 'Older')), extra: split && deptPick(tab, all, only), intro: ['Newest first. Read the reply, change anything you like, then send. ', h('a', { href: '#agents/inbox' }, 'Paste an email')], empty: tab === 'urgent' ? 'Nothing urgent. You\u2019re up to date.' : 'No emails waiting. New ones appear here with a reply already written.', button: act('Check now', 'Checking', () => api('check')) });
  },
  ...Object.fromEntries(Object.keys(AREAS).filter(k => k !== 'emails').map(k => [k, (arg, sub) => area(k, arg, sub)])),
  schedule(arg, sub) {
    const mode = MODES.some(m => m[0] === arg) ? arg : 'list', at = isDay(sub) ? sub : S.today, tabs = h('div.tabs', { role: 'group', 'aria-label': 'How to show it' }, MODES.map(([m, t]) => h('a' + (m === mode ? '.on' : ''), { href: m === 'list' ? '#schedule' : `#schedule/${m}/${at}`, 'aria-current': m === mode && 'true' }, t)));
    const seen = new Set(), days = Map.groupBy(S.schedule.filter(e => !e.series || !seen.has(e.series) && seen.add(e.series)), e => e.date), taught = d => lessonsOn(d).map(x => `${clock(x.start)} ${x.title}`); if (S.timetable.length) slots();
    return [h('h1', {}, 'Schedule'), h('p.soft', {}, 'What you need to go to, found in your emails and school files. ', h('a', { href: '#schedule/timetable' }, S.timetable.length ? 'Upload or change your timetable' : 'Upload your timetable (PDF)')), tabs,
      S.asks.length > 0 && h('section', {}, h('h2', {}, 'Is this right?'), S.asks.map(a => askEvent(a, true))),
      ...mode !== 'list' ? calendar(mode, at, { h, clock, events: S.calendar, today: S.today, phone: phone.matches }) : [
      days.size ? [...days].map(([d, all]) => h('section', {}, h('h2', {}, dayName(d)), h('div.card.lines', {}, all.map(e => eventRow(e))), taught(d).length > 0 && h('p.small.soft.taught', {}, `Your day: ${taught(d).join(', ')}`))) : h('p.card.block', {}, 'Nothing coming up. Events from staff emails appear here by themselves.'),
      findTime(), myWeek(),
      h('details.card.block', { open: addOpen, ontoggle: e => { addOpen = e.target.open; } }, h('summary', {}, 'Add something'), h('div.form', {}, field('evtitle', 'What is it?', { wide: true, max: 120 }), field('evdate', 'Date', { type: 'date' }), field('evstart', 'Starts (optional)', { type: 'time' }), field('evend', 'Ends (optional)', { type: 'time' }), field('evplace', 'Where (optional)', { max: 120 }), field('evrepeat', 'Does it repeat?', { options: REPEATS.map(([value, label]) => ({ value, label })) }), field('evuntil', 'Repeats until', { type: 'date' })),
        act('Add', 'Adding', async () => { const r = await api('schedule/add', Object.fromEntries(['title', 'date', 'start', 'end', 'place', 'repeat', 'until'].map(x => [x, val('ev' + x)]))); for (const x of document.querySelectorAll('.form input')) x.value = ''; return r; }, 'main')),
      S.schedule.length > 0 && h('div.block', {}, h('button', { type: 'button', async onclick() { download('schedule.ics', await api('schedule/file'), 'text/calendar'); } }, 'Download for your calendar'), h('p.small.soft', {}, 'Open the file in Google Calendar, Outlook or Apple Calendar. It\u2019s a copy, so download it again if something changes.'))]];
  },
  /** One agent, or all of them. `simple` is the everyday page, without the schedule and instructions. */
  agents(id, simple) {
    const a = S.agents.find(x => x.id === id);
    if (id === 'shared') return [h('p', {}, h('a', { href: '#agents' }, 'All agents')), h('h1', {}, 'Rules they all follow'), h('p.soft', {}, 'Every agent gets these before its own instructions.'), h('div.card.block', {}, editor(id))];
    if (!a) return [h('p', {}, h('a', { href: '#settings' }, 'Back to Settings')), h('h1', {}, 'Agents'), h('p.soft', {}, 'Each one does a different part of the job. Open one to use it or change how it works. ', h('a', { href: '#agents/shared' }, 'Rules they all follow')), GROUPS.map(([t, ids]) => [h('h2', {}, t), h('div.agents', {}, ids.map(x => agentCard(S.agents.find(y => y.id === x))))])];
    const F = a.input && FORMS[a.input](), mine = queue(i => i.agent === id);
    return [!simple && h('p', {}, h('a', { href: '#agents' }, 'All agents')), h('h1', {}, simple?.title ?? a.name), h('p.soft', {}, simple?.intro ?? a.does), simple?.tabs,
      a.blocked && h('ul.warn', {}, h('li', {}, a.blocked)),
      h('div.card.block', {}, F ? [h('h3', {}, F.title), h('div.form', {}, F.fields)] : [h('h3', {}, 'Do it now'), h('p.soft', {}, 'It looks at your school files and writes a new draft.')],
        F ? act(F.button, 'Working on it', async () => { const r = await api('add', { kind: a.input, ...F.data() }); for (const x of document.querySelectorAll('.form input:not([type=checkbox]),.form textarea')) x.value = ''; return r; }, 'main') : act('Run now', 'Working on it', () => api('run', { agent: id }), 'main')),
      !simple && mine.length > 0 && [h('h2', {}, 'Waiting for you'), h('div.list', {}, mine.map(i => listItem(i)))],
      simple ? h('p.block.small', {}, h('a', { href: `#agents/${id}` }, 'Change how this works')) : [h('h2', {}, 'How it works'), h('div.card', {}, h('p', {}, `${often(a)}. Last worked ${when(a.last_run)}${a.last_result && a.last_result !== '0 new' ? ` (${a.last_result})` : ''}.`),
        h('label.check', {}, h('input', { type: 'checkbox', checked: !!a.enabled, onchange: async e => { await api('agent', { agent: id, enabled: e.target.checked }); refresh(true); } }), 'Work automatically'),
        ins.id === id && ins.learned?.length > 0 && h('details', {}, h('summary', {}, 'What it has learned from your changes'), h('ul', {}, ins.learned.map(x => h('li', {}, x))), act('Forget these', 'Forgetting', async () => { const r = await api('forget', { agent: id }); await loadIns(id); return r; })),
        h('details', { open: ins.draft != null }, h('summary', {}, 'Change its instructions'), editor(id)))]];
  },
  history(tab, name) {
    const mail = tab !== 'work', all = H.items.filter(i => isMail(i) === mail), names = foldersIn(all), on = names.find(f => f === decodeURIComponent(name ?? '')) ?? names[0], base = '#history/' + (mail ? 'emails' : 'work');
    const pick = (t, yes, href, n) => h('a' + (yes ? '.on' : ''), { href, 'aria-current': yes && 'true' }, t, n > 0 && h('b', {}, String(n)));
    return [h('div.row', {}, h('h1.grow', {}, 'History'), h('button', { type: 'button', async onclick() { download('markbook.csv', await api('marks'), 'text/csv'); } }, 'Download marks')), h('p.soft', {}, 'Finished emails and work, sorted into folders.'), h('input', { id: 'find', type: 'search', placeholder: 'Search every email and piece of work', 'aria-label': 'Search every email and piece of work', value: find, oninput: e => { find = e.target.value; const a = found(); $('#found').replaceChildren(...a); $('#folders').hidden = a.length > 0; } }), h('div', { id: 'found' }, found()), h('div', { id: 'folders', hidden: found().length > 0 },
    h('div.tabs', { role: 'group', 'aria-label': 'Emails or work' }, pick('Emails', mail, '#history/emails', H.items.filter(isMail).length), pick('Work', !mail, '#history/work', H.items.filter(i => !isMail(i)).length)),
    names.length > 0 && h('div.seg', { role: 'group', 'aria-label': 'Folder' }, names.map(f => pick(f, f === on, `${base}/${encodeURIComponent(f)}`, all.filter(i => folder(i) === f).length))),
    h('div.card.lines.block', {}, all.length ? all.filter(i => folder(i) === on).map(i => h('div', {}, h('div.row', {}, h('strong.grow', {}, i.title), h('span.tag' + (i.status === 'done' ? '' : '.gold'), {}, i.status === 'done' ? 'Approved' : 'Rejected')), h('p.small.soft', {}, `${agentName(i.agent)}, ${when(i.decided)}. ${i.result}`),
      (i.draft || i.source) && h('details', {}, h('summary', {}, 'Read it'), i.draft && h('div.text', {}, i.draft), i.source && [h('h4', {}, mail ? 'Their message' : 'What it was based on'), h('div.text', {}, i.source)], mover(i)), papers(i))) : 'Nothing yet. Approved work comes here when you move it, or after 30 days. Rejected work comes straight here.'),
    h('details', {}, h('summary', {}, 'Full activity log'), h('div.lines', {}, H.log.map(l => h('div.small', {}, h('strong', {}, l.event), ` ${agentName(l.agent)} ${when(l.at)}`, h('p.soft', {}, l.detail))))))];
  },
  settings() {
    const now = document.documentElement.dataset.theme ?? 'auto';
    return [h('h1', {}, 'Settings'),
      h('h2', {}, 'Look'),
      h('div.card', {}, h('h3', { id: 'size' }, 'Text size'), h('div.pick', { role: 'radiogroup', 'aria-labelledby': 'size' }, [['normal', 'Normal'], ['large', 'Large'], ['largest', 'Largest']].map(([v, t]) => h('label', {}, h('input', { type: 'radio', name: 'size', value: v, checked: (document.documentElement.dataset.size ?? 'normal') === v, onchange() { if (v === 'normal') { localStorage.removeItem('your-job-size'); delete document.documentElement.dataset.size; } else { localStorage.setItem('your-job-size', v); document.documentElement.dataset.size = v; } } }), h('span', {}, t))))),
      h('div.card', {}, h('h3', { id: 'theme' }, 'Colours'), h('div.pick', { role: 'radiogroup', 'aria-labelledby': 'theme' }, [['auto', 'Automatic'], ['light', 'Light'], ['dark', 'Dark']].map(([v, t]) => h('label', {}, h('input', { type: 'radio', name: 'theme', value: v, checked: now === v, onchange() {
        if (v === 'auto') { localStorage.removeItem('your-job-theme'); delete document.documentElement.dataset.theme; } else { localStorage.setItem('your-job-theme', v); document.documentElement.dataset.theme = v; }
      } }), h('span', {}, t))))),
      h('div.card', {}, h('h3', {}, 'Name at the top'), h('div.form', {}, field('title', 'Shown on every page', { value: S.title, max: 40, hint: 'Your Job For You' })), act('Save name', 'Saving', () => api('title', { title: val('title') }))),
      h('h2', {}, 'Your emails'), emailEnding(), emailHours(),
      h('h2', {}, 'Downloads'), pdfLook(),
      h('h2', {}, 'Connections'),
      h('div.card', {}, h('h3', {}, 'ChatGPT'), S.ai ? [h('p', {}, h('strong', {}, 'Using ChatGPT plan'), S.account.email && ` as ${S.account.email}`, '. ', link(USAGE, 'Manage usage')),
          S.account.models.length > 0 && h('div.form', {}, h('div', {}, h('label', { for: 'f-model' }, 'Model'), h('select', { id: 'f-model', async onchange(e) { e.target.blur(); try { toast((await api('ai/model', { id: e.target.value })).message); } catch (x) { toast(x.message); } await refresh(true); } }, S.account.models.map(m => h('option', { value: m.id, selected: m.id === S.account.model?.id }, m.name))), h('p.small.soft', {}, 'The lightest model is chosen for you. Bigger ones use up your plan faster.'))),
          !onPhone && h('div.row', {}, h('a.btn', { href: 'check.html', target: '_blank' }, 'Test how good it is'), act('Sign out', 'Signing out', () => api('ai/stop')))]
        : [h('p', {}, 'Use the ChatGPT plan you already have. It works with Go, Plus, Pro and Business, and there is no extra charge from this app.'), onPhone ? h('p.soft', {}, COMPUTER) : h('p.small.soft', {}, 'You sign in on ChatGPT\u2019s own page. The app can\u2019t see your password or your chats.'),
          !onPhone && h('div.row', {}, chatgpt(), S.account.email && chatgpt('Use a different account', true))]),
      h('div.card', { id: 'email' }, h('h3', {}, 'Your school email'), S.mode === 'sample' ? [h('p', {}, 'Works with Outlook and Gmail. It stays off while you\u2019re looking at the made-up school.'), !onPhone && mine('email', 'Connect my school email')]
        : [!S.outlook.linked && !S.google.linked && h('p', {}, 'Choose the one your school uses. You can skip this and paste emails in instead.'), outlookCard(), googleCard()]),
      h('div.card', { id: 'lists' }, h('h3', {}, 'Your lists'), S.mode === 'sample'
        ? [h('p', {}, 'Your students, staff and timetable. You\u2019re looking at a made-up school, so switch to your own to add them. You can come back.'), mine('lists', 'Add my lists')]
        : [h('p', {}, S.students ? `You\u2019ve added ${plural(S.students, 'student')}.` : 'Add your students first. Everything else can wait.'), h('p.small.soft', {}, 'Get the blank list, fill it in with Google Sheets or Excel, save it as CSV, then choose Add list.'),
          h('div.lines', {}, F.sheets.filter(f => MAIN.includes(f.name)).map(sheet)),
          h('details', {}, h('summary', {}, 'More lists'), h('div.lines', {}, F.sheets.filter(f => !MAIN.includes(f.name)).map(sheet))),
          h('h4', {}, 'Handbook, policies and syllabus'), h('p.small.soft', {}, 'Add these as Word, PDF or text files. Agents quote from them. A file called voice.txt says how you like emails to sound.'),
          F.texts.map(x => h('div.row', {}, h('span.grow', {}, x.name), act('Remove', 'Removing', () => api('files/remove', { key: x.key })))),
          h('div.row.block', {}, choose('Add files', { accept: DOCUMENTS, multiple: true, use: fs => addFiles(fs) }), act('Back to the made-up school', 'Opening', () => api('school', { mode: 'sample' })))]),
      h('h2', {}, 'Who\u2019s who'),
      h('div.card', { id: 'who' }, h('h3', {}, 'Teachers, students and parents'), h('p', {}, 'Type how your school\u2019s email addresses end. That\u2019s all it needs to sort your emails. Normal addresses, such as Gmail, count as parents, and other organisations go under Others.'),
        h('div.form', {}, field('endstaff', 'Teachers\u2019 emails end in', { hint: 'school.edu', value: S.endings.staff }), field('endstudent', 'Students\u2019 emails end in', { hint: 'students.school.edu', value: S.endings.student })),
        h('p.small.soft', {}, 'If both end the same way, type it in both boxes. Addresses with a number are then treated as students, and ones with a name as teachers.'),
        act('Save', 'Saving', () => api('endings', { staff: val('endstaff'), student: val('endstudent') }), 'main'),
        h('details', {}, h('summary', {}, 'Correct one person'), h('div.form', {}, field('who', 'Their email address'), field('whokind', 'They are', { options: [{ value: 'staff', label: 'Teacher or staff' }, { value: 'student', label: 'Student' }, { value: 'parent', label: 'Parent' }, { value: 'other', label: 'Someone else' }] })),
          act('Save', 'Saving', async () => { const r = await api('person', { email: val('who').trim(), kind: val('whokind') }); $('#f-who').value = ''; return r; })),
        P.length > 0 && h('details', { open: peopleOpen, ontoggle: e => { peopleOpen = e.target.open; } }, h('summary', {}, `People who have emailed (${P.length})`), h('p.small.soft', {}, 'Choose who each person is. For staff, add their role and they\u2019re put in the right department. Replies to anyone you mark as staff can use student records, so check it\u2019s really them.'), h('div.lines', {}, P.map((p, n) => h('div.row.person', {}, h('div.grow', {}, h('strong', {}, p.name || p.email), h('p.small.soft', {}, `${p.name ? `${p.email}. ` : ''}${p.how}${p.guess ? '. Role taken from their email, so check it' : ''}`), p.kind === 'staff' && (p.listed ? h('p.small', {}, p.role) : roleBox('r' + n, p.email, p.role)), personLink(p.email), noteBox('n' + n, p.email)), whoPicker('p' + n, p.email, p.kind, p.marked ? [['auto', 'Work it out for me']] : [])))))),
      S.startup.can && [h('h2', {}, 'Running in the background'),
        h('div.card', {}, h('h3', {}, S.startup.on ? 'It starts with this computer' : 'It only runs when you open it'),
          h('p', {}, S.startup.on ? 'You can close the window. New emails are still collected and drafted, and your phone still works, while this computer is on and awake.' : 'Turn this on to have it start by itself and keep working with the window closed.'),
          h('p.small.soft', {}, 'It only writes drafts. Nothing is sent until you approve it.'),
          !onPhone && act(S.startup.on ? 'Turn off' : 'Turn on', 'Saving', () => api('startup', { on: !S.startup.on }))) ],
      h('h2', {}, 'Your phone'),
      h('div.card', {}, h('h3', {}, 'Use it on your phone'), onPhone ? [h('p', {}, 'This phone is connected. Put the app on your home screen:'), homeScreen()]
        : S.phone.on ? [S.phone.url ? h('div.scan', {}, code(S.phone.url), h('ol', {}, h('li', {}, 'Connect your phone to the same Wi-Fi as this computer.'), h('li', {}, 'Point your phone\u2019s camera at the code and open the link. If Windows asks about access, choose Allow.'), h('li', {}, 'Put it on your home screen:', homeScreen()))) : h('p', {}, 'Waiting for Wi-Fi. A phone can\u2019t reach this computer right now.'),
          h('p.small.soft', {}, (S.startup.on ? 'This computer must be on and awake. ' : 'This computer must be on, with the app opened once since it started. ') + 'If the phone can\u2019t connect later, scan the code again.'), act('Turn off phone access', 'Turning off', () => api('phone', { on: false }))]
        : [h('p', {}, 'Your phone opens the app through this computer, on the same Wi-Fi.'), h('p.small.soft', {}, 'Only turn this on with Wi-Fi you trust, such as at home. The link between your phone and computer is not encrypted.'), act('Turn on phone access', 'Turning on', () => api('phone', { on: true }))]),
      h('h2', {}, 'Your information'),
      h('div.card', {}, h('h3', {}, 'Backups'), h('p', {}, 'Everything is kept on your computer. ' + (S.mode === 'real' ? 'Save a backup to keep a copy or move to another one.' : 'You can save a backup once you\u2019ve signed in.')),
        h('div.row', {}, S.mode === 'real' && act('Save a backup', 'Saving', async () => { download(`${S.title} backup ${new Date().toISOString().slice(0, 10)}.json`, await api('backup'), 'application/json'); return { message: 'Saved to your downloads. It has student information in it, so keep it somewhere safe.' }; }),
          choose('Load a backup', { accept: '.json', async use([f]) { if (f && confirm('Replace your school on this computer with this backup?')) await leave(await api('restore', { text: await f.text() })); } }),
          !onPhone && act('Delete everything', 'Deleting', async () => confirm('Delete everything the app has saved, including files, history and sign-ins? This can\u2019t be undone.') ? api('wipe') : null))),
      h('h2', {}, 'Agents'),
      h('div.card.row', {}, h('div.grow', {}, h('h3', {}, 'Your agents'), h('p.soft', {}, 'See what each one does, run it, or change its instructions.')), h('a.btn', { href: '#agents' }, 'Open')),
      h('div.card', {}, h('h3', {}, S.paused ? 'All agents are paused' : 'Agents are working'), h('p.soft', {}, S.paused ? 'Nothing runs by itself.' : 'They run to their schedules, even with the window closed. Keep this computer on and awake. Nothing is sent until you approve it.'), act(S.paused ? 'Start them again' : 'Pause all agents', 'Saving', () => api('pause', { paused: !S.paused }))),
      h('div.card', {}, h('h3', {}, 'What stays with you'), h('details', {}, h('summary', {}, 'Jobs the agents never do'), h('div.lines', {}, S.humanOnly.map(([a, b]) => h('div', {}, h('strong', {}, a), h('p.soft', {}, b))))))];
  },
};
async function loadIns(id) { ins = { id, ...await api('instructions', { agent: id }) }; }

/**
 * The app's own Back button: opened from a home screen, there isn't one in the browser.
 * Each step remembers its place, so Back never leaves the app or goes round in a loop.
 */
if (history.state?.n == null) history.replaceState({ n: 0 }, '');
let was = location.hash, stepAt = history.state.n;
const showBack = () => { $('#back').hidden = view()[0] === 'home'; if (view()[1] === 'timetable') weekOpen = true; };
/** Changes page without adding a step to go back through. */
const swap = to => { history.replaceState(history.state, '', '#' + to); dispatchEvent(new Event('hashchange')); };
const goBack = () => history.state?.n > 0 ? history.back() : swap('home');
addEventListener('hashchange', () => {
  if (history.state?.n == null) history.replaceState({ n: stepAt + 1, list: document.body.classList.contains('opened') ? '' : was }, '');
  stepAt = history.state.n; was = location.hash; showBack();
});
showBack();
$('#back').addEventListener('click', goBack);
// On a phone, the bar above an open draft goes back to its list.
document.addEventListener('click', e => {
  const a = e.target.closest('a.back'); if (!a) return;
  e.preventDefault(); const to = a.getAttribute('href').slice(1), from = history.state?.list?.slice(1) ?? '';
  if (from && from.split('/')[0] === to.split('/')[0]) history.back(); else swap(to);
});

/** On a phone, the tabs open from the menu button at the top. */
const menu = open => { document.body.classList.toggle('menu', open); $('#menu').setAttribute('aria-expanded', String(open)); };
$('#menu').addEventListener('click', () => menu(!document.body.classList.contains('menu')));
addEventListener('hashchange', () => menu(false));
document.addEventListener('click', e => { if (!e.target.closest('aside') || e.target.closest('nav a')) menu(false); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && document.body.classList.contains('menu')) { menu(false); $('#menu').focus(); } });

function render() {
  const [v, arg, sub] = view(), name = VIEWS[v] ? v : 'home';
  document.title = S.title; $('.brand').textContent = S.title;
  $('nav').replaceChildren(...[['home', 'Home'], ['schedule', 'Schedule', S.asks.length], ...Object.entries(AREAS).map(([k, a]) => [k, a.name, waiting(k)]), ['subjects', 'Departments'], ['history', 'History'], ['settings', 'Settings']].map(([id, t, n]) =>
    h('a', { href: '#' + id, 'aria-current': (name === 'agents' ? 'settings' : name) === id && 'page' }, icon(id), h('span', {}, t), n > 0 && h('b', {}, String(n)))));
  const wide = name === 'emails' || !!AREAS[name] && part(name, arg) !== 'new';
  document.body.classList.toggle('opened', wide && [...S.pending, ...S.done].some(i => i.id === Number(arg)));
  const note = [S.paused && 'All agents are paused.'].filter(Boolean).join(' ');
  const limit = S.limit && h('p.note', {}, 'Your ChatGPT plan, or its limit for this app, has been used up for now. ', link(USAGE, 'Manage usage'));
  $('main').replaceChildren(h('div.page' + (wide ? '.wide' : ''), {}, S.mode === 'sample' && h('p.note', {}, h('strong', {}, 'This is sample data. '), 'The school, people and emails are made up, and nothing is really sent.', S.account.preview ? [' Changes are forgotten when you close the page. ', link(GUIDE, 'Download the app')] : name !== 'home' && [' ', h('a', { href: '#home' }, 'See the setup steps')]), note && h('p.note', {}, note), limit, VIEWS[name](arg, sub)));
}
/** Whoever sets the app up does this once. School IT may have to. */
const outlookSteps = () => h('ol', {},
  h('li', {}, 'Open ', link('https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade', 'App registrations'), ' at Microsoft with a school account and choose New registration. If this is blocked, ask your school\u2019s IT team.'),
  h('li', {}, 'Type any name, choose the single tenant option, then Register.'),
  h('li', {}, 'Under Authentication, add the platform Mobile and desktop applications, with this address: ', h('code', {}, 'http://localhost/outlook/callback')),
  h('li', {}, 'Under API permissions, add the Microsoft Graph delegated permissions Mail.Read and Mail.Send. IT can approve them for you there.'),
  h('li', {}, 'On the Overview page, copy the Application (client) ID and the Directory (tenant) ID, and paste them below. No secret is needed.'));
/** One email account. Either can be linked, or both. */
const outlookCard = () => { const o = S.outlook; return [h('h4', {}, 'Outlook'), o.linked ? [h('p', {}, 'Connected. New emails are collected every 10 minutes while the app is running.'), h('div.row', {}, act('Check now', 'Checking', () => api('check')), !onPhone && act('Disconnect Outlook', 'Disconnecting', () => api('outlook/stop')))]
  : onPhone ? h('p', {}, COMPUTER)
  : [h('p', {}, 'For schools that use Microsoft 365. It reads new emails, and sends a reply only when you approve it. Your IT team may need to do the first part.'), o.ready && act('Connect Outlook', 'Opening Microsoft', () => api('outlook/start'), 'main'),
    h('details', { open: !o.ready }, h('summary', {}, o.ready ? 'Change the IDs' : 'Add the two IDs'), h('details', {}, h('summary', {}, 'How to get them (once, about 10 minutes)'), outlookSteps()),
      h('div.form', {}, field('oid', 'Application (client) ID'), field('otenant', 'Directory (tenant) ID')), act(o.ready ? 'Save and connect' : 'Connect Outlook', 'Opening Microsoft', () => api('outlook/client', { id: val('oid').trim(), tenant: val('otenant').trim() }), o.ready ? '' : 'main'))]]; };
const googleSteps = () => h('ol', {},
  h('li', {}, 'Open ', link('https://console.cloud.google.com/projectcreate', 'Google Cloud'), ' with your school account and create a project. If this is blocked, ask your school\u2019s IT team.'),
  h('li', {}, 'Turn on ', link('https://console.cloud.google.com/apis/library/gmail.googleapis.com', 'Gmail'), ', ', link('https://console.cloud.google.com/apis/library/classroom.googleapis.com', 'Classroom'), ' and ', link('https://console.cloud.google.com/apis/library/drive.googleapis.com', 'Drive'), '. Choose Enable on each page.'),
  h('li', {}, 'Open ', link('https://console.cloud.google.com/auth/overview', 'Google Auth platform'), ', choose Get started and fill in the form. For Audience choose Internal. If you can\u2019t, choose External and add your own address under Test users. Google then asks you to sign in again every 7 days.'),
  h('li', {}, 'Open ', link('https://console.cloud.google.com/auth/clients', 'Clients'), ' and choose Create client, then Desktop app, then Create.'),
  h('li', {}, 'Copy the client ID and the client secret, and paste them below.'));
const googleCard = () => { const g = S.google; return [h('h4', {}, 'Gmail'), g.linked ? [h('p', {}, 'Connected. New emails and handed-in work are collected every 10 minutes while the app is running.'), h('div.row', {}, act('Check Google now', 'Checking', () => api('check')), !onPhone && act('Disconnect', 'Disconnecting', () => api('google/stop')))]
  : onPhone ? h('p', {}, COMPUTER)
  : g.ready ? [h('p', {}, 'Sign in once to link Gmail, Google Classroom and Google Docs.'), act('Connect Google', 'Opening Google', () => api('google/start'), 'main')]
  : [h('p', {}, 'One sign-in links Gmail, Google Classroom and Google Docs. Your school\u2019s IT team may need to do the first part.'), h('details', {}, h('summary', {}, 'Add the client ID and secret'), h('details', {}, h('summary', {}, 'How to get them (once, about 10 minutes)'), googleSteps()),
    h('div.form', {}, field('gid', 'Client ID'), field('gsecret', 'Client secret', { type: 'password' })), act('Connect Google', 'Opening Google', () => api('google/client', { id: val('gid').trim(), secret: val('gsecret').trim() }), 'main'))]]; };
/** What is left to do before the app is working with the user's own school. */
function setup() {
  if (S.account.preview) return null; // the note at the top already has the download link
  const real = S.mode === 'real', steps = [
    ['Sign in with ChatGPT', 'Uses the plan you already have.', S.ai, () => chatgpt()],
    ['Connect your school email', 'Works with Outlook and Gmail. Or skip this and paste emails in.', S.google.linked || S.outlook.linked, () => real ? h('a.btn', { href: '#settings/email' }, 'Connect email') : mine('email', 'Connect email')],
    ['Add your lists', 'Students first, then staff and their timetable.', real && S.students > 0, () => real ? h('a.btn', { href: '#settings/lists' }, 'Add lists') : mine('lists', 'Add lists')],
    ['Say who\u2019s who', 'Type how your school\u2019s emails end. Then give each teacher who emails you their role.', !!(S.endings.staff || S.endings.student), () => real && h('a.btn', { href: '#settings/who' }, 'Add endings')],
  ];
  if (S.google.linked || S.outlook.linked) steps.push(['Sort your older emails', 'Recommended. It learns who people are and gives replies some background.', S.older > 0, () => h('a.btn', { href: '#emails/older' }, 'Sort them')]);
  if (steps.every(s => s[2])) return;
  return h('section.card.setup', {}, h('h3', {}, real ? 'Finish setting up' : 'Make it yours'), h('p.soft', {}, real ? 'Your own work appears as you finish these steps.' : 'Look around first if you like. The sample data is deleted when you sign in or connect your own school, and yours fills up as you follow these steps.', onPhone && ` ${COMPUTER}`),
    h('ol', {}, steps.map(([t, about, done, button], n) => h('li' + (done ? '.done' : ''), {}, h('b', { 'aria-hidden': 'true' }, done ? '\u2713' : String(n + 1)), h('div.grow', {}, h('strong', {}, t), h('p.small.soft', {}, done ? 'Done' : about)), !done && !onPhone && button()))));
}
const GUIDE = 'https://github.com/HarrisonGreener/your-job-for-you#set-it-up';
const USAGE = 'https://chatgpt.com/settings/usage';
const chatgpt = (label = 'Continue with ChatGPT', other = false) => { const b = act(label, 'Opening ChatGPT', () => api('ai/start', { other }), other ? 'plain' : 'chatgpt'); b.setAttribute('data-oai-siwc-button', ''); return b; };
/** Shown once, after the first sign-in. */
function welcome(then) {
  const d = h('dialog.card', { 'aria-labelledby': 'welcome' }, h('h2', { id: 'welcome' }, 'You\u2019re using your ChatGPT plan'), h('p', {}, 'Drafts in this app now count towards your ChatGPT plan. You can check or limit that in ', link(USAGE, 'ChatGPT settings'), '.'), then && h('p', {}, 'The sample school has been cleared. From now on you only see your own.'), h('button.main', { type: 'button', onclick: () => d.close() }, 'Got it'));
  d.addEventListener('close', () => { d.remove(); if (then) leave(then); }); document.body.append(d); d.showModal();
}
const link = (href, text) => h('a', { href, target: '_blank', rel: 'noopener' }, text);
const get = (name, which, label) => h('button.plain', { type: 'button', async onclick() { download(`${name}.csv`, '\uFEFF' + await api('files/get', { name, which }), 'text/csv'); } }, label);
let leaving = false;
async function leave(r) { leaving = true; if (!r.discard) await flush(); if (r.go) location.href = r.go; else location.reload(); await new Promise(() => {}); }
/** Redraws only when something changed, and never while someone is typing. */
async function refresh(force) {
  const fresh = await api('state'), sig = JSON.stringify(fresh);
  if (view()[0] === 'settings') [F, P] = [await api('files'), await api('people')];
  if (view()[0] === 'history') H = await api('history');
  if (view()[0] === 'person') Q = await api('person/emails', { email: decodeURIComponent(view()[1] ?? '') });
  if (view()[0] === 'emails' && view()[1] === 'older') O = await api('older', old);
  if (!force && (sig === last || /TEXTAREA|INPUT|SELECT/.test(document.activeElement?.tagName))) return;
  // Leave a half-filled form alone on background refreshes.
  if (!force && [...document.querySelectorAll('.form input:not([type=checkbox]),.form textarea')].some(x => x.value !== x.defaultValue && x.id !== 'f-title')) return;
  const y = scrollY; S = fresh; last = sig; render(); scrollTo(0, y);
}
async function go(e) {
  if (location.hash === '#main') return;
  const [v, arg] = view();
  const agent = { create: 'resources', mark: 'marking' }[v] ?? (v === 'agents' && arg);
  if (agent) { courses = await api('courses'); await loadIns(agent).catch(() => {}); }
  await refresh(true); scrollTo(0, 0);
  prefill = null; // used once
  if (e) $('main').focus({ preventScroll: true });
}
/** Opens Settings or the timetable at the part a link asked for. */
const toPlace = () => { const [v, part] = view(); if (part && (v === 'settings' || part === 'timetable')) document.getElementById(part)?.scrollIntoView(); };
addEventListener('hashchange', async () => { await go(); toPlace(); }); phone.addEventListener('change', () => S && render());

const COMPUTER = 'Do this on your computer.';
const claim = () => hold({
  lost: () => { leaving = true; stop(onPhone ? 'Can\u2019t reach your computer' : 'The app has closed', UNREACHABLE); },
  async leave() {
    leaving = true; putBack(); await flush().catch(() => {});
    stop('Open on another screen', 'You are using the app on your phone or in another window. Your work is saved.', 'Use it here');
    // The computer takes over again once the phone is put away, so the agents keep working.
    if (!onPhone) setInterval(async () => { if ((await local('free', { method: 'GET' }).catch(() => ({}))).free) location.reload(); }, 20_000);
  },
});
/** Draws the code that a phone scans. */
function code(text) {
  const rows = qr(text), s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS(s.namespaceURI, 'path');
  s.setAttribute('viewBox', `-4 -4 ${rows.length + 8} ${rows.length + 8}`); s.setAttribute('class', 'qr'); s.setAttribute('role', 'img'); s.setAttribute('aria-label', 'Code to scan with your phone');
  p.setAttribute('d', rows.map((r, y) => r.map((on, x) => on ? `M${x} ${y}h1v1h-1z` : '').join('')).join('')); s.append(p); return s;
}
const homeScreen = () => h('ul', {}, h('li', {}, h('strong', {}, 'iPhone: '), 'in Safari, tap Share, then Add to Home Screen.'), h('li', {}, h('strong', {}, 'Android: '), 'in Chrome, open the menu, then tap Add to Home screen.'));
const stop = (title, text, button = 'Try again') => $('main').replaceChildren(h('div.page', {}, h('h1', {}, title), h('p.block', {}, text), h('button.main', { type: 'button', onclick: () => location.reload() }, button)));
try {
  await claim();
 await start({ failed: () => leaving || toast('Your latest change could not be saved. This computer may be out of space.') });
 await go(); toPlace();
 const problem = S.account.problem || S.account.google.problem || S.account.outlook.problem; if (problem) toast(problem);
 if ((S.account.google.fresh || S.account.outlook.fresh) && S.mode === 'real') api(S.account.google.fresh ? 'google/ready' : 'outlook/ready').then(r => { toast(r.message); return refresh(true); }).catch(e => toast(e.message));
 if (S.account.fresh) { const r = await api('ai/ready'); if (r.reload) { leaving = true; welcome(r); await new Promise(() => {}); } if (r.first) welcome(); }
 addEventListener('pagehide', () => { if (!leaving) flush().catch(() => {}); });
 const work = () => leaving ? null : tick().then(() => refresh());
 work(); setInterval(work, 60_000); setInterval(() => { if (!leaving) refresh(); }, 5000);
} catch (e) { console.error(e); stop('The app could not open', e.message); }
