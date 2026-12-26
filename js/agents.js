import { lastFeedback, listInputs, listItems, taskRubrics, setting } from './db.js';
import { config, daysUntil, schoolNow } from './config.js';
import { matchRubric, matchTaskRubric } from './school.js';
import { pastFor, readPast } from './older.js';
import { whoIs } from './people.js';
import { corrections, examplesFor } from './learn.js';
import { getExpert, levelOf, levelWarnings, reading, yearIn } from './experts.js';
import { agenda, readEvents } from './schedule.js';
import { clubs, courseFor, optionCounts, supportDept, supported } from './subjects.js';
import { homeworkPlan } from './homework.js';
import { awayNow, lessonKey, lessons, readAbsence } from './absence.js';

const S = { type: 'string' };
const obj = p => ({ type: 'object', properties: p, required: Object.keys(p) });
const list = items => ({ type: 'array', items });

const DOC = obj({ summary: S, document: S, checks: list(S) });
export const RUBRIC = obj({ rubric: list(obj({ code: S, name: S, max: { type: 'integer' }, bands: S })) });
/** Anything students will do must come with a rubric. An agent with `makes` can't be approved without one. */
const WORK = obj({ ...DOC.properties, ...RUBRIC.properties });
const lines = a => a.map(x => `- ${x}`).join('\n');
const weekOf = d => { const x = new Date(d + 'T00:00Z'); x.setUTCDate(x.getUTCDate() - (x.getUTCDay() + 6) % 7); return x.toISOString().slice(0, 10); };
const num = v => v === '' || v == null || Number.isNaN(Number(v)) ? null : Number(v);

/** Builds an agent that writes a document from the department's files. `gather` does the facts in code. */
const documentAgent = a => ({
  kind: 'document', schema: a.makes ? WORK : DOC, draftField: 'document', factual: true, ...a,
  collect(s) {
    const today = schoolNow().date;
    return a.gather(s, today).map(j => ({ priority: 'normal', key: `${j.slug}:${a.every === 'day' ? today : weekOf(today)}`, ...j }));
  },
  toItem: (out, job) => ({
    action: a.action ?? 'save_doc', priority: job.priority, title: job.title, summary: out.summary,
    draft: out.document, source: job.facts, meta: { warnings: out.checks, ...(a.makes && { rubric: tidyRubric(out.rubric) }), ...job.meta },
  }),
  demo: job => ({ summary: job.demo.summary, document: job.demo.document, checks: job.demo.checks ?? [], ...(job.demo.rubric && { rubric: job.demo.rubric }) }),
});

const gapStudents = s => s.students.map(x => ({ ...x, l: num(x.latest), p: num(x.previous), t: num(x.target) }))
  .filter(x => x.l != null && x.t != null && (x.t - x.l >= 10 || (x.p != null && x.p - x.l >= 8)));

/** What a student's own approved marks show, skill by skill, from their last three pieces. Empty until some are approved. */
function skillsShown(x) {
  const same = (a, b) => (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase();
  const done = listItems(i => i.agent === 'marking' && i.status === 'done' && i.meta.marks && same(i.meta.student, x.name) && (!i.meta.class || !x.class || same(i.meta.class, x.class))).slice(-3);
  return done.map(i => `\n  Approved marks for "${i.meta.piece}": ${i.meta.marks.map(m => `${m.name} ${m.mark}/${m.max}`).join(', ')}`).join('');
}
/** Gives every criterion its own code and a usable maximum, so marks can always be matched to it. */
const tidyRubric = (rubric = []) => rubric.map((c, i, all) => ({
  name: c.name, bands: c.bands, max: Math.max(1, Math.min(100, Math.round(c.max) || 1)),
  code: c.code && all.findIndex(x => x.code === c.code) === i ? c.code : `R${i + 1}`,
}));

/** Shown in the made-up school when someone asks for work, so they can see each step. ChatGPT writes the real thing. */
function exampleWork(q, year, x, read) {
  const old = year >= 12, exam = year >= 10 && !old, writing = /english|literature|drama/i.test(`${x?.course ?? ''} ${x?.name ?? q.course}`), topic = q.topic, key = topic.toLowerCase().match(/[a-z]{5,}/g) ?? [];
  const from = read?.docs.map(d => ({ name: d.name, text: d.text.split(/\n\n+/).find(p => key.some(k => p.toLowerCase().includes(k))) })).find(d => d.text);
  const tasks = !writing ? [`Write down three things you already know about ${topic}.`, 'Give one example, and explain it to a partner.', 'Answer a question on this step by step. Show how you got there.', old || exam ? 'Give a reason for and against, then decide which is stronger.' : 'Write one question you still have. How could you find out?'] : old ? ['Write one sentence that sums up your view.', 'Choose two short passages that support it and one that challenges it.', 'Explain how form or structure shapes the reader\u2019s response in one of them.', 'Write a paragraph that argues with a different reading.']
    : exam ? ['List three things you already know.', 'Find two short quotations that would help you answer a question on this.', 'Choose one word from a quotation. What does it suggest, and why might the writer have chosen it?', 'Plan an essay in five minutes, then write the first paragraph.']
    : ['Talk to a partner. What do you already know?', 'Find or think of one good example. Write it down.', 'Finish this sentence: "This makes me picture... because..."', 'Write three sentences of your own. Use one word from the word bank.'];
  return {
    summary: x ? `An example made by ${x.name} for Year ${year}.${from ? ` It used "${from.name}".` : ''}` : `An example for Year ${year}.`,
    document: `${topic}\nYear ${year} ${q.type.toLowerCase()}\n\nName:                         Date:\n\n${tasks.map((t, n) => `${n + 1}. ${t} (${n === 3 ? 4 : 2} marks)`).join('\n\n')}`,
    teacher_notes: `This is an example, so you can see how it works. ChatGPT writes the real one once you sign in.${from ? `\n\nWhat the expert found in "${from.name}"\n${from.text}` : ''}${x?.notes ? `\n\nWhat it always does\n${x.notes}` : ''}`,
    checks: [], rubric: [{ code: 'R1', name: 'Finding and choosing', max: 4, bands: '3-4: chooses well and says why. 1-2: makes a simple choice.' }, { code: 'R2', name: 'Explaining and writing', max: 6, bands: '5-6: clear and developed. 3-4: clear in places. 1-2: a simple attempt.' }],
  };
}
const total = (list, k) => list.reduce((a, m) => a + m[k], 0);
/** The gap at which two markers' totals are too different to choose between: a tenth of the marks. */
const WIDE = max => Math.max(2, Math.ceil(max / 10));
export const farApart = (one, two, criteria) => {
  const pairs = criteria.map(c => ({ max: c.max, a: one?.find(x => x.code === c.code)?.mark, b: two?.find(x => x.code === c.code)?.mark }));
  return pairs.every(p => Number.isFinite(p.a) && Number.isFinite(p.b)) && Math.abs(total(pairs, 'a') - total(pairs, 'b')) >= WIDE(total(pairs, 'max'));
};
/** What to call someone: the name they signed with, or their first name if their address shows which part is the surname, as in p.nair. Null if neither is clear. */
export const signedAs = (name, body, email = '') => {
  if (/\b(office|team|department|reception|admin|desk|school)\b/i.test(name)) return null; // not a person
  const words = String(name).trim().split(/\s+/), parts = words.flatMap((_, a) => words.slice(a).map((_, b) => words.slice(a, a + b + 1).join(' '))).filter(p => p.length > 1 && p !== words.join(' ') && p !== words.at(-1));
  const ends = String(body).split(/^(?:from:|-{2,}|on .* wrote:)/im)[0].split(/[\n.,!?]+/).map(x => x.trim().toLowerCase()).filter(Boolean).slice(-4);
  return parts.sort((a, b) => b.length - a.length).find(p => ends.includes(p.toLowerCase())) ?? (words.length > 1 && email.split('@')[0].toLowerCase().split(/[._-]/).slice(1).at(-1) === words.at(-1).toLowerCase() ? words.slice(0, -1).join(' ') : null);
};
/** Calls a parent's own child what the parent calls them, not by their full name. */
const shortNames = (text, job) => (job.kids ?? []).reduce((t, full) => {
  if (job.body.includes(full)) return t; const w = full.split(/\s+/), used = w.map((_, n) => w.slice(0, w.length - n).join(' ')).find(x => job.body.includes(x)) ?? w[0];
  return t.replaceAll(full, used);
}, text);
/** Someone suggests a meeting at a time, but nothing was picked up from it. */
const missedTime = t => /\b\d{1,2}([.:]\d\d)?\s?(am|pm)\b/i.test(t) && /\b(meet|meeting|briefing|training)\b/i.test(t);
const CLUB = /\b(clubs?|activit(y|ies)|ccas?|after[- ]school|competitions?|olympiad|debat(e|es|ing)|award|dofe)\b/i, OPTION = /\b(options?|choices?|choos(e|ing)|a-?levels?|gcses?|igcses?|exam boards?|sixth form|epq|subjects? (offered|available))\b/i;
const COMPLAINT = /\bcomplain(t|ts|ing)?\b|\bgrievance|\bdisciplinary/i;
export const agents = [
  {
    id: 'inbox', name: 'Emails', kind: 'input', input: 'email', every: 'poll', personal: true, draftField: 'reply', factual: true,
    does: 'Reads and sorts every email from parents, students, staff and others, drafts a calm reply, and lists what you need to do.',
    schema: obj({ category: S, urgent: { type: 'boolean' }, summary: S, scam: { type: 'boolean' }, reply: S, welfare_concern: S,
      actions: list(obj({ text: S, button: { type: 'string', enum: ['none', 'create_work'] }, topic: S })),
      absence: obj({ away: { type: 'boolean' }, from: S, to: S, lessons: list(obj({ date: S, period: S, class: S, topic: S, text: S })) }),
      events: list(obj({ title: S, date: S, start: S, end: S, place: S, change: { type: 'string', enum: ['new', 'moved', 'cancelled'] } })), next_meeting: S, wants_to_meet: { type: 'boolean' } }),
    prepare: readPast,
    collect: s => listInputs('email').map(m => {
      const { kind: from, how, sure } = whoIs(s, m), at = m.from_email.toLowerCase();
      // Only a parent, a student or a known colleague gets any student's records, never a guess or an outsider.
      const earlier = pastFor(m), about = s.students.filter(x => from === 'parent' ? x.parent_email?.toLowerCase() === at : from === 'student' ? x.student_email?.toLowerCase() === at : from === 'staff' && sure && `${m.subject} ${m.body}`.includes(x.name));
      const person = from === 'staff' && (s.staff.find(x => x.email.toLowerCase() === at) ?? { name: m.from_name, role: setting('roles', {})[at] });
      return {
        key: `email:${m.id}`, from, title: m.subject || '(no subject)', names: [m.from_name, ...(CLUB.test(`${m.subject} ${m.body}`) ? s.clubs.map(c => c.leader).filter(Boolean) : [])], text: `${m.subject}\n${m.body}`,
        facts: `From: ${m.from_name} <${m.from_email}>\nSubject: ${m.subject}\n\n${m.body}`,
        payload: {
          email: { from: m.from_name, subject: m.subject, body: m.body, ...(m.received && { sent_on: new Date(m.received).toLocaleDateString('en-CA', { timeZone: config.tz }) }) },
          ...(earlier.length && { earlier_emails: earlier.map(({ key, ...x }) => x) }),
          sender: { type: from, ...(person?.role && { role: person.role }) },
          [from === 'student' ? 'this_student' : 'students_concerned']: about.map(({ name, year, class: c, teacher, course, target, latest }) => ({ name, year, class: c, teacher, course, target_percent: target, latest_percent: latest })),
          ...(from === 'staff' && { curriculum_plan: s.curriculum, cover_needed: s.cover }),
          upcoming_deadlines: s.deadlines.filter(d => daysUntil(d.date) >= 0).slice(0, 8),
          ...(CLUB.test(`${m.subject} ${m.body}`) && s.clubs.length && { clubs: clubs(s).map(({ flags, places, signed_up, ...c }) => ({ ...c, ...(from === 'staff' ? { places, signed_up, to_sort_out: flags } : places != null && signed_up != null && { full: signed_up >= places }) })) }),
          ...(OPTION.test(`${m.subject} ${m.body}`) && s.courses.length && { courses_offered: s.courses }),
        },
        email: { to: m.from_email, subject: /^re:/i.test(m.subject) ? m.subject : `Re: ${m.subject}`, threadId: m.threadId, messageId: m.messageId, received: m.received, via: m.key?.match(/^(gmail|outlook):/)?.[1], ...(m.at && { at: m.at }), earlier }, kids: from === 'parent' ? [...new Set(about.map(x => x.name))] : [],
        person, known: sure, how, body: m.body, sample: m.sample, sent: schoolNow(m.received ? new Date(m.received) : undefined).date,
      };
    }),
    toItem(out, job) {
      // Only a known teacher is marked as away. If the app is only guessing that it's a teacher, the user is asked first.
      const { absence, problem } = out.absence?.away && job.person ? readAbsence(out.absence, job.person, job.key) : {};
      // Nothing about a worry over someone's safety goes on a schedule or an agenda.
      // Answering a scam only tells the sender that someone reads the address, so there is nothing to send. A known sender may have been copied or hacked, so that one stays with the user.
      const scam = out.scam && !out.welfare_concern, stop = scam && !job.known;
      const events = out.welfare_concern || scam ? [] : readEvents(out.events, job), raise = !out.welfare_concern && job.person && job.known && out.next_meeting?.trim();
      const first = ['staff', 'student'].includes(job.from) && signedAs(job.names[0], job.body, job.email.to), named = first ? ['Dear', 'Hi', 'Hello'].reduce((t, hi) => t.startsWith(`${hi} ${job.names[0]},`) ? `${hi} ${first}${t.slice(hi.length + 1 + job.names[0].length)}` : t, out.reply) : out.reply, reply = shortNames(named, job);
      const top = reply.split(/\n(?=kind regards|best wishes|many thanks)/i)[0], odd = /\b(?:the|my|these) (?:sources|supplied (?:files|documents))\b|\bthe Deputy Head\b/i.exec(top);
      return {
      action: stop ? 'acknowledge' : 'send_email', priority: out.urgent || out.welfare_concern || scam ? 'urgent' : 'normal', title: job.title, summary: out.summary,
      draft: stop ? '' : reply, source: job.facts,
      meta: {
        ...job.email, category: out.category, from: job.from, ...(absence && (job.known ? { absence } : { maybe_away: absence })), actions: out.actions.filter(a => a.text.trim()), ...(events.length && { events }), ...(raise && { raise }), ...(out.wants_to_meet && !out.welfare_concern && { meet: true }),
        warnings: [
          scam && `This looks like a scam. Don\u2019t reply, open its links, pay anything or give a password. ${stop ? 'No reply was written. If you know it\u2019s genuine, answer it from your own email.' : 'It seems to come from someone you know, so check with them in person or by phone first.'}`,
          !stop && COMPLAINT.test(`${out.category} ${job.email.subject}`) && 'This looks like a complaint. Some schools don\u2019t let AI help with complaints, so check your school\u2019s rule. Follow its complaints policy, and make the reply your own.',
          !stop && !events.length && !absence && !out.welfare_concern && ['staff', 'other'].includes(job.from) && missedTime(job.body) && 'This email gives a time for a meeting, but it wasn\u2019t added to your schedule. If you need to go, add it under Schedule.',
          !stop && odd && `The reply says \u201c${odd[0]}\u201d, which sounds odd coming from you. Reword that sentence before you send it.`, problem, !absence && job.known && job.person && awayNow(job.person.name) && `${job.person.name} is marked as away. If that has changed, choose Not away in Cover.`, out.welfare_concern && `Possible welfare concern: ${out.welfare_concern} Follow the school's safeguarding procedure first. A reply does not replace it.`,
          !job.known && `This address is not in your school files (${job.how.replace(/^./, x => x.toLowerCase())}). Check who they are before sharing anything.`,
        ].filter(Boolean),
      },
      };
    },
    demo: job => job.sample,
  },
  {
    id: 'marking', name: 'Marking', kind: 'input', input: 'work', every: 'poll', personal: true, draftField: 'feedback',
    does: 'Marks work in any subject against your criteria, quoting evidence for each mark.',
    schema: obj({
      summary: S,
      objectives: list(obj({ code: S, mark: { type: 'integer' }, evidence: S, reason: S })),
      feedback: S, confidence: { type: 'string', enum: ['low', 'medium', 'high'] }, authenticity_note: S, welfare_concern: S,
    }),
    collect: (s, made = taskRubrics()) => listInputs('work').map(w => {
      const own = matchTaskRubric(made, w), rubric = own ?? matchRubric(s.rubrics, `${w.course} ${w.piece}`), before = lastFeedback(w.student, w.class);
      const shown = rubric ? examplesFor(rubric, w.text) : { names: [], given: [] }, learned = rubric && corrections(rubric.name);
      return {
        key: `work:${w.id}`, title: `${w.student}: ${w.piece}`, names: [w.student, ...shown.names], text: w.text,
        facts: `${w.student}, ${w.class}\n${w.course}\nTask: ${w.piece}\n\n${w.text}`, rubric, work: w, sample: w.sample,
        problem: !rubric && `No marking criteria match "${w.course}". Add them to your rubrics file in Settings.`,
        payload: { course: w.course, ...(courseFor(s, w.course, yearIn(`Year ${w.class}`))?.exam_board && { exam_board: courseFor(s, w.course, yearIn(`Year ${w.class}`)).exam_board }), task: w.piece, criteria: rubric?.criteria, guidance: rubric?.guidance, student_work: w.text, ...(own && { task_as_set: own.task, teacher_notes: own.notes }), ...(before && { last_feedback: before }), ...(shown.given.length && { marked_examples: shown.given }), ...(learned?.notes.length && { past_corrections: learned.notes }) },
      };
    }),
    toItem(out, job) {
      const norm = t => t.toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/\s+/g, ' ').replace(/^["'\s]+|["'.\s]+$/g, '');
      const essay = norm(job.work.text), warnings = [];
      const marks = job.rubric.criteria.map(c => {
        const o = out.objectives.find(x => x.code === c.code);
        if (!o) { warnings.push(`No mark was suggested for ${c.code}. Add one yourself.`); return { code: c.code, name: c.name, max: c.max, mark: 0, evidence: '', reason: '' }; }
        const mark = Math.max(0, Math.min(c.max, Math.round(o.mark)));
        const found = norm(o.evidence) && essay.includes(norm(o.evidence));
        if (!found) warnings.push(`The quotation given for ${c.code} is not in the student's work, so check that mark closely.`);
        return { code: c.code, name: c.name, max: c.max, mark, evidence: o.evidence, reason: o.reason, found: !!found };
      });
      // A second, separate mark. A wide gap means the piece is hard to place, so the teacher should look closely.
      let twice;
      if (out.second === null) warnings.push('The second mark could not run, so this was marked only once.');
      else if (out.second) {
        for (const m of marks) { const o = out.second.find(x => x.code === m.code); if (Number.isFinite(o?.mark)) m.second = Math.max(0, Math.min(m.max, Math.round(o.mark))); }
        if (marks.every(m => m.second != null)) {
          const add = k => marks.reduce((a, m) => a + m[k], 0), first = add('mark'), second = add('second'), max = add('max'), apart = marks.filter(m => Math.abs(m.mark - m.second) >= Math.max(2, Math.ceil(m.max / 4)));
          twice = { first, second, max };
          const third = Array.isArray(out.third) && marks.every(m => Number.isFinite(out.third.find(x => x.code === m.code)?.mark)) ? out.third : null;
          if (third) {
            for (const m of marks) {
              const o = third.find(x => x.code === m.code), last = Math.max(0, Math.min(m.max, Math.round(o.mark))), middle = [m.mark, m.second, last].sort((a, b) => a - b)[1];
              if (middle !== m.mark) m.reason = (middle === m.second ? out.second.find(x => x.code === m.code) : o).reason || m.reason;
              m.mark = middle;
            }
            twice.third = third.reduce((a, x) => a + (marks.some(m => m.code === x.code) ? Math.round(x.mark) : 0), 0);
            warnings.unshift(`The first two marks were far apart (${first} and ${second} out of ${max}), so it was marked a third time (${twice.third}). The middle mark for each skill is shown. Read this one closely.`);
          } else if (Math.abs(first - second) >= WIDE(max)) warnings.unshift(`Marked twice, and the totals were far apart: ${first} and ${second} out of ${max}. Read this one closely.`);
          else if (apart.length) warnings.unshift(`Marked twice. The marks for ${apart.map(m => `${m.code} (${m.mark} and ${m.second})`).join(' and ')} were far apart, so check those.`);
          // Neither marker is more right than the other, so meet in the middle. A half goes to the first, whose reason is shown.
          if (!third) { for (const m of marks) m.mark = m.mark > m.second ? Math.ceil((m.mark + m.second) / 2) : Math.floor((m.mark + m.second) / 2); if (add('mark') !== first) twice.between = true; }
        } else warnings.push('The second mark was incomplete, so treat this as marked once.');
      }
      if (job.work.formal || job.work.coursework) warnings.unshift('This counts towards a result. Some schools don\u2019t let AI help mark work like this, so check your school\u2019s rule. Treat these marks as a second opinion.');
      if (out.confidence === 'low') warnings.push('The agent was not confident in these marks.');
      if (out.authenticity_note) warnings.push(`Worth a conversation: ${out.authenticity_note}`);
      if (out.welfare_concern) warnings.unshift(`Possible welfare concern: ${out.welfare_concern} Follow the school's safeguarding procedure.`);
      return {
        action: 'record_mark', priority: out.welfare_concern ? 'urgent' : 'normal', title: job.title, summary: out.summary,
        draft: out.feedback, source: job.facts,
        meta: { marks, ...(twice && { twice }), confidence: out.confidence, coursework: !!job.work.coursework, ...(job.work.formal && { formal: true }), criteria: job.rubric.name, course: job.work.course, student: job.work.student, class: job.work.class, piece: job.work.piece, warnings },
      };
    },
    demo: job => job.sample,
  },
  {
    id: 'resources', name: 'Student work writer', kind: 'input', input: 'request', makes: true, every: 'poll', personal: false, draftField: 'document',
    does: 'Writes worksheets, essay questions, homework, quizzes and mock papers from your curriculum.',
    schema: obj({ summary: S, document: S, teacher_notes: S, checks: list(S), ...RUBRIC.properties }),
    collect: s => listInputs('request').map(q => {
      const words = `${q.topic} ${q.course}`.toLowerCase(), x = getExpert(q.expert), year = q.year ?? yearIn(q.course), read = x?.docs.length ? reading(x, q.topic) : null;
      const units = s.curriculum.filter(u => (!year || !yearIn(u.year) || yearIn(u.year) === year) && (words.includes(u.unit.toLowerCase()) || words.includes(u.text.toLowerCase()) || q.course.includes(u.year)));
      const rubric = matchRubric(s.rubrics, q.course), board = year >= 10 && courseFor(s, q.course, year)?.exam_board;
      return {
        key: `request:${q.id}`, title: `${q.type}: ${q.topic}`, text: '', sample: q.sample ?? exampleWork(q, year, x, read), year, expert: x && { id: x.id, name: x.name },
        like: i => (i?.meta.expert?.id ?? null) === (x?.id ?? null) && (i?.id ?? 0) > (x?.since ?? -1),
        gaps: q.sample || q.curriculum ? [] : x ? !read ? [`${x.name} has no documents yet, so this wasn\u2019t based on your curriculum.`] : read.found ? [] : [`None of ${x.name}\u2019s documents mention \u201c${q.topic}\u201d. Check that it belongs in this year\u2019s curriculum.`] : year && !units.length ? [`No expert was chosen and your files have no unit for this, so it wasn\u2019t based on your Year ${year} curriculum.`] : [],
        facts: `${q.type} for ${q.course}${x ? `\nMade by ${x.name}` : ''}\nTopic: ${q.topic}\n${q.notes || ''}${q.curriculum ? `\n\nCurriculum you gave\n${q.curriculum}` : ''}`,
        payload: {
          request: { type: q.type, course: q.course, ...(year && { year: `Year ${year}`, level: levelOf(year) }), ...(board && { exam_board: board }), topic: q.topic, notes: q.notes, ...(q.support && { adapt_for_learning_support: true }) },
          ...(x?.notes && { about_this_year_group: x.notes }), ...Object.fromEntries((read?.docs ?? []).map(d => [`Curriculum document: ${d.name}`, d.text])),
          ...(q.curriculum && { curriculum_supplied: q.curriculum }), ...(units.length && { curriculum_plan: units }),
          ...(rubric && { marking_criteria: { criteria: rubric.criteria, guidance: rubric.guidance } }),
        },
      };
    }),
    toItem: (out, job) => ({
      action: 'save_doc', priority: 'normal', title: job.title, summary: out.summary, draft: out.document, source: job.facts,
      meta: {
        teacher_notes: out.teacher_notes, course: job.payload.request.course, year: job.year, ...(job.expert && { expert: job.expert }), rubric: tidyRubric(out.rubric),
        warnings: [...job.gaps, ...levelWarnings(job.year, [out.document, out.teacher_notes, ...(out.rubric ?? []).map(c => `${c.code} ${c.name} ${c.bands}`)].join('\n')), ...out.checks],
      },
    }),
    demo: job => job.sample,
  },
  documentAgent({
    id: 'reteach', makes: true, factual: false, name: 'Whole-class feedback', every: 'day', at: '16:00', personal: true,
    does: 'Turns a class\u2019s approved marks into a one-page plan for what to teach again.',
    gather() {
      const done = listItems(i => i.agent === 'marking' && i.status === 'done' && i.meta.marks), recent = i => Date.now() - new Date(i.decided) < 864e5;
      return Object.values(Object.groupBy(done, i => `${i.meta.class}|${i.meta.piece}`)).filter(g => g.length > 1 && g.some(recent)).map(g => {
        const { class: c, piece } = g[0].meta, sums = {};
        for (const m of g.flatMap(i => i.meta.marks)) { const x = sums[m.code] ??= { name: m.name, got: 0, max: 0 }; x.got += m.mark; x.max += m.max; }
        const skills = Object.entries(sums).map(([code, x]) => ({ code, name: x.name, pc: Math.round(x.got / x.max * 100) })).sort((a, b) => a.pc - b.pc), low = skills[0], top = skills.at(-1);
        const facts = `${c}: ${piece}\nPieces marked: ${g.length}\n\nAverage by skill\n${lines(skills.map(x => `${x.name} (${x.code}): ${x.pc}%`))}\n\nFeedback given\n${g.map(i => i.draft).join('\n\n')}`;
        return { slug: `reteach-${c}-${piece}`, title: `Next lesson for ${c}: ${piece}`, facts, names: g.map(i => i.meta.student), meta: { course: c || piece, year: yearIn(c) }, demo: {
          rubric: [{ code: 'R1', name: 'Improving the sentence', max: 4, bands: '3-4: the new sentence explains one exact detail. 1-2: the sentence has changed, but the detail is only named.' }],
          summary: `Based on ${g.length} pieces, ${low.name.toLowerCase()} needs teaching again first.`,
          document: `Next lesson: ${c}\n${piece}\n\nWhat went well\n${top.name} was the strongest skill, at ${top.pc}% on average.\n\nWhat to teach again\n${low.name}, at ${low.pc}% on average. Students may be naming a point without explaining it. Show how a single detail can carry a whole sentence of explanation.\n\nShow this example\n"The house is described as holding its breath. A house can't breathe, so the writer makes the silence feel alive, as if something is waiting."\n\nDo it now (12 minutes)\nFind the weakest sentence in your second paragraph. Rewrite it so that it explains one detail in the way the example does.\n\nCheck\nWhich word did you choose, and what does it make the reader feel?\n\nStretch\nOffer a second reading of the same detail.`,
          checks: g.length < 8 ? [`This is based on only ${g.length} pieces of work, so treat it as a first impression.`] : [] } };
      });
    },
  }),
  documentAgent({
    id: 'moderation', name: 'Moderation', every: 'Wed 07:00', personal: true,
    does: 'Compares double-marked samples and flags teachers whose marking has drifted.',
    gather(s) {
      const by = Object.groupBy(s.moderation.filter(m => num(m.mark) != null && num(m.second_mark) != null), m => m.teacher);
      const rows = Object.entries(by).map(([teacher, ms]) => {
        const d = ms.map(m => (m.mark - m.second_mark) / m.max * 100);
        const avg = d.reduce((a, b) => a + b, 0) / d.length;
        return { teacher, scripts: ms.length, avg: Math.round(avg * 10) / 10, worst: ms.filter(m => Math.abs(m.mark - m.second_mark) / m.max > .1) };
      });
      if (!rows.length) return [];
      const facts = rows.map(r => `${r.teacher}: ${r.scripts} scripts, on average ${Math.abs(r.avg)} points ${r.avg >= 0 ? 'above' : 'below'} the second marker (as % of the paper).${r.worst.length ? ` More than 10% apart: ${r.worst.map(w => `${w.student} (${w.mark} v ${w.second_mark}/${w.max})`).join(', ')}.` : ''}`);
      const out = rows.filter(r => r.worst.length);
      return [{ slug: 'moderation', title: 'Moderation notes', facts: lines(facts), priority: 'normal', demo: {
        summary: `${out.length} of ${rows.length} teachers have scripts more than 10% away from the second marker.`,
        document: `Moderation notes\n\nWhat the sample shows\n${lines(facts)}\n\nTo discuss together\n${lines(out.flatMap(r => r.worst.map(w => `${w.student}: ${w.piece}`)))}\n\nStandardisation activity\nEveryone marks one agreed script without seeing earlier marks, then compares reasons criterion by criterion before any marks are changed.`,
        checks: ['Small samples can mislead. Look at the scripts before drawing conclusions.'] } }];
    },
  }),
  documentAgent({
    id: 'progress', name: 'Progress and intervention', every: 'Mon 07:00', personal: true,
    does: 'Finds students below target or dropping, and drafts a support plan.',
    gather(s) {
      const g = gapStudents(s); if (!g.length) return [];
      const facts = lines(g.map(x => `${x.name}, ${x.class}, ${x.course}, taught by ${x.teacher}: latest ${x.l}%, previous ${x.p ?? '?'}%, target ${x.t}%${skillsShown(x)}`));
      return [{ slug: 'progress', title: `${new Set(g.map(x => x.name)).size} students to support`, facts, demo: {
        summary: `${new Set(g.map(x => x.name)).size} students are 10 or more points below target, or have dropped by 8 or more.`,
        document: `Support plan\n\nStudents\n${facts}\n\nNext four weeks\n- Class teacher holds a ten-minute conversation with each student and agrees one target.\n- Weekly small-group session on one exact gap, using work from the student's own book.\n- Re-assess with one timed response in week four.\n\nReview\nBring the results to the first Heads of Department meeting after week four.`,
        checks: ['Check with pastoral staff for anything you should know before contacting home.'] } }];
    },
  }),
  documentAgent({
    id: 'support', name: 'Learning support plans', every: 'Mon 07:00', personal: true, once: true,
    does: 'Writes a one-page plan of what helps each student with learning support, when their review is coming up.',
    gather: s => supported(s).filter(x => !x.review_date || (daysUntil(x.review_date) >= -14 && daysUntil(x.review_date) <= 21)).slice(0, 8).map(x => {
      const rows = s.students.filter(y => y.name.toLowerCase() === x.name.toLowerCase()), helps = x.what_helps.split(/;\s*|\n/).filter(Boolean);
      const facts = `${x.name}, Year ${x.year}\nNeed: ${x.need || 'not recorded'}\nWhat helps\n${lines(helps) || '- Not recorded'}\nExam arrangements: ${x.exam_arrangements || 'none recorded'}\nReview: ${x.review_date || 'no date set'}\nLead: ${x.lead || 'not recorded'}${rows.length ? `\n\nLatest marks\n${lines(rows.map(y => `${y.course}: ${y.latest}%, target ${y.target}%`))}` : ''}`;
      return { key: `support:${x.name}:${x.review_date || 'none'}`, title: `Support plan: ${x.name}`, facts, names: [x.name, x.lead].filter(Boolean), priority: 'normal', meta: { folder: supportDept(x) }, demo: {
        summary: `What helps ${x.name.split(' ')[0]} in lessons, ready for the review${x.review_date ? ` on ${x.review_date}` : ''}.`,
        document: `Support plan: ${x.name}\nYear ${x.year}\n\nWhat helps in lessons\n${lines(helps)}\n\nIn different subjects\n- Reading and writing: share the text or notes before the lesson.\n- Maths: one worked example to keep in view.\n- Science and practical work: steps written in order, ticked off one at a time.\n\nIn tests and exams\n${x.exam_arrangements || 'No arrangement is recorded.'}\n\nFor the review\n- Which of these is helping most?\n- Where is it hardest to use?\n- What would ${x.name.split(' ')[0]} like us to change?`,
        checks: ['Private. Share it only with staff who teach this student.', ...(x.exam_arrangements && /check|pending|applied/i.test(x.exam_arrangements) ? ['Exam arrangements are not confirmed yet. Ask the exams officer.'] : [])] } };
    }),
  }),
  documentAgent({
    id: 'reports', name: 'Reports and references', every: 'Fri 07:00', personal: true,
    does: 'Drafts end-of-term report comments, one class at a time.',
    gather: s => Object.entries(Object.groupBy(s.students, x => x.class)).map(([c, xs]) => {
      const facts = lines(xs.map(x => `${x.name}: latest ${x.latest}%, previous ${x.previous}%, target ${x.target}%${skillsShown(x)}`));
      return { slug: `reports-${c}`, title: `Report comments: ${c}`, facts, demo: {
        summary: `Draft comments for ${xs.length} students in ${c}.`,
        document: xs.map(x => `${x.name}\n${x.name.split(' ')[0]}'s latest assessment was ${x.latest}%, against a target of ${x.target}%. ${+x.latest >= +x.target ? 'This is on or above target and shows secure control of the course.' : 'There is still ground to make up before the exam.'} [teacher to add: a specific success from this term] [teacher to add: one thing to practise, and how].`).join('\n\n'),
        checks: ['Each comment needs a personal detail from the class teacher.'] } };
    }),
  }),
  documentAgent({
    id: 'curriculum', factual: false, name: 'Curriculum planner', every: 'Mon 07:00', personal: false,
    does: 'Reviews schemes of work and drafts the next unit that needs writing.',
    gather: s => s.curriculum.filter(u => /needed|review/i.test(u.status)).slice(0, 2).map(u => {
      const same = s.curriculum.filter(o => o !== u && o.year === u.year);
      const facts = `${u.year}, ${u.term}\nUnit: ${u.unit}\nText: ${u.text}\nLength: ${u.weeks} weeks\nStatus: ${u.status}\nNotes: ${u.notes}${same.length ? `\n\nOther units for ${u.year}, in the order listed\n${lines(same.map(o => `${o.term}: ${o.unit} (${o.text}, ${o.weeks} weeks)`))}` : ''}`;
      return { slug: `unit-${u.year}-${u.unit}`, title: `Scheme of work: ${u.unit}`, facts, demo: {
        summary: `A ${u.weeks}-week outline for ${u.year}, ready for your changes.`,
        document: `${u.unit}\n${u.year}, ${u.term}\n\nAim\nStudents read ${u.text} closely and write a sustained argument about it.\n\nOutline\n${Array.from({ length: +u.weeks }, (_, i) => `Week ${i + 1}: ${['Context and first responses', 'Character and voice', 'Structure and turning points', 'Themes and competing readings', 'Planning and writing an argument', 'Assessment and feedback'][i % 6]}`).join('\n')}\n\nAssessment\nOne timed essay in the final week.\n\nSupport and stretch\nVocabulary sheets and model paragraphs for support; a short critical essay for stretch.`,
        checks: ['Confirm the text and assessment objectives against your current syllabus.'] } };
    }),
  }),
  documentAgent({
    id: 'cover', makes: true, factual: false, name: 'Cover work', every: 'day', at: '06:30', personal: false,
    does: 'Writes a ready-to-use lesson when a teacher is away.',
    once: true, // one lesson, one draft: it is not written again each day
    gather: s => lessons(s).filter(c => { const d = daysUntil(c.date); return d >= 0 && d <= 14; }).filter(c => !listItems(i => i.agent === 'cover' && i.key.startsWith(`cover-${c.date}-${c.class}-${c.period}:`)).length).map(c => { // that was the key before version 0.5
      c = { ...c, topic: c.topic || 'the current topic', text: c.text || 'the class text', period: c.period || 'to confirm' };
      const year = c.class.match(/\d+/)?.[0], unit = s.curriculum.find(u => c.text && u.text.toLowerCase() === c.text.toLowerCase() && year && u.year.match(/\d+/)?.[0] === year);
      // The absent teacher's name stays out: the lesson does not need it.
      const facts = `${c.date}, period ${c.period}\nClass: ${c.class}\nTopic: ${c.topic}\nText: ${c.text}${unit ? `\nUnit they are studying: ${unit.unit} (${unit.year}, ${unit.term})` : ''}`;
      return { key: lessonKey({ ...c, period: c.period === 'to confirm' ? '' : c.period }), title: `Cover: ${c.class}, period ${c.period}`, priority: daysUntil(c.date) <= 1 ? 'urgent' : 'normal', facts, meta: { course: c.class, year: yearIn(c.class) }, demo: {
        rubric: [{ code: 'R1', name: 'Choosing details', max: 4, bands: '3-4: both details fit the topic well. 1-2: one detail fits, or both are general.' }, { code: 'R2', name: 'Explaining them', max: 6, bands: '5-6: explains clearly why both details matter. 3-4: explains one well. 1-2: mostly retells what happens.' }],
        summary: `A 60-minute lesson on ${c.topic} for ${c.date}.`,
        document: `Cover lesson: ${c.class}\n${c.date}, period ${c.period}\n\n0 to 5 minutes\nIn silence, write down three things you remember about ${c.text}.\n\n5 to 25 minutes\nRe-read the section you studied last lesson. Choose three details that matter to ${c.topic} and note why each matters.\n\n25 to 50 minutes\nWrite two paragraphs that use your best two details.\n\n50 to 60 minutes\nSwap with a partner. Underline the clearest sentence and suggest one improvement.\n\nCollect in\nThe two paragraphs, with names on.`,
        checks: [] } };
    }),
  }),
  documentAgent({
    id: 'homework', name: 'Homework timetable', every: 'Mon 07:00', personal: false, once: true,
    does: 'Spreads homework evenly across the week for each year group, and writes the timetable to share.',
    // Written again only when the list changes, so an approved timetable stays as it is.
    gather(s) {
      const plan = homeworkPlan(s.homework); if (!plan.length) return [];
      const text = plan.map(y => `${y.year}\n${y.nights.map(n => `${n.day}: ${n.items.map(i => `${i.subject} (${i.minutes} minutes${i.week ? `, week ${i.week}` : ''})`).join(', ') || 'No homework'}`).join('\n')}`).join('\n\n');
      const heavy = plan.flatMap(y => y.nights.filter(n => n.most > 90).map(n => `${y.year} has up to ${n.most} minutes on ${n.day}.`)), key = [...JSON.stringify(s.homework)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7).toString(36);
      return [{ key: `homework:${key}`, title: 'Homework timetable', facts: `${text}${heavy.length ? `\n\nHeavy nights\n${lines(heavy)}` : ''}`, demo: {
        summary: `Homework spread across the week for ${plan.map(y => y.year).join(' and ')}.`,
        document: `Homework timetable\n\nThis timetable spreads homework across the week, so that no night is too heavy. If homework often takes much longer than the time shown, please tell the form tutor.\n\nStarts: [to confirm]\n\n${text}\n\nNotes for teachers\n- Set work on the day shown. It is never due the next day.\n- Keep to the time given.\n- Say so when there is no homework.`,
        checks: heavy } }];
    },
  }),
  documentAgent({
    id: 'options', name: 'Option choices', every: 'Mon 07:00', personal: true, once: true,
    does: 'Counts the GCSE and A-level subjects students have chosen, and shows which classes are small and who still has to choose.',
    gather: s => optionCounts(s).map(y => {
      const facts = `Year ${y.year} choosing ${y.stage} subjects\nStudents on the list: ${y.students}\n\nHow many chose each subject\n${lines(y.counts.map(([c, n]) => `${c}: ${n}`)) || '- None yet'}\n\nNot chosen yet\n${lines(y.missing) || '- Nobody'}\n\nFewer subjects than most\n${lines(y.short) || '- Nobody'}\n\nSame subject twice\n${lines(y.twice) || '- Nobody'}\n\nNot on the courses list for next year\n${lines(y.unknown) || '- None'}`;
      const key = [...facts].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7).toString(36), small = y.counts.filter(([, n]) => n < 5);
      return { key: `options:${y.year}:${key}`, title: `Option choices: Year ${y.year}`, facts, names: s.options.map(x => x.name), priority: 'normal', demo: {
        summary: `${y.students - y.missing.length} of ${y.students} Year ${y.year} students have chosen their ${y.stage} subjects.`,
        document: `Option choices: Year ${y.year}\n\nWhere we are\n${y.students - y.missing.length} of ${y.students} students have chosen.\n\nSubjects\n${lines(y.counts.map(([c, n]) => `${c}: ${n}`))}\n\nSmall groups to discuss\n${lines(small.map(([c, n]) => `${c} (${n})`)) || '- None'}\n\nTo follow up\n${lines([...y.missing.map(n => `${n} has not chosen yet`), ...y.short.map(n => `${n} has chosen fewer than most`)]) || '- Nobody'}\n\nTo decide\n- Which small groups can run\n- Who will speak to the students above`,
        checks: [...y.twice.map(n => `${n} has the same subject twice.`), ...y.unknown.map(c => `${c} is not on your courses list for these years.`)] } };
    }),
  }),
  documentAgent({
    id: 'results', name: 'Results and improvement plan', every: 'Mon 07:00', personal: true,
    does: 'Reviews results once a month and drafts up to three priorities for the whole school.',
    gather(s, today) {
      const rows = s.students.map(x => ({ ...x, l: num(x.latest), t: num(x.target) })).filter(x => x.l != null && x.t != null); if (!rows.length) return [];
      const avg = a => Math.round(a.reduce((x, y) => x + y, 0) / a.length);
      const by = k => Object.entries(Object.groupBy(rows, x => x[k])).map(([n, xs]) => `${n}: average ${avg(xs.map(x => x.l))}%, average target ${avg(xs.map(x => x.t))}%, ${xs.filter(x => x.l >= x.t).length} of ${xs.length} on or above target`);
      const units = s.curriculum.filter(u => /needed|review/i.test(u.status)).map(u => `${u.year}, ${u.unit}: ${u.status}. ${u.notes}`), focus = [...new Set(s.staff.map(x => x.focus).filter(Boolean))];
      const facts = `By course\n${lines(by('course'))}\n\nBy year\n${lines(by('year').map(x => `Year ${x}`))}\n\nBy class\n${lines(by('class'))}\n\nUnits that need work\n${lines(units) || '- None'}\n\nWhat teachers are working on\n${lines(focus) || '- Not set'}\n\nOpen notes\n${lines(s.notes.map(n => `${n.title}: ${n.notes}`)) || '- None'}`;
      return [{ key: `results:${today.slice(0, 7)}`, title: 'Results review and improvement plan', facts, demo: {
        summary: `${rows.filter(x => x.l >= x.t).length} of ${rows.length} students are on or above target. Three priorities to consider.`,
        document: `Results review and improvement plan\n\nWhat the results show\n${lines(by('course'))}\n\nQuestions to look into\n- Which skill loses the most marks in each course?\n- Are the students below target finding the texts hard, or the writing?\n\nImprovement plan\n\n1. Teach analysis step by step\nWhat changes: each unit models how to explain one word or image before students try it alone.\nWho could lead: [Deputy Head (Academic) to decide]\nBy when: the end of this term\nWhat you would see: students explaining a detail in their own words, without a sentence starter.\n\n2. Finish the units that need work\n${lines(units) || '- None at the moment'}\n\n3. Agree one shared standard for marking\nWhat changes: everyone marks the same piece once each half-term, then compares reasons.\nWhat you would see: smaller gaps between first and second marks.`,
        checks: ['Small classes can mislead. Look at the work before settling on a priority.'] } }];
    },
  }),
  documentAgent({
    id: 'exams', name: 'Exams and deadlines', every: 'Mon 07:00', personal: true,
    does: 'Checks exam entries for gaps and chases deadlines before they arrive.',
    gather(s) {
      const due = s.deadlines.map(d => ({ ...d, n: daysUntil(d.date) })).filter(d => d.n >= -14 && d.n <= 45).sort((a, b) => a.n - b.n);
      const missing = s.students.filter(x => /^(11|13)$/.test(x.year) && !/^y/i.test(x.entered));
      if (!due.length && !missing.length) return [];
      const d1 = lines(due.map(d => `${d.title}: ${d.date} (${d.n < 0 ? `${-d.n} days overdue` : `in ${d.n} days`}), ${d.owner}`)) || '- None';
      const m1 = lines(missing.map(x => `${x.name}, ${x.class}`)) || '- None';
      return [{ slug: 'exams', title: 'Exams and deadlines briefing', priority: due.some(d => d.n <= 7) || missing.length ? 'urgent' : 'normal',
        facts: `Deadlines\n${d1}\n\nYear 11 and 13 students with no entry recorded\n${m1}`, demo: {
          summary: `${due.length} deadlines in the next 45 days and ${missing.length} students with no exam entry recorded.`,
          document: `Exams briefing\n\nComing up\n${d1}\n\nEntries to check with the exams officer\n${m1}`, checks: ['Confirm entry deadlines with the exams officer.'] } }];
    },
  }),
  documentAgent({
    id: 'quality', name: 'Quality and staff development', every: 'Mon 07:00', personal: true,
    does: 'Schedules learning walks and book looks, and drafts training plans.',
    gather(s) {
      const t = s.staff.filter(x => /teach|second|head|lead/i.test(x.role)); if (!t.length) return [];
      const facts = lines(t.map(x => `${x.name}: ${x.role}. Last visit ${x.last_visit || 'not recorded'}. Development focus: ${x.focus || 'not set'}`));
      return [{ slug: 'quality', title: 'Learning walks and training plan', facts, demo: {
        summary: `One visit each for ${t.length} teachers, longest-waiting first.`,
        document: `Learning walks and training\n\n${[...t].sort((a, b) => (a.last_visit || '').localeCompare(b.last_visit || '')).map((x, i) => `Week ${i + 1}: ${x.name}. Look for: ${x.focus || 'agree a focus first'}.`).join('\n')}\n\nBook look\nThree books per class in week four, chosen by the teacher.\n\nTraining\nOne shared session on the most common focus above.`,
        checks: ['Agree dates with each teacher first.'] } }];
    },
  }),
  documentAgent({
    id: 'briefing', name: 'Meetings and leadership briefing', every: 'Thu 15:00', personal: true,
    does: 'Prepares the Heads of Department meeting and a one-page update for the Head and senior leaders.',
    gather(s, today) {
      const raised = agenda(), names = xs => new Set(xs.map(x => x.name)).size, g = names(gapStudents(s)), n = names(s.students), due = s.deadlines.filter(d => { const n = daysUntil(d.date); return n >= 0 && n <= 30; });
      const facts = `Students needing support: ${g} of ${n}\nDeadlines in 30 days:\n${lines(due.map(d => `${d.title}, ${d.date}, ${d.owner}`)) || '- None'}\nOpen notes:\n${lines(s.notes.map(n => `${n.title}: ${n.notes}`)) || '- None'}\nRaised for this meeting:\n${lines(raised.map(x => x.by ? `${x.text} (raised by ${x.by})` : x.text)) || '- None'}`;
      return [{ slug: 'briefing', title: 'Meeting agenda and leadership update', facts, meta: { agenda: raised.map(x => x.id) }, demo: {
        summary: `Agenda and leadership update for the week of ${weekOf(today)}.`,
        document: `Heads of Department meeting (45 minutes)\n${[...raised.map(x => x.text), ...s.notes.map(n => n.title), 'Deadlines and owners', 'Students to support'].map((x, i) => `${i * 10} min: ${x}`).join('\n')}\n\nAcademic update for the Head and senior leaders\n\nProgress\n${g} of ${n} students need extra support. Plans are being agreed with class teachers.\n\nComing up\n${lines(due.map(d => `${d.title}, ${d.date}`)) || '- Nothing in the next 30 days'}\n\nSupport needed\n[Deputy Head (Academic) to add]`,
        checks: ['Add successes you want senior leaders to hear about.'] } }];
    },
  }),
  documentAgent({
    id: 'budget', name: 'Budget and resources', every: 'Wed 07:00', personal: false,
    does: 'Tracks spending and flags lines running over. It never buys anything.',
    gather(s) {
      const rows = s.budget.map(b => ({ ...b, pc: Math.round(b.spent / b.budget * 100) })).filter(b => Number.isFinite(b.pc)); if (!rows.length) return [];
      const facts = lines(rows.map(b => `${b.item}: S$${b.spent} of S$${b.budget} spent (${b.pc}%)`)), hot = rows.filter(b => b.pc >= 85);
      return [{ slug: 'budget', title: 'Budget check', facts: `${facts}\n\nLines at 85% or more are close to their limit.`, priority: hot.some(b => b.pc > 100) ? 'urgent' : 'normal', demo: {
        summary: hot.length ? `${hot.length} budget lines are at 85% or more.` : 'All budget lines are under 85%.',
        document: `Budget note\n\n${facts}\n\nTo decide\n${lines(hot.map(b => `${b.item}: pause orders, or move money from an underspent line.`)) || '- Nothing this week'}`, checks: ['Check for orders placed but not yet invoiced.'] } }];
    },
  }),
  documentAgent({
    id: 'clubs', name: 'Clubs and programmes', every: 'Mon 07:00', personal: true, once: true,
    does: 'Writes the clubs and programmes notice for families, and lists what needs sorting out, such as a club that is full or has no leader.',
    // Written again only when something changes, such as a club filling up or a leader being away.
    gather(s) {
      const all = clubs(s), courses = s.courses.filter(c => /programme/i.test(c.type)); if (!all.length && !courses.length) return [];
      const row = c => [c.club, c.kind, [c.day, c.time].filter(Boolean).join(' '), c.place, c.years && `Years ${c.years}`, `Leader: ${c.leader || 'none yet'}`, c.places != null && c.signed_up != null && `${c.signed_up} of ${c.places} places taken`].filter(Boolean).join(', ');
      const sort = all.filter(c => c.flags.length).map(c => `${c.club}: ${c.flags.join(', ').toLowerCase()}`), prog = courses.map(c => `${c.course}, Years ${c.years}${c.exam_board ? `, ${c.exam_board}` : ''}`);
      const facts = `Clubs and activities\n${lines(all.map(row)) || '- None listed'}\n\nProgrammes taught in the school day\n${lines(prog) || '- None listed'}\n\nTo sort out\n${lines(sort) || '- Nothing'}`, key = [...facts].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7).toString(36), run = all.filter(c => c.leader);
      return [{ key: `clubs:${key}`, title: 'Clubs and programmes', facts, names: all.map(c => c.leader).filter(Boolean), demo: {
        summary: `${all.length} clubs and ${courses.length} programmes. ${sort.length} clubs need a decision.`,
        document: `Notice for families\n\nHere is what's on this term. Sign up through the Parent Portal, and the club leader will confirm your child's place.\n\n${lines(run.map(c => `${c.club}: ${[c.day, c.time].filter(Boolean).join(', ')}, ${c.place}, Years ${c.years}${c.places != null && c.signed_up >= c.places ? ' (full)' : ''}`))}\n\nTo sort out (for you, not for families)\n${lines(sort) || '- Nothing'}\n\nProgrammes in the school day\n${lines(prog)}`,
        checks: all.filter(c => !c.leader).map(c => `${c.club} is left out of the notice because it has no leader.`) } }];
    },
  }),
  documentAgent({
    id: 'enrichment', factual: false, name: 'Events and trips', every: 'Tue 07:00', personal: false,
    does: 'Plans trips, competitions, clubs and awards, and drafts the notices for families.',
    gather: s => s.events.filter(e => { const n = daysUntil(e.date); return n >= 0 && n <= 90; }).slice(0, 2).map(e => ({
      slug: `event-${e.title}`, title: `Event plan: ${e.title}`, facts: `${e.title}\n${e.date}\n${e.detail}`, demo: {
        summary: `Checklist and family notice for ${e.date}.`,
        document: `${e.title}: checklist\n- Confirm venue, cost and staffing\n- Complete the risk assessment\n- Collect consent and medical information\n- Arrange cover for accompanying staff\n\nNotice for families\n\nWe are pleased to share details of ${e.title} on ${e.date}. ${e.detail} Time: [to confirm]. Cost: [to confirm]. A consent form will follow.`,
        checks: ['A member of staff must complete the risk assessment.'] } })),
  }),
];
export const agentById = id => agents.find(a => a.id === id);

/** What the job involves, and who does it here. Built from published job descriptions for a Deputy Head (Academic). */
export const humanOnly = [
  ['Safeguarding', 'Worrying emails and work are marked urgent. A calm reply is drafted, but acting on it is always yours.'],
  ['Final marks for coursework', 'Exam boards do not allow AI to be the only marker. You read the whole piece and own the mark.'],
  ['Appraisal and staff concerns', 'Agents prepare schedules and training plans. Judgements about people are yours.'],
  ['Teaching, observing and parents\u2019 evenings', 'The work that happens in the room.'],
  ['Behaviour and sanctions', 'Agents never propose a punishment.'],
  ['Hiring and staffing', 'Interviews, deployment and timetabling with senior leaders.'],
  ['Spending money', 'Agents track the budget. They cannot order or pay.'],
  ['Risk assessments and consent', 'Must be completed by a member of staff.'],
];
