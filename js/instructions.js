import { device } from './config.js';
import { saveDevice } from './db.js';
import { originals } from './files.js';

// Originals live in instructions/. Changes made in the app are kept apart, so they can be undone.
export const isCustom = id => !!device.instructions?.[id];
export const instructions = id => (device.instructions?.[id] ?? originals[`instructions/${id}.txt`]).trim();
export function saveInstructions(id, text) {
  const { [id]: _, ...rest } = device.instructions ?? {};
  return saveDevice({ instructions: text == null ? rest : { ...rest, [id]: text } });
}
