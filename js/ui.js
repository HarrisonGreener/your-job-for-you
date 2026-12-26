import { flush, routes, start } from './api.js';
import { decode, DOCUMENTS, readDocument } from './documents.js';
import { hold, local, LocalError, onPhone, UNREACHABLE } from './local.js';
import { qr } from './qr.js';
import { tick, UserError } from './runner.js';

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
  drafts: 'M6 3h9l4 4v14H6zM9 13l2 2 4-4', agents: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  history: 'M12 7v5l3 2M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18', settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4', back: 'M15 5l-7 7 7 7',
};
function icon(n) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS(s.namespaceURI, 'path');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); p.setAttribute('d', ICONS[n]); s.append(p); return s;
}
let S, H, F, last = '', timer, courses = [], ins = {};
const phone = matchMedia('(max-width:860px)');
const edits = new Map(); // unsaved changes, kept while the page refreshes
const edit = id => edits.get(id) ?? edits.set(id, {}).get(id);
const view = () => (location.hash.slice(1) || 'home').split('/');
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
function toast(t) { $('#toast').textContent = t; clearTimeout(timer); timer = setTimeout(() => $('#toast').textContent = '', Math.max(4000, t.length * 60)); }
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
const choose = (label, { accept, multiple, use }) => { const i = h('input', { type: 'file', accept, multiple, hidden: true, async onchange() { try { await use([...i.files]); } catch (e) { toast(e.message); } i.value = ''; await refresh(true); } }); return [i, h('button', { type: 'button', onclick: () => i.click() }, label)]; };
/** A text box that also takes documents: drop them on it, or choose them. */
function dropBox(id, o) {
  const box = h('textarea', { id: 'f-' + id, placeholder: o.hint, value: o.value ?? '' }), said = h('span.small.soft', { role: 'status' }, 'or drop it in the box');
  const add = async files => {
    said.textContent = 'Reading...'; const done = [], bad = [];
    for (const f of files) try { const { text, cut } = await readDocument(f); box.value = [box.value.trim(), text].filter(Boolean).join('\n\n'); done.push(f.name + (cut ? ' (only the first part, because it is very long)' : '')); } catch (e) { bad.push(e.message); }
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
  try { const r = await fn(); if (r?.reload || r?.go) return leave(r); if (r?.message) toast(r.message); } catch (x) { ok = false; toast(x.message); }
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
const queue = f => S.pending.filter(f), isMail = i => i.agent === 'inbox';
const num = b => b.value === '' ? null : Number(b.value);
/** Opens the next thing waiting in the same list. */
function next(i) {
  const all = queue(x => isMail(x) === isMail(i)), same = all.filter(x => !isMail(i) || kindOf(x) === kindOf(i)), q = same.length > 1 ? same : all, n = q[q.findIndex(x => x.id === i.id) + 1] ?? q.find(x => x.id !== i.id);
  edits.delete(i.id); location.hash = `${isMail(i) ? 'emails' : 'drafts'}${n ? '/' + n.id : ''}`;
}

/** Phones only offer the newer way of copying on encrypted pages. */
async function copy(box) { if (navigator.clipboard) return navigator.clipboard.writeText(box.value); box.focus(); box.select(); if (!document.execCommand('copy')) throw new Error('Could not copy. Select the reply and copy it yourself.'); }

/** One thing to do, with a tick box and, where it helps, a button that starts the job. */
function todo(t, showAbout) {
  return h('div.todo', {}, h('label', {}, h('input', { type: 'checkbox', async onchange(e) { try { await api('todo', { id: t.id, done: e.target.checked }); toast('Done.'); } catch (x) { toast(x.message); } setTimeout(() => refresh(true), 350); } }),
    h('span', {}, t.text, showAbout && t.about && h('small', {}, t.about))),
    t.button === 'create_work' && h('a.btn', { href: '#create', onclick: () => prefill = { topic: t.topic, notes: t.text } }, 'Create it'));
}
const todosFor = i => S.todos.filter(t => t.item === i.id);

function detail(i) {
  const m = i.meta, e = edit(i.id), email = i.action === 'send_email', ack = i.action === 'acknowledge', marking = i.action === 'record_mark', copies = S.mode === 'real' && !S.google.linked;
  const draft = h('textarea.draft', { id: `d${i.id}`, value: e.draft ?? i.draft, oninput: x => e.draft = x.target.value });
  const total = h('span'), boxes = (m.marks ?? []).map((x, n) => h('input', { type: 'number', inputmode: 'numeric', min: 0, max: x.max, 'aria-label': `${x.name} mark`, value: (e.marks ?? m.marks.map(y => y.mark))[n], oninput() { e.marks = boxes.map(num); sum(); } }));
  const sum = () => total.textContent = m.marks ? `${boxes.reduce((a, b) => a + Number(b.value), 0)} out of ${m.marks.reduce((a, x) => a + x.max, 0)}` : '';
  sum();
  const rubric = m.rubric?.length && (e.rubric ??= m.rubric.map(c => ({ ...c })));
  const worth = h('span'), addUp = () => worth.textContent = `${rubric.reduce((a, c) => a + (c.max || 0), 0)} marks`;
  if (rubric) addUp();
  const go = act(ack ? 'I have dealt with this' : email ? copies ? 'Copy reply' : 'Send reply' : marking ? 'Approve marks' : 'Approve and save', email && !copies ? 'Sending' : 'Saving', async () => {
    if (email && copies) await copy(draft);
    const r = await api('approve', { id: i.id, draft: ack ? undefined : draft.value, marks: m.marks && boxes.map(num), readWhole: e.read, teacherNotes: e.notes, rubric: rubric || undefined });
    next(i); return r;
  }, 'main');
  const note = h('input', { type: 'text', id: `n${i.id}`, placeholder: 'For example: make it shorter', value: e.note ?? '', oninput: x => e.note = x.target.value });
  return h('article.item', {},
    h('div.row.tags', {}, i.priority === 'urgent' && h('span.tag.red', {}, 'Urgent'), m.coursework && h('span.tag.gold', {}, 'Coursework'), h('span.tag', {}, m.category || agentName(i.agent))),
    h('h2', {}, i.title), h('p.soft', {}, dates(i.summary)),
    i.status === 'failed' && h('ul.warn.red', {}, h('li', {}, i.result)),
    m.warnings?.length > 0 && h('ul.warn' + (i.priority === 'urgent' && ack ? '.red' : ''), {}, m.warnings.map(w => h('li', {}, w))),
    todosFor(i).length > 0 && h('div.todos', {}, h('h4', {}, 'What you need to do'), todosFor(i).map(t => todo(t))),
    h('details', { open: ack || !email || !phone.matches }, h('summary', {}, email || ack ? 'Their message' : marking ? 'The student\u2019s work' : 'What this is based on'), h('div.text', { tabindex: 0 }, i.source)),
    !ack && [
      m.marks && [h('h4', {}, 'Marks: ', total), h('p.small.soft', {}, m.criteria), m.marks.map((x, n) => h('div.mark', {}, h('div', {}, boxes[n], ` / ${x.max}`), h('div', {}, h('strong', {}, `${x.code} ${x.name}`), h('p', {}, x.reason), x.evidence && h('p.small.soft', {}, `\u201c${x.evidence}\u201d`))))],
      h('div.block', {}, h('label', { for: `d${i.id}` }, email ? 'Your reply' : marking ? 'Feedback to the student' : 'Draft'), email && h('p.small.soft', {}, `To ${m.to}`), draft),
      rubric && h('details', { open: true }, h('summary', {}, h('span', {}, 'Marking rubric, ', worth)), h('p.small.soft', {}, 'The marking agent follows this when the work is handed in.'),
        rubric.map(c => h('div.mark', {}, h('div', {}, h('input', { type: 'number', inputmode: 'numeric', min: 1, max: 100, value: c.max, 'aria-label': `Marks for ${c.name}`, oninput: x => { c.max = Number(x.target.value); addUp(); } }), ' marks'),
          h('div', {}, h('input', { type: 'text', value: c.name, 'aria-label': 'What is being marked', oninput: x => c.name = x.target.value }), h('textarea', { value: c.bands, 'aria-label': `How to award marks for ${c.name}`, oninput: x => c.bands = x.target.value }))))),
      m.teacher_notes && h('details', { open: e.notes != null }, h('summary', {}, 'Teacher notes and answers'), h('p.small.soft', {}, 'Saved separately from the student version.'), h('textarea', { 'aria-label': 'Teacher notes', value: e.notes ?? m.teacher_notes, oninput: x => e.notes = x.target.value })),
      m.sources?.length > 0 && h('details', {}, h('summary', {}, `Where the facts came from (${m.sources.length})`), h('ul', {}, m.sources.map(c => h('li', {}, `${c.claim}. `, h('span.soft', {}, `${c.label}: \u201c${c.quote}\u201d`), !c.found && h('strong', {}, ' Not found in the original.'))))),
      i.status === 'pending' && h('details', { open: e.note != null }, h('summary', {}, 'Ask for a rewrite'), h('label', { for: `n${i.id}` }, 'What should change?'), h('div.row', {}, h('div.grow', {}, note),
        act('Rewrite', 'Rewriting', async () => { const r = await api('revise', { id: i.id, note: note.value, draft: draft.value }); edits.delete(i.id); return r; })))],
    m.coursework && h('label.check', {}, h('input', { type: 'checkbox', checked: !!e.read, onchange: x => e.read = x.target.checked }), 'I have read the whole piece, and these marks are my own judgement.'),
    h('div.end'),
    h('div.actions', {}, go,
      !ack && act('Reject', 'Rejecting', async () => { const r = await api('reject', { id: i.id, note: e.note }); next(i); return r; }),
      h('span.small.soft', {}, i.written_by, m.checked && m.checked !== 'example' ? `. ${m.checked}.` : '')));
}
const listItem = (i, on, plain) => h('a' + (on ? '.on' : ''), { href: `#${isMail(i) ? 'emails' : 'drafts'}/${i.id}`, 'aria-current': on && 'true' }, h('div.row', {}, h('strong.grow', {}, i.title), !plain && i.priority === 'urgent' && h('span.tag.red', {}, 'Urgent')), h('p', {}, dates(i.summary)));
/** A list beside the open item. On a phone it is one or the other. */
function inbox(q, id, { title, intro, empty, button, tabs, back }) {
  const open = q.find(i => i.id === Number(id)), shown = open ?? (phone.matches ? null : q[0]);
  return [h('div.listhead', {}, h('div.row', {}, h('h1.grow', {}, title), button), h('p.soft', {}, intro), tabs),
    q.length ? [open && h('a.back', { href: back ?? '#' + view()[0] }, icon('back'), title), h('div.split' + (open ? '.open' : ''), {}, h('div.list', {}, q.map(i => listItem(i, i === shown))), shown && detail(shown))] : h('div.card.block', {}, empty)];
}
const field = (id, label, o = {}) => h('div' + (o.wide ? '.wide-field' : ''), {}, h('label', { for: 'f-' + id }, label),
  o.options ? h('select', { id: 'f-' + id }, o.options.map(x => h('option', { value: x.value ?? x }, x.label ?? x))) : o.area ? dropBox(id, o) : h('input', { id: 'f-' + id, type: o.type ?? 'text', placeholder: o.hint, value: o.value ?? '', maxlength: o.max, autocomplete: 'off' }));
const val = id => $('#f-' + id)?.value ?? '';
const FORMS = {
  email: () => ({ title: 'Paste an email', button: 'Draft a reply', fields: [field('from', 'Who is it from?', { options: [{ value: 'parent', label: 'A parent' }, { value: 'student', label: 'A student' }, { value: 'staff', label: 'A colleague' }, { value: 'other', label: 'Someone else' }] }), field('from_name', 'Their name'), field('from_email', 'Their email address', { type: 'email' }), field('subject', 'Subject', { wide: true }), field('text', 'Email', { area: true, wide: true })], data: () => ({ from: val('from'), from_name: val('from_name'), from_email: val('from_email'), subject: val('subject'), text: val('text') }) }),
  work: () => ({ title: 'Paste a piece of work', button: 'Mark this', fields: [field('student', 'Student'), field('class', 'Class'), field('course', 'Mark against', { options: courses }), field('piece', 'Task or question', { wide: true, hint: 'Leave empty if the work has its own rubric' }), field('text', 'Student\u2019s work', { area: true, wide: true }), h('label.check.wide-field', {}, h('input', { type: 'checkbox', id: 'f-coursework' }), 'This is coursework that counts towards the final grade')], data: () => ({ student: val('student'), class: val('class'), course: val('course'), rubric: /^r\d+$/.test(val('course')) ? Number(val('course').slice(1)) : undefined, piece: val('piece'), text: val('text'), coursework: $('#f-coursework').checked }) }),
  request: () => ({ title: 'What do you need?', button: 'Write it', fields: [field('type', 'Type', { options: ['Worksheet', 'Homework', 'Essay questions', 'Reading task', 'Quiz', 'Practice paper', 'Revision guide'] }), field('course', 'Year and course', { hint: 'Year 10 GCSE English Literature' }), field('topic', 'Topic or text', { wide: true, hint: 'Power and conflict in Macbeth', value: prefill?.topic }), field('curriculum', 'Curriculum to follow (optional)', { area: true, wide: true, hint: 'Paste the part of the syllabus this should cover, or add the document' }), field('notes', 'Anything else (optional)', { area: true, wide: true, hint: 'Length, ability range, skills to practise, or an example to follow', value: prefill?.notes })], data: () => ({ type: val('type'), course: val('course'), topic: val('topic'), curriculum: val('curriculum'), notes: val('notes') }) }),
};
const GROUPS = [['Every day', ['resources', 'inbox', 'marking', 'reteach', 'cover']], ['Students', ['progress', 'reports', 'moderation', 'exams']], ['Planning', ['curriculum', 'results', 'enrichment', 'briefing']], ['Running the department', ['quality', 'budget']]];
const agentCard = a => { const n = queue(i => i.agent === a.id).length; return h('a.agent', { href: `#agents/${a.id}` }, h('div.row', {}, h('h3.grow', {}, a.name), n > 0 && h('span.tag', {}, `${n} waiting`), !a.enabled && h('span.tag.gold', {}, 'Off')), h('p', {}, a.does)); };

/** The box for reading and changing instructions. */
function editor(id) {
  const box = h('textarea', { id: 'ins', value: ins.draft ?? ins.text ?? '', oninput: e => ins.draft = e.target.value });
  return [h('label', { for: 'ins' }, 'What this agent is told to do'), box,
          h('div.row.block', {}, act('Save instructions', 'Saving', async () => { const r = await api('instructions/save', { agent: id, text: box.value }); await loadIns(id); return r; }, 'main'), ins.custom && act('Restore original', 'Restoring', async () => { const r = await api('instructions/save', { agent: id }); await loadIns(id); return r; }))];
}

const VIEWS = {
  home() {
    const urgent = queue(i => i.priority === 'urgent'), mail = queue(isMail).length, rest = S.pending.length - mail;
    const add = h('input', { id: 'new-todo', type: 'text', placeholder: 'Add your own', 'aria-label': 'Add your own to-do', onkeydown: e => { if (e.key === 'Enter' && e.target.value.trim()) save.click(); } });
    const save = act('Add', 'Adding', async () => { const r = await api('todo', { text: add.value }); return r; });
    const tile = (href, i, t, sub, n) => h('a', { href }, icon(i), h('strong', {}, t), h('span', {}, sub), n > 0 && h('b', {}, String(n)));
    return [h('h1', {}, 'What do you need to do?'), S.mode === 'sample' && setup(),
      h('div.big', {}, tile('#create', 'create', 'Create work', 'Worksheets, homework, quizzes'), tile('#emails', 'emails', 'Read emails', 'Replies are already written', mail),
        tile('#mark', 'mark', 'Mark work', 'Get marks and feedback'), tile('#drafts', 'drafts', 'Check drafts', 'Marking, plans and reports', rest)),
      h('div.cols' + (urgent.length ? '' : '.one'), {}, urgent.length > 0 && h('section', {}, h('h2', {}, 'Urgent'), h('div.list', {}, urgent.slice(0, 3).map(i => listItem(i, false, true))), urgent.length > 3 && h('p.small.block', {}, h('a', { href: '#drafts' }, `${urgent.length - 3} more in your drafts`))),
      h('section', {}, h('h2', {}, 'Your to-do list'), h('div.card.todos', {}, S.todos.length ? S.todos.map(x => todo(x, true)) : h('p.soft', {}, 'Nothing to do. Requests from your emails appear here.'), h('div.row.add', {}, h('div.grow', {}, add), save)))),
      S.mode === 'real' && setup(),
      h('p.block', {}, h('a', { href: '#history' }, 'See everything you have approved'))];
  },
  emails(arg) {
    const mail = queue(isMail), open = mail.find(i => i.id === Number(arg));
    const kind = open ? kindOf(open) : KINDS.some(k => k[0] === arg) ? arg : KINDS.find(k => mail.some(i => kindOf(i) === k[0]))?.[0] ?? 'parent';
    return inbox(mail.filter(i => kindOf(i) === kind), arg, { title: 'Emails', back: '#emails/' + kind,
      tabs: h('div.tabs', { role: 'group', 'aria-label': 'Who the email is from' }, KINDS.map(([k, t]) => { const n = mail.filter(i => kindOf(i) === k).length; return (k !== 'other' || n > 0 || kind === k) && h('a' + (k === kind ? '.on' : ''), { href: '#emails/' + k, 'aria-current': k === kind && 'true' }, t, n > 0 && h('b', {}, String(n))); })), intro: ['Read the reply, change anything you like, then send. ', h('a', { href: '#agents/inbox' }, 'Paste an email')], empty: 'No emails waiting. New ones appear here with a reply already written.', button: act('Check now', 'Checking', () => api('check')) });
  },
  drafts: id => inbox(queue(i => !isMail(i)), id, { title: 'Drafts', intro: 'Nothing is saved until you approve it.', empty: 'Nothing waiting for you.' }),
  create: () => VIEWS.agents('resources', { title: 'Create work', intro: 'Say what you need. You get the work, a marking rubric and teacher notes to check.' }),
  mark: () => VIEWS.agents('marking', { title: 'Mark work', intro: 'Paste a piece of work. You get suggested marks and feedback to check.' }),
  /** One agent, or all of them. `simple` is the everyday page, without the schedule and instructions. */
  agents(id, simple) {
    const a = S.agents.find(x => x.id === id);
    if (id === 'shared') return [h('p', {}, h('a', { href: '#agents' }, 'All agents')), h('h1', {}, 'Rules they all follow'), h('p.soft', {}, 'Every agent gets these before its own instructions.'), h('div.card.block', {}, editor(id))];
    if (!a) return [h('p', {}, h('a', { href: '#settings' }, 'Back to Settings')), h('h1', {}, 'Agents'), h('p.soft', {}, 'Each one does a different part of the job. Open one to use it or change how it works. ', h('a', { href: '#agents/shared' }, 'Rules they all follow')), GROUPS.map(([t, ids]) => [h('h2', {}, t), h('div.agents', {}, ids.map(x => agentCard(S.agents.find(y => y.id === x))))])];
    const F = a.input && FORMS[a.input](), mine = queue(i => i.agent === id);
    return [!simple && h('p', {}, h('a', { href: '#agents' }, 'All agents')), h('h1', {}, simple?.title ?? a.name), h('p.soft', {}, simple?.intro ?? a.does),
      a.blocked && h('ul.warn', {}, h('li', {}, a.blocked)),
      h('div.card.block', {}, F ? [h('h3', {}, F.title), h('div.form', {}, F.fields)] : [h('h3', {}, 'Do it now'), h('p.soft', {}, 'It looks at your school files and writes a new draft.')],
        F ? act(F.button, 'Working on it', async () => { const r = await api('add', { kind: a.input, ...F.data() }); for (const x of document.querySelectorAll('.form input:not([type=checkbox]),.form textarea')) x.value = ''; return r; }, 'main') : act('Run now', 'Working on it', () => api('run', { agent: id }), 'main')),
      mine.length > 0 && [h('h2', {}, 'Waiting for you'), h('div.list', {}, mine.map(i => listItem(i)))],
      simple ? h('p.block.small', {}, h('a', { href: `#agents/${id}` }, 'Change how this works')) : [h('h2', {}, 'How it works'), h('div.card', {}, h('p', {}, `${often(a)}. Last worked ${when(a.last_run)}${a.last_result && a.last_result !== '0 new' ? ` (${a.last_result})` : ''}.`),
        h('label.check', {}, h('input', { type: 'checkbox', checked: !!a.enabled, onchange: async e => { await api('agent', { agent: id, enabled: e.target.checked }); refresh(true); } }), 'Work automatically'),
        h('details', { open: ins.draft != null }, h('summary', {}, 'Change its instructions'), editor(id)))]];
  },
  history: () => [h('div.row', {}, h('h1.grow', {}, 'History'), h('button', { type: 'button', async onclick() { download('markbook.csv', await api('marks'), 'text/csv'); } }, 'Download marks')), h('p.soft', {}, 'Everything you have approved or rejected.'),
    h('div.card.lines.block', {}, H.items.length ? H.items.map(i => h('div', {}, h('div.row', {}, h('strong.grow', {}, i.title), h('span.tag' + (i.status === 'done' ? '' : '.gold'), {}, i.status === 'done' ? 'Approved' : 'Rejected')), h('p.small.soft', {}, `${agentName(i.agent)}, ${when(i.decided)}. ${i.result}`), i.draft && h('details', {}, h('summary', {}, 'Read it'), h('div.text', {}, i.draft)), i.meta.docs?.length > 0 && h('div.row.links', {}, i.meta.docs.map(d => d.link ? link(d.link, d.title) : h('button.plain', { type: 'button', onclick: () => download(`${d.title}.txt`, d.text) }, `Download ${d.title}`))))) : 'Nothing yet.'),
    h('details', {}, h('summary', {}, 'Full activity log'), h('div.lines', {}, H.log.map(l => h('div.small', {}, h('strong', {}, l.event), ` ${agentName(l.agent)} ${when(l.at)}`, h('p.soft', {}, l.detail)))))],
  settings() {
    const g = S.google, now = document.documentElement.dataset.theme ?? 'auto';
    return [h('h1', {}, 'Settings'),
      h('h2', {}, 'Look'),
      h('div.card', {}, h('h3', { id: 'theme' }, 'Colours'), h('div.pick', { role: 'radiogroup', 'aria-labelledby': 'theme' }, [['auto', 'Automatic'], ['light', 'Light'], ['dark', 'Dark']].map(([v, t]) => h('label', {}, h('input', { type: 'radio', name: 'theme', value: v, checked: now === v, onchange() {
        if (v === 'auto') { localStorage.removeItem('your-job-theme'); delete document.documentElement.dataset.theme; } else { localStorage.setItem('your-job-theme', v); document.documentElement.dataset.theme = v; }
      } }), h('span', {}, t))))),
      h('div.card', {}, h('h3', {}, 'Name at the top'), h('div.form', {}, field('title', 'Shown on every page', { value: S.title, max: 40, hint: 'Your Job For You' })), act('Save name', 'Saving', () => api('title', { title: val('title') }))),
      h('h2', {}, 'Connections'),
      h('div.card', {}, h('h3', {}, 'ChatGPT'), S.ai ? [h('p', {}, h('strong', {}, 'Using ChatGPT plan'), S.account.email && ` as ${S.account.email}`, '. ', link(USAGE, 'Manage usage')),
          S.account.models.length > 0 && h('div.form', {}, h('div', {}, h('label', { for: 'f-model' }, 'Model'), h('select', { id: 'f-model', async onchange(e) { e.target.blur(); try { toast((await api('ai/model', { id: e.target.value })).message); } catch (x) { toast(x.message); } await refresh(true); } }, S.account.models.map(m => h('option', { value: m.id, selected: m.id === S.account.model?.id }, m.name))), h('p.small.soft', {}, 'The lightest model is chosen for you. Bigger ones use up your plan faster.'))),
          !onPhone && h('div.row', {}, h('a.btn', { href: 'check.html', target: '_blank' }, 'Test how good it is'), act('Sign out', 'Signing out', () => api('ai/stop')))]
        : [h('p', {}, 'Use the ChatGPT plan you already have. It works with Go, Plus, Pro and Business, and there is no extra charge from this app.'), onPhone ? h('p.soft', {}, COMPUTER) : h('p.small.soft', {}, 'You sign in on ChatGPT\u2019s own page. The app can\u2019t see your password or your chats.'),
          !onPhone && h('div.row', {}, chatgpt(), S.account.email && chatgpt('Use a different account', true))]),
      h('div.card', {}, h('h3', {}, 'Your school'), S.mode === 'sample'
        ? [h('p', {}, 'You are using a made-up school. Switch when you are ready to add your own students and emails. You can come back to it.'), act('Set up my school', 'Opening', () => api('school', { mode: 'real' }), 'main')]
        : [h('p', {}, S.students ? `Your files have ${plural(S.students, 'student')}.` : 'Add your student list first. Everything else can wait.'),
          h('div.row', {}, choose('Add files', { accept: DOCUMENTS, multiple: true, async use(fs) { const said = []; for (const f of fs) try { const doc = /\.(docx|pdf|pptx)$/i.test(f.name); said.push(...(await api('files/add', { files: [{ name: doc ? f.name.replace(/\.\w+$/, '.txt') : f.name, text: doc ? (await readDocument(f)).text : decode(await f.arrayBuffer()) }] })).map(x => x.text)); } catch (e) { said.push(e.message); } toast(said.join(' ')); } }), act('Back to the made-up school', 'Opening', () => api('school', { mode: 'sample' }))),
          h('details', { open: !S.students }, h('summary', {}, 'Your files'), h('p.small.soft', {}, 'Download a blank file, fill it in with Google Sheets or Excel, save it as CSV, then choose Add files.'),
            h('div.lines', {}, F.sheets.map(f => h('div', {}, h('strong', {}, f.name.replace(/^./, x => x.toUpperCase())), f.rows != null && h('span.tag', {}, plural(f.rows, 'row')), h('p.small.soft', {}, f.about),
              h('div.row.links', {}, f.rows != null && get(f.name, 'mine', 'Download yours'), get(f.name, 'blank', 'Blank'), get(f.name, 'example', 'Example')))),
              h('div', {}, h('strong', {}, 'Handbook, policies and syllabus'), h('p.small.soft', {}, 'Add these as Word, PDF or text files. Agents quote from them. A file called voice.txt says how you like emails to sound.'),
                F.texts.map(x => h('div.row', {}, h('span.grow', {}, x.name), act('Remove', 'Removing', () => api('files/remove', { key: x.key }))))))) ]),
      h('div.card', {}, h('h3', {}, 'Gmail, Google Classroom and Google Docs'), S.mode === 'sample' ? h('p', {}, 'Set up your school first. Google stays off while you use the made-up school.')
        : g.linked ? [h('p', {}, 'Connected. New emails and handed-in work are collected every 10 minutes while the app is open.'), h('div.row', {}, act('Check Google now', 'Checking', () => api('check')), !onPhone && act('Disconnect', 'Disconnecting', () => api('google/stop')))]
        : onPhone ? h('p', {}, COMPUTER)
        : g.ready ? [h('p', {}, 'Sign in once to link all three.'), act('Connect Google', 'Opening Google', () => api('google/start'), 'main')]
        : [h('p', {}, 'One sign-in links all three.'), h('details', {}, h('summary', {}, 'How to get a client ID (once, about 10 minutes)'), googleSteps()),
          h('div.form', {}, field('gid', 'Client ID'), field('gsecret', 'Client secret', { type: 'password' })), act('Connect Google', 'Opening Google', () => api('google/client', { id: val('gid').trim(), secret: val('gsecret').trim() }), 'main')]),
      h('h2', {}, 'Your phone'),
      h('div.card', {}, h('h3', {}, 'Use it on your phone'), onPhone ? [h('p', {}, 'This phone is connected. Put the app on your home screen:'), homeScreen()]
        : S.phone.on ? [S.phone.url ? h('div.scan', {}, code(S.phone.url), h('ol', {}, h('li', {}, 'Connect your phone to the same Wi-Fi as this computer.'), h('li', {}, 'Point your phone\u2019s camera at the code and open the link. If Windows asks about access, choose Allow.'), h('li', {}, 'Put it on your home screen:', homeScreen()))) : h('p', {}, 'Waiting for Wi-Fi. A phone can\u2019t reach this computer right now.'),
          h('p.small.soft', {}, 'This computer must be on, with the app opened once since it started. If the phone can\u2019t connect later, scan the code again.'), act('Turn off phone access', 'Turning off', () => api('phone', { on: false }))]
        : [h('p', {}, 'Your phone opens the app through this computer, on the same Wi-Fi.'), h('p.small.soft', {}, 'Only turn this on with Wi-Fi you trust, such as at home. The link between your phone and computer is not encrypted.'), act('Turn on phone access', 'Turning on', () => api('phone', { on: true }))]),
      h('h2', {}, 'Your information'),
      h('div.card', {}, h('h3', {}, 'Backups'), h('p', {}, 'Everything is kept on your computer. Save a backup to keep a copy or move to another one.'),
        h('div.row', {}, S.mode === 'real' && act('Save a backup', 'Saving', async () => { download(`${S.title} backup ${new Date().toISOString().slice(0, 10)}.json`, await api('backup'), 'application/json'); return { message: 'Saved to your downloads. It has student information in it, so keep it somewhere safe.' }; }),
          choose('Load a backup', { accept: '.json', async use([f]) { if (f && confirm('Replace your school on this computer with this backup?')) await leave(await api('restore', { text: await f.text() })); } }),
          !onPhone && act('Delete everything', 'Deleting', async () => confirm('Delete everything the app has saved, including files, history and sign-ins? This can\u2019t be undone.') ? api('wipe') : null))),
      h('h2', {}, 'Agents'),
      h('div.card.row', {}, h('div.grow', {}, h('h3', {}, 'Your agents'), h('p.soft', {}, 'See what each one does, run it, or change its instructions.')), h('a.btn', { href: '#agents' }, 'Open')),
      h('div.card', {}, h('h3', {}, S.paused ? 'All agents are paused' : 'Agents are working'), h('p.soft', {}, S.paused ? 'Nothing runs by itself.' : 'They run to their schedules while this app is open.'), act(S.paused ? 'Start them again' : 'Pause all agents', 'Saving', () => api('pause', { paused: !S.paused }))),
      h('div.card', {}, h('h3', {}, 'What stays with you'), h('details', {}, h('summary', {}, 'Jobs the agents never do'), h('div.lines', {}, S.humanOnly.map(([a, b]) => h('div', {}, h('strong', {}, a), h('p.soft', {}, b))))))];
  },
};
async function loadIns(id) { ins = { id, ...await api('instructions', { agent: id }) }; }

function render() {
  const [v, arg] = view(), mail = queue(isMail).length, name = VIEWS[v] ? v : 'home';
  document.title = S.title; $('.brand').textContent = S.title;
  $('nav').replaceChildren(...[['home', 'Home'], ['emails', 'Emails', mail], ['create', 'Create work'], ['mark', 'Mark work'], ['drafts', 'Drafts', S.pending.length - mail], ['history', 'History'], ['settings', 'Settings']].map(([id, t, n]) =>
    h('a' + (id === 'history' ? '.desk' : ''), { href: '#' + id, 'aria-current': (name === 'agents' ? 'settings' : name) === id && 'page' }, icon(id), h('span', {}, t.split(' ')[0], t.includes(' ') && h('span.desk', {}, ' work')), n > 0 && h('b', {}, String(n)))));
  const wide = name === 'emails' || name === 'drafts';
  document.body.classList.toggle('opened', wide && S.pending.some(i => i.id === Number(arg)));
  const note = [S.paused && 'All agents are paused.'].filter(Boolean).join(' ');
  const limit = S.limit && h('p.note', {}, 'Your ChatGPT plan, or its limit for this app, has been used up for now. ', link(USAGE, 'Manage usage'));
  $('main').replaceChildren(h('div.page' + (wide ? '.wide' : ''), {}, S.mode === 'sample' && h('p.note', {}, h('strong', {}, 'This is sample data. '), 'The school, people and emails are made up, and nothing is really sent.', name !== 'home' && [' ', h('a', { href: '#home' }, 'See the setup steps')]), note && h('p.note', {}, note), limit, VIEWS[name](arg)));
}
/** Whoever sets the app up does this once. School IT may have to. */
const googleSteps = () => h('ol', {},
  h('li', {}, 'Open ', link('https://console.cloud.google.com/projectcreate', 'Google Cloud'), ' with your school account and create a project. If this is blocked, ask your school\u2019s IT team.'),
  h('li', {}, 'Turn on ', link('https://console.cloud.google.com/apis/library/gmail.googleapis.com', 'Gmail'), ', ', link('https://console.cloud.google.com/apis/library/classroom.googleapis.com', 'Classroom'), ' and ', link('https://console.cloud.google.com/apis/library/drive.googleapis.com', 'Drive'), '. Choose Enable on each page.'),
  h('li', {}, 'Open ', link('https://console.cloud.google.com/auth/overview', 'Google Auth platform'), ', choose Get started and fill in the form. For Audience choose Internal. If you can\u2019t, choose External and add your own address under Test users. Google then asks you to sign in again every 7 days.'),
  h('li', {}, 'Open ', link('https://console.cloud.google.com/auth/clients', 'Clients'), ' and choose Create client, then Desktop app, then Create.'),
  h('li', {}, 'Copy the client ID and the client secret, and paste them below.'));
/** What is left to do before the app is working with the user's own school. */
function setup() {
  const real = S.mode === 'real', steps = [
    ['Sign in with ChatGPT', 'Uses the plan you already have.', S.ai, () => chatgpt()],
    ['Add your school', 'Your student list first. Everything else can wait.', real && S.students > 0, () => real ? h('a.btn', { href: '#settings' }, 'Add files') : act('Set up my school', 'Opening', () => api('school', { mode: 'real' }))],
    ['Link your email', 'Gmail, Classroom and Docs. Or skip this and paste emails in.', S.google.linked, () => real && h('a.btn', { href: '#settings' }, 'Link Google')],
  ];
  if (steps.every(s => s[2])) return;
  return h('section.card.setup', {}, h('h3', {}, real ? 'Finish setting up' : 'Make it yours'), h('p.soft', {}, real ? 'Your own work appears as you finish these steps.' : 'Look around first if you like. The sample data goes away when you set up your own school, and yours fills up as you follow these steps.', onPhone && ` ${COMPUTER}`),
    h('ol', {}, steps.map(([t, about, done, button], n) => h('li' + (done ? '.done' : ''), {}, h('b', { 'aria-hidden': 'true' }, done ? '\u2713' : String(n + 1)), h('div.grow', {}, h('strong', {}, t), h('p.small.soft', {}, done ? 'Done' : about)), !done && !onPhone && button()))));
}
const USAGE = 'https://chatgpt.com/settings/usage';
const chatgpt = (label = 'Continue with ChatGPT', other = false) => { const b = act(label, 'Opening ChatGPT', () => api('ai/start', { other }), other ? 'plain' : 'chatgpt'); b.setAttribute('data-oai-siwc-button', ''); return b; };
/** Shown once, after the first sign-in. */
function welcome() {
  const d = h('dialog.card', { 'aria-labelledby': 'welcome' }, h('h2', { id: 'welcome' }, 'You\u2019re using your ChatGPT plan'), h('p', {}, 'Drafts in this app now count towards your ChatGPT plan. You can check or limit that in ', link(USAGE, 'ChatGPT settings'), '.'), h('button.main', { type: 'button', onclick: () => d.close() }, 'Got it'));
  d.addEventListener('close', () => d.remove()); document.body.append(d); d.showModal();
}
const link = (href, text) => h('a', { href, target: '_blank', rel: 'noopener' }, text);
const get = (name, which, label) => h('button.plain', { type: 'button', async onclick() { download(`${name}.csv`, '\uFEFF' + await api('files/get', { name, which }), 'text/csv'); } }, label);
let leaving = false;
async function leave(r) { leaving = true; if (!r.discard) await flush(); if (r.go) location.href = r.go; else location.reload(); await new Promise(() => {}); }
/** Redraws only when something changed, and never while someone is typing. */
async function refresh(force) {
  const fresh = await api('state'), sig = JSON.stringify(fresh);
  if (view()[0] === 'settings') F = await api('files');
  if (view()[0] === 'history') H = await api('history');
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
addEventListener('hashchange', go); phone.addEventListener('change', () => S && render());

const COMPUTER = 'Do this on your computer.';
const claim = () => hold({
  lost: () => { leaving = true; stop(onPhone ? 'Can\u2019t reach your computer' : 'The app has closed', UNREACHABLE); },
  async leave() {
    leaving = true; await flush().catch(() => {});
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
 await go();
 const problem = S.account.problem || S.account.google.problem; if (problem) toast(problem);
 if (S.account.google.fresh && S.mode === 'real') api('google/ready').then(r => { toast(r.message); return refresh(true); }).catch(e => toast(e.message));
 if (S.account.fresh && (await api('ai/ready')).first) welcome();
 addEventListener('pagehide', () => { if (!leaving) flush().catch(() => {}); });
 const work = () => leaving ? null : tick().then(() => refresh());
 work(); setInterval(work, 60_000); setInterval(() => { if (!leaving) refresh(); }, 5000);
} catch (e) { console.error(e); stop('The app could not open', e.message); }
