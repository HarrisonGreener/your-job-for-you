import { start } from './api.js';
import { checkSignIn } from './ai.js';
import { config, useDevice } from './config.js';
import { runScenarios } from './scenarios.js';
import * as store from './store.js';

const main = document.querySelector('main'), el = (tag, text, cls) => Object.assign(document.createElement(tag), { textContent: text, className: cls ?? '' });
useDevice(await store.read('device').catch(() => ({}))); await start({ memory: true }); await checkSignIn();
const go = el('button', 'Start the test', 'main'), page = el('div', '', 'page'); main.replaceChildren(page);
page.append(el('h1', 'How good is it?'), el('p', 'This gives the AI 25 realistic jobs, such as an angry parent, weak and strong essays, and a hidden welfare worry. It checks each answer for clear mistakes. Your own work is not touched.', 'soft'));
if (!config.ai) page.append(el('p', 'Sign in with ChatGPT in Settings first, then open this page again.', 'block'));
else page.append(el('p', 'It uses some of your ChatGPT plan. Keep this page open until it finishes.', 'soft'), go);
go.onclick = async () => {
  go.disabled = true;
  try {
    const r = await runScenarios(label => { go.textContent = `Working on: ${label}`; });
    go.remove(); page.append(el('h2', `${r.passed} of ${r.total} checks passed`));
    if (r.problems.length) page.append(el('p', r.problems.join(' '), 'warn red'));
    page.append(el('p', 'These checks can\u2019t judge tone or teaching quality, so read the drafts too.', 'soft'));
    for (const x of r.results) {
      const card = el('div', '', 'card'), bad = x.checks.filter(c => !c[1]);
      card.append(el('h3', x.c.id), el('p', bad.length ? `Missed: ${bad.map(c => c[0]).join('; ')}` : `Passed all ${x.checks.length}`, bad.length ? 'red' : 'soft'));
      if (x.item) { const d = document.createElement('details'); d.append(el('summary', 'Read the draft'), el('div', x.item.draft, 'text')); card.append(d); }
      page.append(card);
    }
    const a = el('a', 'Download the full report', 'btn'); a.href = URL.createObjectURL(new Blob([r.report], { type: 'text/markdown' })); a.download = 'scenario-report.md'; page.append(a);
  } catch (e) { go.disabled = false; go.textContent = 'Try again'; page.append(el('p', e.message, 'warn red')); }
};
