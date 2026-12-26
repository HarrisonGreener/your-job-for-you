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
let S, H, last = '', timer, courses = [], ins = {};
const phone = matchMedia('(max-width:860px)');
const edits = new Map(); // unsaved changes, kept while the page refreshes
const edit = id => edits.get(id) ?? edits.set(id, {}).get(id);
const view = () => (location.hash.slice(1) || 'home').split('/');
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
function toast(t) { $('#toast').textContent = t; clearTimeout(timer); timer = setTimeout(() => $('#toast').textContent = '', Math.max(4000, t.length * 60)); }
async function api(path, body) {
  const r = await fetch('/api/' + path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {});
  const j = await r.json(); if (!r.ok) throw new Error(j.error); return j;
}
/** Runs a button's action once, showing that it is working. */
const act = (label, busy, fn, cls = '') => h('button' + (cls && '.' + cls), { type: 'button', async onclick(e) {
  const b = e.currentTarget; b.disabled = true; b.textContent = busy; let ok = true;
  try { const r = await fn(); if (r?.message) toast(r.message); } catch (x) { ok = false; toast(x.message); }
  b.disabled = false; b.textContent = label;
  // After a problem, keep a filled-in form exactly as it was.
  if (ok || !b.closest('.card')?.querySelector('.form')) await refresh(true);
} }, label);
const when = t => t ? new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: S.tz }) : 'not yet';
/** Shows 2026-12-27 as 27 Dec. */
const dates = t => (t ?? '').replace(/\b\d{4}-\d\d-\d\d\b/g, d => Number.isNaN(Date.parse(d)) ? d : new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }));
const often = a => a.every === 'poll' ? 'Checks every 10 minutes' : a.every === 'day' ? `Works every day at ${a.at}` : `Works every ${{ Mon: 'Monday', Tue: 'Tuesday', Wed: 'Wednesday', Thu: 'Thursday', Fri: 'Friday' }[a.every.slice(0, 3)]} at ${a.every.slice(4)}`;
const agentName = id => S.agents.find(a => a.id === id)?.name ?? '';
const KINDS = [['parent', 'Parents'], ['student', 'Students'], ['staff', 'Staff']], kindOf = i => i.meta.from ?? 'parent';
let prefill = null; // carries a request from an email into the create form
const queue = f => S.pending.filter(f), isMail = i => i.agent === 'inbox';
const num = b => b.value === '' ? null : Number(b.value);
/** Opens the next thing waiting in the same list. */
function next(i) {
  const all = queue(x => isMail(x) === isMail(i)), same = all.filter(x => !isMail(i) || kindOf(x) === kindOf(i)), q = same.length > 1 ? same : all, n = q[q.findIndex(x => x.id === i.id) + 1] ?? q.find(x => x.id !== i.id);
  edits.delete(i.id); location.hash = `${isMail(i) ? 'emails' : 'drafts'}${n ? '/' + n.id : ''}`;
}

/** One thing to do, with a tick box and, where it helps, a button that starts the job. */
function todo(t, showAbout) {
  return h('div.todo', {}, h('label', {}, h('input', { type: 'checkbox', async onchange(e) { try { await api('todo', { id: t.id, done: e.target.checked }); toast('Done.'); } catch (x) { toast(x.message); } setTimeout(() => refresh(true), 350); } }),
    h('span', {}, t.text, showAbout && t.about && h('small', {}, t.about))),
    t.button === 'create_work' && h('a.btn', { href: '#create', onclick: () => prefill = { topic: t.topic, notes: t.text } }, 'Create it'));
}
const todosFor = i => S.todos.filter(t => t.item === i.id);

function detail(i) {
  const m = i.meta, e = edit(i.id), email = i.action === 'send_email', ack = i.action === 'acknowledge', marking = i.action === 'record_mark';
  const draft = h('textarea.draft', { id: `d${i.id}`, value: e.draft ?? i.draft, oninput: x => e.draft = x.target.value });
  const total = h('span'), boxes = (m.marks ?? []).map((x, n) => h('input', { type: 'number', inputmode: 'numeric', min: 0, max: x.max, 'aria-label': `${x.name} mark`, value: (e.marks ?? m.marks.map(y => y.mark))[n], oninput() { e.marks = boxes.map(num); sum(); } }));
  const sum = () => total.textContent = m.marks ? `${boxes.reduce((a, b) => a + Number(b.value), 0)} out of ${m.marks.reduce((a, x) => a + x.max, 0)}` : '';
  sum();
  const rubric = m.rubric?.length && (e.rubric ??= m.rubric.map(c => ({ ...c })));
  const worth = h('span'), addUp = () => worth.textContent = `${rubric.reduce((a, c) => a + (c.max || 0), 0)} marks`;
  if (rubric) addUp();
  const go = act(ack ? 'I have dealt with this' : email ? 'Send reply' : marking ? 'Approve marks' : 'Approve and save', email ? 'Sending' : 'Saving', async () => {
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
      m.welfare && act('Not a concern', 'Drafting', async () => { const r = await api('clear', { id: i.id }); next(i); return r; }),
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
  o.options ? h('select', { id: 'f-' + id }, o.options.map(x => h('option', { value: x.value ?? x }, x.label ?? x))) : o.area ? h('textarea', { id: 'f-' + id, placeholder: o.hint, value: o.value ?? '' }) : h('input', { id: 'f-' + id, type: o.type ?? 'text', placeholder: o.hint, value: o.value ?? '', maxlength: o.max, autocomplete: 'off' }));
const val = id => $('#f-' + id)?.value ?? '';
const FORMS = {
  email: () => ({ title: 'Paste an email', button: 'Draft a reply', fields: [field('from', 'Who is it from?', { options: [{ value: 'parent', label: 'A parent' }, { value: 'student', label: 'A student' }, { value: 'staff', label: 'A colleague' }] }), field('from_name', 'Their name'), field('from_email', 'Their email address', { type: 'email' }), field('subject', 'Subject', { wide: true }), field('text', 'Email', { area: true, wide: true })], data: () => ({ from: val('from'), from_name: val('from_name'), from_email: val('from_email'), subject: val('subject'), text: val('text') }) }),
  work: () => ({ title: 'Paste a piece of work', button: 'Mark this', fields: [field('student', 'Student'), field('class', 'Class'), field('course', 'Mark against', { options: courses }), field('piece', 'Task or question', { wide: true, hint: 'Leave empty if the work has its own rubric' }), field('text', 'Student\u2019s work', { area: true, wide: true }), h('label.check.wide-field', {}, h('input', { type: 'checkbox', id: 'f-coursework' }), 'This is coursework that counts towards the final grade')], data: () => ({ student: val('student'), class: val('class'), course: val('course'), rubric: /^r\d+$/.test(val('course')) ? Number(val('course').slice(1)) : undefined, piece: val('piece'), text: val('text'), coursework: $('#f-coursework').checked }) }),
  request: () => ({ title: 'What do you need?', button: 'Write it', fields: [field('type', 'Type', { options: ['Worksheet', 'Homework', 'Essay questions', 'Reading task', 'Quiz', 'Practice paper', 'Revision guide'] }), field('course', 'Year and course', { hint: 'Year 10 GCSE English Literature' }), field('topic', 'Topic or text', { wide: true, hint: 'Power and conflict in Macbeth', value: prefill?.topic }), field('curriculum', 'Curriculum to follow (optional)', { area: true, wide: true, hint: 'Paste the part of the syllabus this should cover' }), field('notes', 'Anything else (optional)', { area: true, wide: true, hint: 'Length, ability range, skills to practise', value: prefill?.notes })], data: () => ({ type: val('type'), course: val('course'), topic: val('topic'), curriculum: val('curriculum'), notes: val('notes') }) }),
};
const GROUPS = [['Every day', ['resources', 'inbox', 'marking', 'cover']], ['Students', ['progress', 'reports', 'moderation', 'exams']], ['Planning', ['curriculum', 'enrichment', 'briefing']], ['Running the department', ['quality', 'budget']]];
const agentCard = a => { const n = queue(i => i.agent === a.id).length; return h('a.agent', { href: `#agents/${a.id}` }, h('div.row', {}, h('h3.grow', {}, a.name), n > 0 && h('span.tag', {}, `${n} waiting`), !a.enabled && h('span.tag.gold', {}, 'Off')), h('p', {}, a.does)); };

const VIEWS = {
  home() {
    const urgent = queue(i => i.priority === 'urgent'), mail = queue(isMail).length, rest = S.pending.length - mail;
    const add = h('input', { id: 'new-todo', type: 'text', placeholder: 'Add your own', 'aria-label': 'Add your own to-do', onkeydown: e => { if (e.key === 'Enter' && e.target.value.trim()) save.click(); } });
    const save = act('Add', 'Adding', async () => { const r = await api('todo', { text: add.value }); return r; });
    const tile = (href, i, t, sub, n) => h('a', { href }, icon(i), h('strong', {}, t), h('span', {}, sub), n > 0 && h('b', {}, String(n)));
    return [h('h1', {}, 'What do you need to do?'),
      h('div.big', {}, tile('#create', 'create', 'Create work', 'Worksheets, homework, quizzes'), tile('#emails', 'emails', 'Read emails', 'Replies are already written', mail),
        tile('#mark', 'mark', 'Mark work', 'Get marks and feedback'), tile('#drafts', 'drafts', 'Check drafts', 'Marking, plans and reports', rest)),
      !S.ai && h('div.card.row.connect', {}, h('div.grow', {}, h('strong', {}, 'Connect ChatGPT\u2019s models'), h('p.small.soft', {}, 'You are seeing examples until you do.')), h('a.btn', { href: '#settings' }, 'Connect')),
      h('div.cols' + (urgent.length ? '' : '.one'), {}, urgent.length > 0 && h('section', {}, h('h2', {}, 'Urgent'), h('div.list', {}, urgent.slice(0, 3).map(i => listItem(i, false, true))), urgent.length > 3 && h('p.small.block', {}, h('a', { href: '#drafts' }, `${urgent.length - 3} more in your drafts`))),
      h('section', {}, h('h2', {}, 'Your to-do list'), h('div.card.todos', {}, S.todos.length ? S.todos.map(x => todo(x, true)) : h('p.soft', {}, 'Nothing to do. Requests from your emails appear here.'), h('div.row.add', {}, h('div.grow', {}, add), save)))),
      h('p.block', {}, h('a', { href: '#history' }, 'See everything you have approved'))];
  },
  emails(arg) {
    const mail = queue(isMail), open = mail.find(i => i.id === Number(arg));
    const kind = open ? kindOf(open) : KINDS.some(k => k[0] === arg) ? arg : KINDS.find(k => mail.some(i => kindOf(i) === k[0]))?.[0] ?? 'parent';
    return inbox(mail.filter(i => kindOf(i) === kind), arg, { title: 'Emails', back: '#emails/' + kind,
      tabs: h('div.tabs', { role: 'group', 'aria-label': 'Who the email is from' }, KINDS.map(([k, t]) => { const n = mail.filter(i => kindOf(i) === k).length; return h('a' + (k === kind ? '.on' : ''), { href: '#emails/' + k, 'aria-current': k === kind && 'true' }, t, n > 0 && h('b', {}, String(n))); })), intro: ['Read the reply, change anything you like, then send. ', h('a', { href: '#agents/inbox' }, 'Paste an email')], empty: 'No emails waiting. New ones appear here with a reply already written.', button: act('Check now', 'Checking', async () => { if (S.google.connected) await api('google/sync', {}); return api('run', { agent: 'inbox' }); }) });
  },
  drafts: id => inbox(queue(i => !isMail(i)), id, { title: 'Drafts', intro: 'Nothing is saved until you approve it.', empty: 'Nothing waiting for you.' }),
  create: () => VIEWS.agents('resources', { title: 'Create work', intro: 'Say what you need. You get the work, a marking rubric and teacher notes to check.' }),
  mark: () => VIEWS.agents('marking', { title: 'Mark work', intro: 'Paste a piece of work. You get suggested marks and feedback to check.' }),
  /** One agent, or all of them. `simple` is the everyday page, without the schedule and instructions. */
  agents(id, simple) {
    const a = S.agents.find(x => x.id === id);
    if (!a) return [h('p', {}, h('a', { href: '#settings' }, 'Back to Settings')), h('h1', {}, 'Agents'), h('p.soft', {}, 'Each one does a different part of the job. Open one to use it or change how it works.'), GROUPS.map(([t, ids]) => [h('h2', {}, t), h('div.agents', {}, ids.map(x => agentCard(S.agents.find(y => y.id === x))))])];
    const F = a.input && FORMS[a.input](), mine = queue(i => i.agent === id);
    const box = h('textarea', { id: 'ins', value: ins.draft ?? ins.text ?? '', oninput: e => ins.draft = e.target.value });
    return [!simple && h('p', {}, h('a', { href: '#agents' }, 'All agents')), h('h1', {}, simple?.title ?? a.name), h('p.soft', {}, simple?.intro ?? a.does),
      a.blocked && h('ul.warn', {}, h('li', {}, a.blocked)),
      h('div.card.block', {}, F ? [h('h3', {}, F.title), h('div.form', {}, F.fields)] : [h('h3', {}, 'Do it now'), h('p.soft', {}, 'It looks at your school files and writes a new draft.')],
        F ? act(F.button, 'Working on it', async () => { const r = await api('add', { kind: a.input, ...F.data() }); for (const x of document.querySelectorAll('.form input:not([type=checkbox]),.form textarea')) x.value = ''; return r; }, 'main') : act('Run now', 'Working on it', () => api('run', { agent: id }), 'main')),
      mine.length > 0 && [h('h2', {}, 'Waiting for you'), h('div.list', {}, mine.map(i => listItem(i)))],
      simple ? h('p.block.small', {}, h('a', { href: `#agents/${id}` }, 'Change how this works')) : [h('h2', {}, 'How it works'), h('div.card', {}, h('p', {}, `${often(a)}. Last worked ${when(a.last_run)}${a.last_result && a.last_result !== '0 new' ? ` (${a.last_result})` : ''}.`),
        h('label.check', {}, h('input', { type: 'checkbox', checked: !!a.enabled, onchange: async e => { await api('agent', { agent: id, enabled: e.target.checked }); refresh(true); } }), 'Work automatically'),
        h('details', { open: ins.draft != null }, h('summary', {}, 'Change its instructions'), h('label', { for: 'ins' }, 'What this agent is told to do'), box,
          h('div.row.block', {}, act('Save instructions', 'Saving', async () => { const r = await api('instructions', { agent: id, text: box.value }); await loadIns(id); return r; }, 'main'), ins.custom && act('Restore original', 'Restoring', async () => { const r = await api('instructions', { agent: id }); await loadIns(id); return r; }))))]];
  },
  history: () => [h('div.row', {}, h('h1.grow', {}, 'History'), h('a.btn', { href: '/api/marks.csv' }, 'Download marks')), h('p.soft', {}, 'Everything you have approved or rejected.'),
    h('div.card.lines.block', {}, H.items.length ? H.items.map(i => h('div', {}, h('div.row', {}, h('strong.grow', {}, i.title), h('span.tag' + (i.status === 'done' ? '' : '.gold'), {}, i.status === 'done' ? 'Approved' : 'Rejected')), h('p.small.soft', {}, `${agentName(i.agent)}, ${when(i.decided)}. ${i.result}`), i.draft && h('details', {}, h('summary', {}, 'Read it'), h('div.text', {}, i.draft)))) : 'Nothing yet.'),
    h('details', {}, h('summary', {}, 'Full activity log'), h('div.lines', {}, H.log.map(l => h('div.small', {}, h('strong', {}, l.event), ` ${agentName(l.agent)} ${when(l.at)}`, h('p.soft', {}, l.detail)))))],
  settings() {
    const g = S.google, now = document.documentElement.dataset.theme ?? 'auto';
    return [h('h1', {}, 'Settings'),
      h('h2', {}, 'Look'),
      h('div.card', {}, h('h3', { id: 'theme' }, 'Colours'), h('div.pick', { role: 'radiogroup', 'aria-labelledby': 'theme' }, [['auto', 'Automatic'], ['light', 'Light'], ['dark', 'Dark']].map(([v, t]) => h('label', {}, h('input', { type: 'radio', name: 'theme', value: v, checked: now === v, onchange() {
        if (v === 'auto') { localStorage.removeItem('theme'); delete document.documentElement.dataset.theme; } else { localStorage.setItem('theme', v); document.documentElement.dataset.theme = v; }
      } }), h('span', {}, t))))),
      h('div.card', {}, h('h3', {}, 'Name at the top'), h('div.form', {}, field('title', 'Shown on every page', { value: S.title, max: 40, hint: 'Your Job For You' })), act('Save name', 'Saving', () => api('title', { title: val('title') }))),
      h('h2', {}, 'Connections'),
      h('div.card', {}, h('h3', {}, 'ChatGPT\u2019s models'), S.ai ? [h('p', {}, `Connected to ${S.aiName}, using ${S.ai}.`), S.free && h('p.soft', {}, 'On Gemini\u2019s free tier, agents that handle student, parent or staff information only work on the sample school. Google\u2019s terms say not to send personal information on free access.'), act('Remove key', 'Removing', () => api('ai/forget', {}))]
        : [h('p', {}, 'Create a key at ', h('a', { href: 'https://platform.openai.com/api-keys', target: '_blank', rel: 'noopener' }, 'platform.openai.com'), ', add a little credit under Billing, then paste the key here. A ChatGPT subscription does not include this. The app uses GPT-6 Luna, OpenAI\u2019s low-cost model.'),
          h('div.form', {}, field('key', 'Key', { type: 'password', wide: true }), field('provider', 'Service', { options: [{ value: 'openai', label: 'OpenAI (ChatGPT\u2019s models)' }, { value: 'gemini', label: 'Google Gemini' }] })),
          act('Connect', 'Checking the key', () => api('ai', { provider: val('provider'), key: val('key').trim() }), 'main')]),
      h('div.card', {}, h('h3', {}, 'Your school'),
        S.restart ? h('p', {}, 'Close the app and start it again to finish changing school.') : S.mode === 'sample'
          ? [h('p', {}, 'You are using a made-up school. When you are ready, the app creates blank files for you to fill in.'), act('Set up my school', 'Creating files', () => api('school', { mode: 'real' }))]
          : [h('p', {}, `Using your own school, with ${plural(S.students, 'student')} in your files.`), act('Go back to the sample school', 'Changing', () => api('school', { mode: 'sample' }))],
        (S.mode === 'real' || S.restart) && h('p.small.soft', {}, `Files: ${S.files}`)),
      h('div.card', {}, h('h3', {}, 'Gmail, Google Classroom and Google Docs'), S.mode === 'sample' ? h('p', {}, 'Set up your school first. Google stays off while you use the made-up school.')
        : g.connected ? [h('p', {}, 'Connected. New parent emails and handed-in work are collected every 10 minutes.'), h('div.row', {}, act('Check Google now', 'Checking', () => api('google/sync', {})), act('Disconnect', 'Disconnecting', () => api('google/stop', {})))]
        : [h('p', {}, 'One sign-in links all three. The guide in docs/connect-google.md shows how to get these two codes.'), h('div.form', {}, field('gid', 'Client ID', { wide: true }), field('gsecret', 'Client secret', { type: 'password', wide: true })),
          h('div.row', {}, act('Save codes', 'Saving', () => api('google/details', { id: val('gid').trim(), secret: val('gsecret').trim() }), g.ready ? '' : 'main'), g.ready && act('Connect Google', 'Opening', async () => { location.href = (await api('google/start', {})).url; }, 'main'))]),
      h('h2', {}, 'Agents'),
      h('div.card.row', {}, h('div.grow', {}, h('h3', {}, 'Your agents'), h('p.soft', {}, 'See what each one does, run it, or change its instructions.')), h('a.btn', { href: '#agents' }, 'Open')),
      h('div.card', {}, h('h3', {}, S.paused ? 'All agents are paused' : 'Agents are working'), h('p.soft', {}, S.paused ? 'Nothing runs by itself.' : 'They run to their schedules while this app is open.'), act(S.paused ? 'Start them again' : 'Pause all agents', 'Saving', () => api('pause', { paused: !S.paused }))),
      h('div.card', {}, h('h3', {}, 'What stays with you'), h('details', {}, h('summary', {}, 'Jobs the agents never do'), h('div.lines', {}, S.humanOnly.map(([a, b]) => h('div', {}, h('strong', {}, a), h('p.soft', {}, b))))))];
  },
};
async function loadIns(id) { ins = { id, ...await api('instructions?agent=' + id) }; }

function render() {
  const [v, arg] = view(), mail = queue(isMail).length, name = VIEWS[v] ? v : 'home';
  document.title = S.title; $('.brand').textContent = S.title;
  $('nav').replaceChildren(...[['home', 'Home'], ['emails', 'Emails', mail], ['create', 'Create work'], ['mark', 'Mark work'], ['drafts', 'Drafts', S.pending.length - mail], ['history', 'History'], ['settings', 'Settings']].map(([id, t, n]) =>
    h('a' + (id === 'history' ? '.desk' : ''), { href: '#' + id, 'aria-current': (name === 'agents' ? 'settings' : name) === id && 'page' }, icon(id), h('span', {}, t.split(' ')[0], t.includes(' ') && h('span.desk', {}, ' work')), n > 0 && h('b', {}, String(n)))));
  const wide = name === 'emails' || name === 'drafts';
  document.body.classList.toggle('opened', wide && S.pending.some(i => i.id === Number(arg)));
  const note = [S.mode === 'sample' && 'Practice mode: a made-up school. Nothing is really sent.', S.paused && 'All agents are paused.'].filter(Boolean).join(' ');
  $('main').replaceChildren(h('div.page' + (wide ? '.wide' : ''), {}, note && h('p.note', {}, note), VIEWS[name](arg)));
}
/** Redraws only when something changed, and never while someone is typing. */
async function refresh(force) {
  const fresh = await api('state'), sig = JSON.stringify(fresh);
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
await go();
setInterval(() => refresh().catch(() => toast('The app has stopped. Start it again on your computer.')), 15_000);
