import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { config, ROOT } from './config.mjs';

// Originals live in instructions/. Changes made in the app are kept apart, so they can be undone.
const original = id => join(ROOT, 'instructions', `${id}.md`);
const custom = id => join(config.dataDir, 'instructions', `${id}.md`);
export const isCustom = id => existsSync(custom(id));
export const instructions = id => readFileSync(isCustom(id) ? custom(id) : original(id), 'utf8').trim();
export function saveInstructions(id, text) {
  if (text == null) return rmSync(custom(id), { force: true });
  mkdirSync(join(config.dataDir, 'instructions'), { recursive: true });
  writeFileSync(custom(id), text + '\n');
}
