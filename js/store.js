import { local } from './local.js';

// Kept as files in the app's own folder on this computer. Saves go one at a time, so an older one can't land last.
let turn = Promise.resolve();
const inTurn = f => { const p = turn.then(f); turn = p.catch(() => {}); return p; };
export const read = async key => await local(`store/${key}`, { method: 'GET' }) ?? undefined;
export const write = (key, value) => inTurn(() => local(`store/${key}`, { method: 'PUT', body: value }));
export const wipe = () => inTurn(() => local('wipe'));
