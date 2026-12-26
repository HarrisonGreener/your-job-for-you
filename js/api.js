import { addDocs, getExpert, isAuto, levelOf, listExperts, removeDoc, recommend, removeExpert, saveExpert, startAgain, wrongLevel, YEARS } from './experts.js';
import { checkSignIn } from './ai.js';
import { config, daysUntil, device, schoolNow, useDevice, VERSION } from './config.js';
import { addInput, addTodo, agentRow, D, flush, getItem, listInputs, listItems, listLog, log, openDb, openTodos, removeInputs, saveDevice, saveOlder, setAgent, setFiles, setSetting, setting, taskRubrics, tickTodo, updateItem } from './db.js';
import { addExample, canBeExample, closeness, corrections, forget, habits, listExamples, removeExample } from './learn.js';
import { knownNames } from './privacy.js';
import { ending, saveEnding } from './signature.js';
import { hours, quietUntil, saveHours } from './hours.js';
import { CHOICES, contrast, PLAIN } from './pdf.js';
import { freeTimes, offer, readTimetable, repeats, saveTimetable, setRepeats, timetable } from './timetable.js';
import { addAgenda, agenda, answer, asks, calendarFile, removeAgenda, schedule, typeEvent, unschedule } from './schedule.js';
import { away, readAbsence, removeAway } from './absence.js';
import { endings, isPublic, WHO, whoIs } from './people.js';
import { FOLDERS } from './folders.js';
import { clubs, departments, deptIn, foundStaff, departmentNames, deptOf, optionCounts, supported, WHOLE } from './subjects.js';
import { agents, agentById, humanOnly } from './agents.js';
import { approve, blocked, recordAway, reject, revise, runAgent, undoReject, UserError, writeCover } from './runner.js';
import { loadFiles, SHEETS } from './files.js';
import { instructions, isCustom, saveInstructions } from './instructions.js';
import { addFile, blankSheet, loadSamples, parseCsv, removeFile, sampleSheet, school } from './school.js';
import { googleLinked } from './google.js';
import { checkMail, mailLinked, sender } from './mail.js';
import { outlookLinked } from './outlook.js';
import { readyExperts } from './ready.js';
import { older, PERIODS, person, readOlder, sortOlder, takeOlder } from './older.js';
import { local } from './local.js';
import * as store from './store.js';

/** `memory` keeps everything in this page only. Used for tests and the scenario page. */
export async function start({ memory = false, saved, failed } = {}) {
  if (saved ?? !memory) { useDevice(saved ?? await store.read('device')); await checkSignIn(); }
  await loadFiles();
  if (memory) config.mode = 'sample';
  if (!memory && config.mode === 'real') await store.write('sample', null);
  await openDb(memory ? null : await store.read(config.mode), { persist: !memory, failed });
  loadSamples();
}
/** The email a to-do came from, as it was sent. */
const emailFor = id => { const i = id && getItem(id), m = i && listInputs('email').find(x => `email:${x.id}` === i.key); return m ? `${m.subject}\n${m.body}` : ''; };
const need = (v, what, max = 60_000) => { if (typeof v !== 'string' || !v.trim()) throw new UserError(`${what} is missing.`); return v.trim().slice(0, max); };
const known = id => { if (id !== 'shared' && !agentById(id)) throw new UserError('Unknown agent.'); };
const cell = v => { v = String(v ?? ''); if (/^[=+\-@\t\r]/.test(v)) v = `'${v}`; return `"${v.replaceAll('"', '""')}"`; };
/** Approved work stays in its tab until it's moved to History, or for 30 days. */
const kept = i => i.status === 'done' && !i.filed && Date.now() - Date.parse(i.decided) < 30 * 864e5;
/** Adds the subject each item belongs to, for the screens. */
/** Staff found among older emails, once the user has given them a role. */
const olderStaff = s => { const roles = setting('roles', {}), known = new Set([...s.staff.map(x => x.email.toLowerCase()), ...listInputs('email').map(m => m.from_email.toLowerCase())]), seen = new Map(); for (const x of D.older) { const at = x.email.toLowerCase(); if (roles[at] && !known.has(at)) seen.set(at, { name: x.name, email: at, role: roles[at] }); } return [...seen.values()]; };
/** The school's lists, plus staff the app has met in the user's emails. */
const withFound = (s = school()) => ({ ...s, staff: [...s.staff, ...foundStaff(s, listItems(i => i.agent === 'inbox'), setting('roles', {})), ...olderStaff(s)] });
const withDept = (s = withFound()) => i => ({ ...i, dept: deptOf(i, s) });
const newest = (a, b) => b.decided.localeCompare(a.decided);
const savedMoved = n => `Saved.${n ? ` ${n === 1 ? '1 email' : `${n} emails`} moved. If a waiting reply no longer fits, ask for a rewrite.` : ''}`;
/** Puts emails back under the right kind of person after the user changes who's who. */
function resort(test) {
  const s = school(), inputs = new Map(listInputs('email').filter(test).map(m => [`email:${m.id}`, m])); let moved = 0;
  for (const i of listItems(x => x.agent === 'inbox' && inputs.has(x.key))) { const { kind } = whoIs(s, inputs.get(i.key)); if (kind !== i.meta.from) { updateItem(i.id, { meta: { ...i.meta, from: kind } }); moved++; } }
  return moved;
}
const own = () => config.mode === 'real';
const UNTOLD = 'You are signed out here, but ChatGPT could not be told. To be sure, remove Your Job For You in ChatGPT under Settings.';

export const routes = {
  state: () => ({
    rubrics: taskRubrics().map(({ id, title, course, year, criteria }) => ({ id, title, course, year, criteria })),
    title: device.title || 'Your Job For You', mode: config.mode, ai: config.ai, limit: config.limit, account: config.account, tz: config.tz, paused: setting('paused', false),
    students: own() ? school().students.length : null, google: { ready: !!config.google?.ready, linked: googleLinked() }, outlook: { ready: !!config.outlook?.ready, linked: outlookLinked() }, phone: config.account?.phone ?? {}, startup: config.account?.startup ?? {},
    pending: listItems(i => i.status === 'pending' || i.status === 'failed').sort((a, b) => (b.action === 'acknowledge') - (a.action === 'acknowledge') || (b.priority === 'urgent') - (a.priority === 'urgent') || a.id - b.id).map(withDept()).map(i => i.action === 'send_email' ? { ...i, sends: !!sender(i.meta) } : i),
    notes: setting('private_notes', {}), older: D.older.length,
    roles: { ...Object.fromEntries(foundStaff(school(), listItems(i => i.agent === 'inbox')).map(x => [x.email, x.role])), ...setting('roles', {}), ...Object.fromEntries(school().staff.map(x => [x.email.toLowerCase(), x.role])) },
    done: listItems(kept).sort(newest).map(withDept()),
    endings: setting('endings', {}), away: away(school()), teachers: school().staff.map(x => x.name), subjects: departments(withFound()), departments: departmentNames(school()), supported: supported(school()), clubs: clubs(school()), options: optionCounts(school()), courses: [...new Set(school().courses.map(c => c.course).filter(Boolean))], ending: ending(), hours: hours(), quiet: quietUntil(), todos: openTodos().map(t => t.button === 'create_work' ? { ...t, suggest: recommend({ ready: readyExperts(school().courses), topic: t.topic, text: t.text, email: emailFor(t.item), students: school().students }) } : t), humanOnly, today: schoolNow().date, schedule: schedule(school()), asks: asks(school()), agenda: agenda(), pdf: { ...PLAIN, ...setting('pdf_style', {}) }, timetable: timetable(), repeats: repeats(), calendar: schedule(school(), 60), free: Object.fromEntries([15, 30, 60].map(n => [n, freeTimes(n, schedule(school()))])),
    experts: listExperts(), ready: readyExperts(school().courses),
    marker: { twice: setting('mark_twice', true), close: closeness(), examples: listExamples(), criteria: school().rubrics.map(r => ({ name: r.name, course: r.match[0], criteria: r.criteria.map(({ code, name, max }) => ({ code, name, max })) })) },
    agents: agents.map(a => ({ id: a.id, name: a.name, does: a.does, every: a.every, at: a.at, input: a.input, blocked: blocked(), ...agentRow(a.id) })),
  }),
  history: () => ({ items: listItems(i => i.status === 'rejected' || i.status === 'done' && !kept(i)).sort(newest).slice(0, 1000), log: listLog() }),
  approve: async b => ({ message: await approve(b.id, b) }),
  reject: b => { reject(b.id, String(b.note ?? '').slice(0, 2000)); return { message: 'Rejected. Nothing was sent.', undo: Number(b.id) }; },
  'reject/undo': b => { undoReject(b.id); return { message: 'Put back.' }; },
  /** The user says who is away, without an email. */
  'away/new': async b => {
    const s = school(), person = s.staff.find(x => x.name === b.teacher); if (!person) throw new UserError('Choose a teacher from the list. Add teachers under Settings.');
    const { absence, problem } = readAbsence({ from: b.from, to: b.to || b.from, lessons: [] }, person, `typed:${person.name}:${b.from}`);
    if (problem || !absence) throw new UserError('Check the dates. They must be today or later.');
    removeInputs(i => i.key === absence.key); recordAway(absence); await writeCover(); return { message: `${person.name} is marked as away.` };
  },
  hours: b => { const bad = saveHours(b); if (bad) throw new UserError(bad); return { message: 'Saved.' }; },
  ending: b => { saveEnding(b); return { message: 'Saved. Your waiting replies now end like this too.' }; },
  /** Everyone who has written, and any address or ending the user has marked. */
  people: () => {
    const s = school(), marks = setting('people', {}), seen = new Map();
    for (const m of listInputs('email').reverse()) { const at = m.from_email.toLowerCase(); if (!seen.has(at)) { const { kind, how } = whoIs(s, m); seen.set(at, { email: at, name: m.from_name, kind, how, marked: !!marks[at] }); } }
    for (const x of [...D.older].sort((a, b) => b.at - a.at)) { const at = x.email.toLowerCase(); if (!seen.has(at)) { const { kind, how } = whoIs(s, { from_email: at, subject: x.subject, body: x.snippet }); seen.set(at, { email: at, name: x.name, kind, how, marked: !!marks[at] }); } }
    for (const [email, kind] of Object.entries(marks)) if (!seen.has(email)) seen.set(email, { email, name: '', kind, how: 'You marked them', marked: true });
    const listed = new Map(s.staff.map(x => [x.email.toLowerCase(), x.role])), roles = setting('roles', {}), met = new Map(foundStaff(s, listItems(i => i.agent === 'inbox'), roles).map(x => [x.email, x]));
    // Staff come first, and those without a role before the rest, because that's what is left to do.
    const rank = p => p.kind !== 'staff' ? 2 : p.role && !p.guess ? 1 : 0;
    return [...seen.values()].map(p => p.kind !== 'staff' ? p : { ...p, listed: listed.has(p.email), role: listed.get(p.email) ?? roles[p.email] ?? met.get(p.email)?.role ?? '', guess: !listed.has(p.email) && !roles[p.email] && met.has(p.email) }).sort((a, b) => rank(a) - rank(b)).slice(0, 300);
  },
  person: b => {
    const email = need(b.email, 'The email address', 200).toLowerCase(), marks = { ...setting('people', {}) };
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new UserError('Type a whole email address.');
    if (b.kind && !WHO.includes(b.kind)) throw new UserError('Choose who they are.');
    if (b.kind) marks[email] = b.kind; else delete marks[email];
    if (b.kind !== 'staff') { const { [email]: gone, ...rest } = setting('roles', {}); setSetting('roles', rest); }
    setSetting('people', marks);
    const moved = resort(m => m.from_email.toLowerCase() === email);
    return { message: savedMoved(moved) };
  },
  /** Gives a member of staff their job. The user is vouching for them, so they also count as staff from now on. */
  role: b => {
    const email = need(b.email, 'The email address', 200).toLowerCase(), role = String(b.role ?? '').replace(/\s+/g, ' ').trim().slice(0, 80), { [email]: old, ...rest } = setting('roles', {});
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new UserError('Type a whole email address.');
    setSetting('roles', role ? { ...rest, [email]: role } : rest);
    if (role) setSetting('people', { ...setting('people', {}), [email]: 'staff' });
    const moved = resort(m => m.from_email.toLowerCase() === email), dept = role && deptIn(role, school().courses);
    return { message: !role ? 'Role removed.' : dept ? `Saved. They\u2019re now under ${dept}.` : 'Saved.', moved };
  },
  /** The user's own note about someone. It's only ever shown in the app, so nothing that writes to ChatGPT or sends an email may read it. */
  note: b => {
    const email = need(b.email, 'The email address', 200).toLowerCase(), text = String(b.text ?? '').trim().slice(0, 4000), { [email]: old, ...rest } = setting('private_notes', {});
    setSetting('private_notes', text ? { ...rest, [email]: text } : rest);
    return { message: text ? 'Private note saved.' : 'Private note removed.' };
  },
  endings: b => {
    const clean = Object.fromEntries(['staff', 'student'].map(k => [k, endings(String(b[k] ?? '').slice(0, 500))])), all = [...clean.staff, ...clean.student];
    if (all.some(d => !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d))) throw new UserError('Type the part after the @, such as school.edu.');
    const open = all.find(isPublic); if (open) throw new UserError(`Anyone can have an address ending in ${open}, so it can't be used for your school.`);
    setSetting('endings', { staff: clean.staff.join(', '), student: clean.student.join(', ') });
    return { message: savedMoved(resort(() => true)) };
  },
  /** The user confirms that someone the app only guessed was a teacher really is away. */
  'away/add': async b => {
    const i = getItem(b.id), a = i?.meta.maybe_away; if (!a) throw new UserError('That has already been dealt with.');
    updateItem(b.id, { meta: { ...i.meta, maybe_away: undefined, absence: a } }); recordAway(a); await writeCover(); return { message: `${a.teacher} is marked as away. Their lessons are in Cover.` };
  },
  'away/remove': b => { removeAway(Number(b.id), school()); return { message: 'Removed.' }; },
  'schedule/add': b => { const problem = typeEvent(b); if (problem) throw new UserError(problem); return { message: 'Added to your schedule.' }; },
  'schedule/answer': b => { const message = answer(Number(b.id), Number(b.n), !!b.yes, school()); if (!message) throw new UserError('That has already been dealt with.'); return { message }; },
  'schedule/remove': b => { unschedule(String(b.key), !!b.all); return { message: 'Taken off your schedule.' }; },
  'schedule/file': () => calendarFile(schedule(school())),
  /** Reads the school's timetable. Nothing is saved until the user has checked it. */
  'timetable/read': async b => {
    const rows = await readTimetable(need(b.text, 'Your timetable'), knownNames(school()), config.ai && !setting('paused', false));
    if (!rows) throw new UserError('Sign in with ChatGPT in Settings to read this kind of document. You can also add your lessons one by one below.');
    if (!rows.length) throw new UserError('No lessons were found. Try copying the text of your timetable into the box, or add your lessons one by one.');
    return { rows, message: 'Check each line, then save.' };
  },
  'timetable/save': b => { const problem = saveTimetable(b.rows, b.repeat); if (problem) throw new UserError(problem); return { message: timetable().length ? 'Timetable saved.' : 'Timetable cleared.' }; },
  'pdf/style': b => {
    const look = b.reset ? {} : { ...PLAIN, ...setting('pdf_style', {}), ...b.style };
    for (const [k, all] of Object.entries(CHOICES)) if (k in look && !all.some(x => x[0] === look[k])) throw new UserError('Choose from the list.');
    if (look.colour && !/^#[0-9a-f]{6}$/i.test(look.colour)) throw new UserError('Choose a colour.');
    setSetting('pdf_style', look);
    return { message: look.colour && contrast(look.colour, look.paper) < 4.5 ? 'Saved, but that colour may be hard to read. Try a darker one.' : 'Saved.' };
  },
  'timetable/week': b => { setRepeats({ kind: 'two', week: b.week === 'B' ? 'B' : 'A' }); return { message: `This is week ${b.week}.` }; },
  /** Remembers which times were offered, so the same ones aren't offered to somebody else. */
  'schedule/offer': b => { offer(Number(b.id), (b.slots ?? []).slice(0, 5).map(({ date, start, end }) => ({ date, start, end }))); return { message: 'Added to your reply. Read it before you send.' }; },
  'agenda/add': b => {
    addAgenda(need(b.text, 'What to discuss', 300), b.id ? Number(b.id) : undefined);
    return { message: listItems(i => i.agent === 'briefing' && i.status === 'pending').length ? 'Added. This week\u2019s agenda is already written, so ask for a rewrite in Leadership to include it.' : 'Added. It will be on the next agenda.' };
  },
  'agenda/remove': b => { removeAgenda(Number(b.id)); return { message: 'Removed.' }; },
  'mark-twice': b => { setSetting('mark_twice', !!b.on); return { message: b.on ? 'Each piece will be marked twice.' : 'Each piece will be marked once.' }; },
  /** Essays marked by a teacher, which show the marker the school's standard. */
  'example/add': b => {
    const r = school().rubrics.find(x => x.name === b.criteria); if (!r) throw new UserError('Choose which criteria it was marked with.');
    const marks = r.criteria.map(c => { const v = b.marks?.[c.code]; if (!Number.isInteger(v) || v < 0 || v > c.max) throw new UserError(`${c.code} must be a whole number from 0 to ${c.max}.`); return { code: c.code, name: c.name, max: c.max, mark: v }; });
    addExample({ criteria: r.name, task: need(b.task, 'The task', 500), student: String(b.student ?? '').trim().slice(0, 200), comment: String(b.comment ?? '').trim().slice(0, 2000), text: need(b.text, 'The work'), marks });
    return { message: 'Added. The marker will follow it from now on.' };
  },
  'example/use': b => {
    const i = getItem(b.id), work = i && listInputs('work').find(w => `work:${w.id}` === i.key);
    if (!work || i.status !== 'done' || !canBeExample(i.meta)) throw new UserError('Only approved marks that used exam criteria can be an example.');
    addExample({ criteria: i.meta.criteria, task: i.meta.piece, student: i.meta.student, comment: '', text: work.text, marks: i.meta.marks.map(({ code, name, max, mark }) => ({ code, name, max, mark })), from: i.id });
    return { message: 'The marker will use this as an example.' };
  },
  'example/remove': b => { removeExample(b.id); return { message: 'Removed.' }; },
  /** Experts, one for each year group or course. */
  'expert/save': b => { const r = saveExpert(b); if (r.problem) throw new UserError(r.problem); return { ...r, message: b.id ? 'Saved.' : 'Added. Now give it something to read.' }; },
  'expert/docs': b => { const bad = addDocs(b.id, b.files ?? [], b.old), waiting = listItems(i => i.status === 'pending' && String(i.meta.expert?.id) === String(b.id)).length; if (bad) throw new UserError(bad); return { message: `${b.old ? 'Replaced. The old one is forgotten' : b.files.length === 1 ? 'Added. It will be read before any work is made' : `${b.files.length} documents added. They will be read before any work is made`}.${waiting ? ' Work already waiting for you was written before this. Ask for a rewrite to update it.' : ''}` }; },
  'expert/fresh': b => { startAgain(b.id); return { message: 'It has forgotten everything it read. Add the new documents.' }; },
  'expert/undoc': b => { removeDoc(b.id, b.doc); return { message: 'Removed.' }; },
  'expert/remove': b => { removeExpert(b.id); return { message: isAuto(b.id) ? 'It\u2019s back to how it started. Work it made is still here.' : 'Expert deleted. Work it made is still here.' }; },
  forget: b => { known(b.agent); forget(b.agent); return { message: 'Forgotten. It starts learning again from here.' }; },
  /** Moves approved work out of its tab. */
  file: b => { const ids = listItems(i => kept(i) && b.ids.includes(i.id)).map(i => i.id); for (const id of ids) updateItem(id, { filed: true }); return { message: ids.length === 1 ? 'Moved to History.' : `${ids.length} moved to History.` }; },
  dept: b => { const i = getItem(b.id); if (!i || ![...departmentNames(school()), WHOLE].includes(b.dept)) throw new UserError('Choose a subject from the list.'); updateItem(b.id, { meta: { ...i.meta, dept: b.dept } }); return { message: `Moved to ${b.dept}.` }; },
  folder: b => { const i = getItem(b.id); if (!i || !FOLDERS.includes(b.folder)) throw new UserError('Choose a folder from the list.'); updateItem(b.id, { meta: { ...i.meta, folder: b.folder } }); return { message: `Moved to ${b.folder}.` }; },
  revise: async b => { await revise(b.id, String(b.note ?? '').slice(0, 2000), b.draft); return { message: 'Rewritten.', item: getItem(b.id) }; },
  run: async b => {
    const r = await runAgent(b.agent, { manual: true });
    return { message: [r.made ? `${r.made} new in your queue.` : 'Nothing new to do.', ...r.errors].join(' ') };
  },
  agent: b => { known(b.agent); setAgent(b.agent, { enabled: !!b.enabled }); log(b.enabled ? 'Turned on' : 'Turned off', '', { agent: b.agent }); return {}; },
  pause: b => { setSetting('paused', !!b.paused); log(b.paused ? 'Paused all agents' : 'Resumed agents'); return { message: b.paused ? 'All agents paused.' : 'Agents are running again.' }; },
  add: async b => {
    const id = `added:${Date.now()}${Math.random().toString(36).slice(2)}`;
    if (!own() && !config.ai && b.kind !== 'request') throw new UserError('Sign in with ChatGPT in Settings first. Until then you can only see the built-in examples.');
    if (b.kind === 'email') addInput('email', id, { kind: ['student', 'staff', 'other'].includes(b.from) ? b.from : 'parent', from_name: need(b.from_name, 'Their name', 200), from_email: need(b.from_email, 'The email address', 200), subject: need(b.subject, 'The subject', 300), body: need(b.text, 'The email') });
    else if (b.kind === 'lesson') { const date = need(b.date, 'The date', 10); if (!/^\d{4}-\d\d-\d\d$/.test(date) || daysUntil(date) < 0 || daysUntil(date) > 14) throw new UserError('Choose a date in the next two weeks.'); addInput('lesson', id, { date, class: need(b.class, 'The class', 100), period: String(b.period ?? '').slice(0, 30), topic: need(b.topic, 'The topic', 300), text: String(b.text ?? '').slice(0, 300) }); }
    else if (b.kind === 'request') {
      const x = b.expert ? getExpert(b.expert) : null, year = Number(b.year); if (b.expert && !x) throw new UserError('That expert no longer exists. Choose another.');
      if (!YEARS.includes(year)) throw new UserError('Choose the year this is for.'); if (x && !x.years.includes(year)) throw new UserError(`${x.name} only makes work for Year ${x.years.join(' and ')}. Choose another expert, or change the year.`);
      const subject = String(b.subject || x?.course || x?.name.replace(/\byears?\s*[\d, and]*/i, '') || '').replace(/\b(I?GCSE|A[- ]level|Key Stage \d|KS\d)\b/gi, '').replace(/\s+/g, ' ').trim().slice(0, 80), course = String(b.course ?? '').trim().slice(0, 150), wrong = wrongLevel(year, `${course} ${b.topic ?? ''}`); if (wrong) throw new UserError(`${wrong} Change the year or the course.`);
      addInput('request', id, { type: need(b.type, 'The type of work', 100), expert: x?.id ?? null, year, course: `Year ${year} ${course.replace(/^year \d+\s*/i, '') || `${levelOf(year)}${subject ? ` ${subject}` : ''}`}`, topic: need(b.topic, 'The topic', 300), notes: String(b.notes ?? '').slice(0, 60_000), ...(b.support && { support: true }), curriculum: String(b.curriculum ?? '').slice(0, 60_000) });
    }
    else {
      const rubric = b.rubric ? taskRubrics().find(x => x.id === b.rubric) : null;
      if (b.rubric && !rubric) throw new UserError('That rubric no longer exists.');
      if (rubric && b.coursework) throw new UserError('Coursework must be marked with the exam board\u2019s criteria. Choose a course instead.');
      if (rubric) { b.course = rubric.course; b.piece ||= rubric.title; }
      addInput('work', id, { rubric_id: rubric?.id, student: need(b.student, 'The student', 200), class: String(b.class ?? '').slice(0, 100), course: need(b.course, 'The course. Add your marking criteria in Settings if the list is empty. It', 200), piece: need(b.piece, 'The task', 500), coursework: !!b.coursework, ...(b.formal && { formal: true }), text: need(b.text, 'The work') });
    }
    const r = await runAgent({ email: 'inbox', request: 'resources', lesson: 'cover' }[b.kind] ?? 'marking', { manual: true });
    return { message: r.made ? 'Added. The draft is ready to check.' : ['Added, but not drafted yet.', ...r.errors].join(' ') };
  },
  courses: () => [...taskRubrics().map(x => ({ value: `r${x.id}`, label: `${x.title} (its own rubric)` })), ...school().rubrics.map(x => ({ value: x.match[0], label: `${x.match[0]} (exam criteria)` }))],
  instructions: b => { known(b.agent); return { text: instructions(b.agent), custom: isCustom(b.agent), learned: b.agent === 'shared' ? [] : [...(b.agent === 'marking' ? [...new Set(listItems(i => i.agent === 'marking' && i.meta.first_marks).map(i => i.meta.criteria))].flatMap(c => corrections(c)?.notes.map(n => `${c}. ${n}`) ?? []) : []), ...habits(b.agent, knownNames(school()))] }; },
  'instructions/save': async b => {
    known(b.agent);
    await saveInstructions(b.agent, b.text == null ? null : need(b.text, 'The instructions', 20_000));
    log(b.text == null ? 'Restored original instructions' : 'Changed instructions', '', { agent: b.agent });
    return { message: b.text == null ? 'Original instructions restored.' : 'Saved. Used from the next draft onwards.' };
  },
  /** Leaves for OpenAI's own sign-in page, which comes back to Settings. */
  'ai/start': async b => { await flush(); return { go: (await local('signin', { body: { other: !!b.other } })).url }; },
  /** Called once after signing in. */
  'ai/ready': async () => {
    const first = !device.welcomed; log('Signed in with ChatGPT', config.account.model?.name); await saveDevice({ welcomed: true });
    // Connecting an account means it's being used for real, so the made-up school goes.
    if (!own()) { await routes.school({ mode: 'real' }); return { first: true, cleared: true, reload: true, discard: true }; }
    return { first };
  },
  'ai/model': async b => { await local('model', { body: { id: b.id } }); await checkSignIn(); return { message: 'Saved.' }; },
  'ai/stop': async () => { const { told } = await local('signout'); await checkSignIn(); log('Signed out of ChatGPT'); return { message: told ? 'Signed out of ChatGPT.' : UNTOLD }; },
  todo: b => { if (b.text != null) addTodo({ text: need(b.text, 'The to-do', 300) }); else tickTodo(Number(b.id), !!b.done); return { message: b.text != null ? 'Added.' : '' }; },
  title: async b => { await saveDevice({ title: String(b.title ?? '').replace(/\s+/g, ' ').trim().slice(0, 40) }); return { message: 'Name saved.' }; },
  school: async b => { await flush(); await saveDevice({ mode: b.mode === 'real' ? 'real' : 'sample' });
    // With a real school to look after, the app starts with the computer, unless the user has already chosen.
    const s = config.account?.startup; if (b.mode === 'real' && s?.can && !s.chosen) await local('startup', { body: { on: true } }).catch(e => log('Could not start with the computer', e.message));
    if (b.mode !== 'real') return { reload: true };
    await flush(); await store.write('sample', null); // last of all, so nothing made up is saved again
    return { reload: true, discard: true };
  },
  startup: async b => { await local('startup', { body: { on: !!b.on } }); await checkSignIn(); return { message: b.on ? 'On. It will open quietly when you sign in to this computer.' : 'Off. It now closes a while after you do.' }; },
  files: () => ({
    sheets: Object.entries(SHEETS).map(([name, about]) => ({ name, about, rows: D.files?.[`${name}.csv`] == null ? null : parseCsv(D.files[`${name}.csv`]).length })),
    texts: Object.keys(D.files ?? {}).filter(k => k.endsWith('.txt') || k.startsWith('knowledge/')).map(key => ({ key, name: key.replace('knowledge/', '') })),
  }),
  'files/get': b => ({ blank: () => blankSheet(b.name), example: () => sampleSheet(b.name), mine: () => D.files?.[`${b.name}.csv`] ?? '' })[b.which](),
  'files/add': b => { if (!own()) throw new UserError('Set up your school first.'); return b.files.map(f => addFile(f.name, f.text)); },
  'files/remove': b => { removeFile(b.key); return { message: 'Removed.' }; },
  'google/client': async b => { await local('google/client', { body: { id: need(b.id, 'The client ID', 300), secret: need(b.secret, 'The client secret', 300) } }); return { go: (await local('google/signin')).url }; },
  'google/start': async () => ({ go: (await local('google/signin')).url }),
  /** Called once after connecting. */
  'google/ready': async () => { log('Connected Google'); const m = await checkMail(); await runAgent('inbox'); await runAgent('marking'); return { message: `Connected. ${m}` }; },
  'google/stop': async () => { await local('google/signout'); await checkSignIn(); log('Disconnected Google'); return { message: 'Google disconnected.' }; },
  'outlook/client': async b => { await local('outlook/client', { body: { id: need(b.id, 'The application ID', 100), tenant: String(b.tenant ?? '').trim().slice(0, 100) } }); return { go: (await local('outlook/signin')).url }; },
  'outlook/start': async () => ({ go: (await local('outlook/signin')).url }),
  'outlook/ready': async () => { log('Connected Outlook'); const m = await checkMail(); await runAgent('inbox'); return { message: `Connected. ${m}` }; },
  'outlook/stop': async () => { await local('outlook/signout'); await checkSignIn(); log('Disconnected Outlook'); return { message: 'Outlook disconnected.' }; },
  phone: async b => { await local('phone', { body: { on: !!b.on } }); await checkSignIn(); log(b.on ? 'Turned on phone access' : 'Turned off phone access'); return { message: b.on ? '' : 'Phones can no longer open the app.' }; },
  older: b => older(withFound(), b),
  'person/emails': b => person(withFound(), need(b.email, 'The email address', 200)),
  /** Reads one page of old emails and says whether there are more. The screen keeps asking until there are none. */
  'older/sort': async b => {
    if (!own()) throw new UserError('This is the made-up school. Connect your own email to sort your older emails.');
    if (!mailLinked()) throw new UserError('Connect your email in Settings first.');
    if (!PERIODS.includes(Number(b.days))) throw new UserError('Choose how far back to go.');
    return sortOlder({ days: Number(b.days), next: b.next }, school());
  },
  'older/read': b => readOlder(b.key),
  'older/reply': async b => {
    if (!config.ai) throw new UserError('Sign in with ChatGPT first, so it can write a reply.');
    const input = await takeOlder(b.key), r = await runAgent('inbox', { manual: true }), i = listItems(x => x.agent === 'inbox' && x.key === `email:${input.id}`)[0];
    return { id: i?.id, message: i ? 'The reply is ready to check.' : r.errors[0] ?? 'Added. The reply will be ready soon.' };
  },
  'older/clear': () => { saveOlder([]); return { message: 'The list is empty. Your emails themselves are untouched.' }; },
  check: async () => {
    let m = '';
    if (mailLinked()) { m = await checkMail(); if (googleLinked()) await runAgent('marking'); }
    const r = await runAgent('inbox', { manual: true });
    return { message: [m || (r.made ? `${r.made} new.` : own() ? 'Nothing new. Link your email in Settings, or paste one in.' : 'Nothing new. This is the made-up school.'), ...r.errors].join(' ') };
  },
  marks: () => '\uFEFF' + [['Student', 'Class', 'Task', 'Mark', 'Out of', 'AI suggested', 'Feedback', 'Approved'], ...D.marks.map(m => [m.student, m.class, m.piece, m.mark, m.max, m.suggested ?? '', m.feedback, m.at])].map(r => r.map(cell).join(',')).join('\r\n'),
  /** Everything except sign-ins, to move to another computer. */
  backup: async () => { await flush(); const { title, instructions: i } = device; return JSON.stringify({ app: 'your-job-for-you', version: VERSION, device: { title, instructions: i }, school: D }); },
  restore: async b => {
    let x; try { x = JSON.parse(b.text); } catch { /* reported below */ }
    if (x?.app !== 'your-job-for-you' || x.version !== VERSION || !Array.isArray(x.school?.items)) throw new UserError('That is not a backup from this app.');
    const { title, instructions: i } = x.device ?? {};
    await store.write('real', x.school); await saveDevice({ title, instructions: i, mode: 'real' });
    return { reload: true, discard: true };
  },
  wipe: async () => { const { told } = await store.wipe(); if (!told) alert(UNTOLD); return { reload: true, discard: true }; },
};
export { flush, setFiles };
