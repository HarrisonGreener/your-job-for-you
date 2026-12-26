import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { background } from '../local/background.mjs';

test('taking over while the background worker is still opening never writes back older work', async t => {
  let saved = { items: [{ id: 1, agent: 'inbox', key: 'k', status: 'pending', title: 'old', action: 'send_email', meta: {}, decided: null }] }, leave, slow = 0; const writes = [];
  const server = createServer(async (q, s) => { let b = ''; for await (const c of q) b += c; const p = q.url.replace('/local/', ''), out = (x, ms = 0) => setTimeout(() => s.end(JSON.stringify(x)), ms);
    if (p === 'store/device') return out({ mode: 'real' }); if (p === 'store/real' && q.method === 'GET') return out(saved, slow); if (p === 'store/real') { saved = JSON.parse(b); writes.push(saved); return out({}); }
    if (p === 'status') return out({ signedIn: false, models: [], google: {}, phone: {}, startup: {} }); return out(null); });
  await new Promise(r => server.listen(0, '127.0.0.1', r)); t.after(() => server.close());
  const w = background({ port: () => server.address().port, claim: async f => { leave = f; return { id: 'x', done() {} }; }, ready: async () => true, every: 30 }), pause = ms => new Promise(r => setTimeout(r, ms));
  let turn = w.start(); await pause(700); await leave(); await turn; assert.equal(saved.items[0].status, 'pending');
  saved = structuredClone(saved); saved.items[0].status = 'done'; saved.items[0].decided = new Date().toISOString(); writes.length = 0; slow = 300; // approved in a window meanwhile
  turn = w.start(); await pause(100); await leave(); await turn; await pause(300); assert.equal(writes.length, 0); assert.equal(saved.items[0].status, 'done');
});
