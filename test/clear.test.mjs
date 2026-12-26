import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { appServer } from '../local/server.mjs';
import { connect } from '../js/local.js';
import { routes, start } from '../js/api.js';
import { flush, listItems } from '../js/db.js';
import { runAgent } from '../js/runner.js';
import { config } from '../js/config.js';

test('connecting ChatGPT deletes the whole made-up school', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'yjcl-')), app = appServer({ root: join(import.meta.dirname, '..'), dir, login: { can: false } }); t.after(() => app.close());
  const base = `http://127.0.0.1:${await app.listen(0)}`, opened = await fetch(`${base}/local/open`, { headers: { 'x-your-job': '1' } }), reader = opened.body.pipeThrough(new TextDecoderStream()).getReader(); t.after(() => reader.cancel());
  connect(base, (await reader.read()).value.trim());
  const made = () => readdirSync(dir).filter(f => /Rachel Ong|Arjun|Macbeth/.test(readFileSync(join(dir, f), 'utf8')));
  await start(); assert.equal(config.mode, 'sample'); await runAgent('inbox'); await flush(); assert.ok(made().length > 0, 'it was saved to begin with');
  const r = await routes['ai/ready'](); assert.ok(r.reload && r.discard); await new Promise(x => setTimeout(x, 400)); assert.deepEqual(made(), []);
  await start(); assert.equal(config.mode, 'real'); assert.equal(listItems().length, 0); const s = routes.state();
  assert.deepEqual([s.pending, s.done, s.todos, s.away, routes.people(), routes.history().items, Object.keys(s.notes), s.older], [[], [], [], [], [], [], [], 0]); assert.equal(s.students, 0); assert.deepEqual(made(), []);
});
