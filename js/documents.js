// Turns a dropped document into plain text, on this device. Pictures and layout are left behind.
export const DOCUMENTS = '.docx,.pdf,.pptx,.txt,.md,.csv';
const LIMIT = 60_000, MB = 1024 * 1024;

/** Office apps often save text in an older format, which would garble curly quotes and accents. */
export function decode(bytes) { try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return new TextDecoder('windows-1252').decode(bytes); } }

/** Word and PowerPoint files are zip files. Reads the parts whose names match. */
async function unzip(bytes, want) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), found = [];
  let end = bytes.length - 22; while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('damaged');
  for (let n = v.getUint16(end + 10, true), at = v.getUint32(end + 16, true); n > 0; n--) {
    const method = v.getUint16(at + 10, true), size = v.getUint32(at + 20, true), full = v.getUint32(at + 24, true), len = v.getUint16(at + 28, true), start = v.getUint32(at + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + len));
    if (want.test(name)) {
      if (full > 50 * MB) throw new Error('too big');
      const from = start + 30 + v.getUint16(start + 26, true) + v.getUint16(start + 28, true), data = bytes.subarray(from, from + size);
      found.push([name, method ? await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text() : new TextDecoder().decode(data)]);
    }
    at += 46 + len + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
  }
  return found;
}
const ENTITY = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
/** The words from Word or PowerPoint's XML, with line breaks between paragraphs and tabs between table cells. */
const words = xml => xml.replace(/<w:(?:delText|instrText)[ >][\s\S]*?<\/w:(?:delText|instrText)>/g, '').replace(/\s*\n\s*/g, '').replace(/<\/w:p>(?=<\/w:tc>)/g, '').replace(/<\/w:tc>/g, '\t').replace(/<\/(?:w:p|a:p|w:tr)>|<(?:w:br|w:cr|a:br)\b[^>]*>/g, '\n').replace(/<w:tab\b[^>]*>/g, '\t').replace(/<[^>]+>/g, '')
  .replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (m, x, d, n) => x ? String.fromCodePoint(parseInt(x, 16)) : d ? String.fromCodePoint(Number(d)) : ENTITY[n] ?? m);

/** Keeps words where they were on the page, so the columns of a table still line up. */
export function layout(items) {
  const rows = [];
  for (const i of items.filter(i => i.str?.trim())) { const [x, y] = i.transform.slice(4), row = rows.find(r => Math.abs(r.y - y) < 3); if (row) row.items.push([x, i.str]); else rows.push({ y, items: [[x, i.str]] }); }
  return rows.sort((a, b) => b.y - a.y).map(r => r.items.sort((a, b) => a[0] - b[0]).reduce((line, [x, t]) => line + ' '.repeat(Math.max(line ? 1 : 0, Math.round(x / 5) - line.length)) + t, '|')).join('\n'); // the bar keeps the first column in place when spaces are trimmed
}
async function pdf(bytes, columns, max = LIMIT) {
  const lib = await import('./pdf.min.mjs'); lib.GlobalWorkerOptions.workerSrc = new URL('./pdf.worker.min.mjs', import.meta.url).href;
  const task = lib.getDocument({ data: bytes, isEvalSupported: false, useSystemFonts: true, useWasm: false }), doc = await task.promise, out = [];
  try {
    for (let n = 1, size = 0; n <= doc.numPages && size <= max; n++) {
      const { items } = await (await doc.getPage(n)).getTextContent(), text = columns ? layout(items) : items.map(i => (i.str ?? '') + (i.hasEOL ? '\n' : '')).join('');
      out.push(text); size += text.length;
    }
  } finally { await task.destroy(); }
  return out.join('\n\n');
}

/** Returns `{ text, cut }`. Throws a message worth showing if the document can't be read. */
export async function readDocument(file, { columns = false, max = LIMIT } = {}) {
  const type = file.name.toLowerCase().match(/\.(\w+)$/)?.[1], no = why => { throw new Error(`${file.name}: ${why}`); };
  if (/^(doc|odt|rtf|pages|gdoc)$/.test(type)) no('save it as a Word document (.docx) or PDF first.');
  if (/^(png|jpe?g|heic|gif|webp)$/.test(type)) no('pictures can\u2019t be read. Type or paste the text instead.');
  if (!DOCUMENTS.includes(`.${type}`)) no('use a Word, PowerPoint, PDF or text file.');
  if (file.size > 50 * MB) no('it is too big. The limit is 50 MB.');
  const bytes = new Uint8Array(await file.arrayBuffer()); let text;
  try {
    if (type === 'docx') text = (await unzip(bytes, /^word\/(document|footnotes)\.xml$/)).sort().map(x => words(x[1])).join('\n');
    else if (type === 'pptx') text = (await unzip(bytes, /^ppt\/slides\/slide\d+\.xml$/)).sort((a, b) => a[0].localeCompare(b[0], 'en', { numeric: true })).map(x => words(x[1])).join('\n\n');
    else text = type === 'pdf' ? await pdf(bytes, columns, max) : decode(bytes);
  } catch (e) { console.error(e); no(/password/i.test(e.name + e.message) ? 'it has a password. Save a copy without one.' : 'it could not be opened. It may be damaged or have a password.'); }
  text = text.replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (text.length < 3) no('no text was found. It may be a scan or a photo.');
  return { text: text.slice(0, max), cut: text.length > max };
}
