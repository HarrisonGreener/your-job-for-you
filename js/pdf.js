// Makes PDF files in the page itself, so nothing is uploaded and no other program is needed.
const W = 595, H = 842, TOP = 60, FOOT = 60;
const table = t => t.split(' ').map(Number);
/** Fonts that every PDF reader already has, with how wide each letter is. */
const FONTS = {
  sans: { names: ['Helvetica', 'Helvetica-Bold'], css: 'Arial, Helvetica, "Noto Sans", sans-serif', widths: [table('278 278 355 556 556 889 667 191 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 278 278 584 584 584 556 1015 667 667 722 722 667 611 778 722 278 500 667 556 833 722 778 667 778 722 667 611 722 667 944 667 667 611 278 278 278 469 556 333 556 556 500 556 556 278 556 556 222 222 500 222 833 556 556 556 556 333 500 278 556 500 722 500 500 500 334 260 334 584'), table('278 333 474 556 556 889 722 238 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 333 333 584 584 584 611 975 722 722 722 722 667 611 778 722 278 556 722 611 833 722 778 667 778 722 667 611 722 667 944 667 667 611 333 278 333 584 556 333 556 611 556 611 556 333 611 611 278 278 556 278 889 611 611 611 611 389 556 333 611 556 778 556 556 500 389 280 389 584')] },
  serif: { names: ['Times-Roman', 'Times-Bold'], css: '"Times New Roman", Times, "Noto Serif", serif', widths: [table('250 333 408 500 500 833 778 180 333 333 500 564 250 333 250 278 500 500 500 500 500 500 500 500 500 500 278 278 564 564 564 444 921 722 667 667 722 611 556 722 722 333 389 722 611 889 722 722 556 722 667 556 611 722 722 944 722 722 611 333 278 333 469 500 333 444 500 444 500 444 333 500 500 278 278 500 278 778 500 500 500 500 333 389 278 500 500 722 500 500 444 480 200 480 541'), table('250 333 555 500 500 1000 833 278 333 333 500 570 250 333 250 278 500 500 500 500 500 500 500 500 500 500 333 333 570 570 570 500 930 722 667 722 722 667 611 778 778 389 500 778 667 944 722 778 611 778 722 556 667 722 722 1000 722 722 667 333 278 333 581 500 333 500 556 444 556 444 333 500 556 278 333 556 278 833 556 500 556 556 444 389 333 556 500 722 500 500 444 394 220 394 520')] },
  typewriter: { names: ['Courier', 'Courier-Bold'], css: '"Courier New", Courier, monospace', widths: [Array(95).fill(600), Array(95).fill(600)] },
};
/** How PDFs look. The first choice in each list is the usual one. */
export const CHOICES = {
  font: [['sans', 'Clear (Arial style)'], ['serif', 'Book (Times style)'], ['typewriter', 'Typewriter']], size: [[11, 'Normal (11)'], [10, 'Small (10)'], [12, 'Medium (12)'], [14, 'Large (14)'], [18, 'Large print (18)']],
  spacing: [[1.45, 'Normal'], [1.2, 'Close'], [1.8, 'Wide'], [2.2, 'Double']], margin: [[56, 'Normal'], [36, 'Narrow'], [80, 'Wide']], paper: [['#ffffff', 'White'], ['#fdf6e3', 'Cream'], ['#fff9c9', 'Pale yellow'], ['#e6f1fb', 'Pale blue']],
};
export const PLAIN = { ...Object.fromEntries(Object.entries(CHOICES).map(([k, v]) => [k, v[0][0]])), colour: '#000000' };
export const fontCss = f => FONTS[f].css;
const rgb = hex => [1, 3, 5].map(n => parseInt(hex.slice(n, n + 2), 16) / 255);
/** How well a colour stands out on the page. 4.5 or more is easy to read. */
export function contrast(a, b) { const light = c => { const [r, g, l] = rgb(c).map(x => x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4); return 0.2126 * r + 0.7152 * g + 0.0722 * l; }, [x, y] = [light(a), light(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); }
const WIDE = { '\u2018': 278, '\u2019': 278, '\u201c': 500, '\u201d': 500, '\u2026': 1000, '\u2022': 350, '\u2122': 1000 };
/** The characters every PDF reader can show with its own fonts. Others, such as Chinese names, need the page to be drawn instead. */
const CP1252 = new Map([...'\u20ac\0\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\0\u017d\0\0\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\0\u017e\u0178'].map((c, n) => [c, 128 + n]).filter(x => x[0] !== '\0'));
const code = c => CP1252.get(c) ?? (c.charCodeAt(0) < 127 || c.charCodeAt(0) >= 160 && c.charCodeAt(0) < 256 && c.length === 1 ? c.charCodeAt(0) : null);
const clean = t => String(t ?? '').replace(/\r\n?/g, '\n').replace(/\t/g, '    ').replace(/[\u00a0\u202f\u2009]/g, ' ').replace(/\u2011/g, '-').replace(/[\0-\x09\x0b-\x1f\x7f\u200b\ufeff]/g, '').normalize('NFC');
const letter = (c, bold, f) => { const n = c.normalize('NFD').charCodeAt(0); return n >= 32 && n < 127 ? f.widths[bold ? 1 : 0][n - 32] : f === FONTS.typewriter ? 600 : WIDE[c] ?? 556; };
const measure = f => (t, size, bold) => { let n = 0; for (const c of t) n += letter(c, bold, f); return n * size / 1000; };

const NUMBERED = /^\s*\d+[.)]\s/;
/** A short line on its own above other text is a heading. */
export function blocks(text) {
  const lines = clean(text).split('\n').map(x => x.trimEnd());
  return lines.map((t, n) => ({ text: t, bold: !!t.trim() && t.length < 60 && !/[.,;?!:_]$/.test(t) && !/^\s*([-\u2022*(]|\d+\s|[a-z][.)])/i.test(t) && !(NUMBERED.test(t) && NUMBERED.test(lines[n + 1] ?? '')) && !lines[n - 1]?.trim() && !!lines[n + 1]?.trim() }));
}
function wrap(text, width, size, bold, wide) {
  const pad = text.match(/^\s*(?:[-\u2022*]\s+|\(?\w{1,3}[.)]\s+)?/)[0], hang = pad.trim() || pad ? Math.min(wide(pad, size, bold), 60) : 0, out = []; let line = '';
  const room = () => width - (out.length ? hang : 0);
  for (const word of text.match(/\s*\S+/g) ?? []) {
    if (wide(line + word, size, bold) <= room()) { line += word; continue; }
    if (line) out.push(line); line = word.trimStart();
    while (wide(line, size, bold) > room()) { let n = 1; while (n < line.length && wide(line.slice(0, n + 1), size, bold) <= room()) n++; out.push(line.slice(0, n)); line = line.slice(n); }
  }
  if (line) out.push(line); return out.map((t, n) => ({ t, x: n ? hang : 0 }));
}
/** Works out where every line goes. */
function pages({ title, about, parts }, wide, { size: body, spacing, margin: SIDE }) {
  const all = [[]]; let y = TOP; const space = n => { y += n * body / 11 * spacing / 1.45; };
  const put = (text, size, bold, grey, keep = 0) => { for (const [n, l] of wrap(text, W - SIDE * 2, size, bold, wide).entries()) { if (y + size * spacing + (n ? 0 : keep * body / 11) > H - FOOT) { all.push([]); y = TOP; } y += size * spacing; all.at(-1).push({ ...l, x: SIDE + l.x, y, size, bold, grey }); } };
  put(clean(title), Math.max(18, body * 1.6), true); for (const a of about ?? []) put(clean(a), body - 0.5, false, true); space(12);
  // The first line of a document is often its title again.
  const same = t => t.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  for (const [n, p] of parts.entries()) {
    if (p.heading) { space(8); put(clean(p.heading), body + 1.5, true, false, 34); }
    let b = blocks(p.text); if (!n && !p.heading) { const first = b.findIndex(x => x.text.trim()); if (first >= 0 && same(b[first].text) && same(title).endsWith(same(b[first].text))) b = b.slice(first + 1); while (b.length && !b[0].text.trim()) b.shift(); }
    for (const x of b) if (!x.text.trim()) space(8); else put(x.text, body, x.bold, !!p.grey, x.bold ? 20 : 0);
    space(6);
  }
  return all;
}
const bytes = t => Uint8Array.from(t, c => c.charCodeAt(0));
const quote = t => `(${[...t].map(c => { const n = code(c) ?? 63; return n > 126 ? `\\${n.toString(8)}` : /[()\\]/.test(c) ? `\\${c}` : c; }).join('')})`;

/** `doc` is `{ title, about: [], parts: [{ heading, text }] }`. Returns the file's bytes. */
export function makePdf(doc, style = {}) {
  const look = { ...PLAIN, ...style }, face = FONTS[look.font], ink = l => l.grey ? '#4d4d4d' : l.bold ? look.colour : '#000000', fill = hex => rgb(hex).map(x => x.toFixed(3)).join(' ');
  const text = clean([doc.title, ...(doc.about ?? []), ...doc.parts.flatMap(p => [p.heading, p.text])].join('')), drawn = [...text].some(c => c !== '\n' && code(c) == null);
  const out = [], at = []; let size = 0;
  const add = x => { const b = typeof x === 'string' ? bytes(x) : x; out.push(b); size += b.length; }, object = (n, ...x) => { at[n] = size; add(`${n} 0 obj\n`); x.forEach(add); add('\nendobj\n'); };
  const stream = (head, b) => [`<<${head}/Length ${b.length}>>stream\n`, b, '\nendstream'];
  let ctx, wide = measure(face); const font = (n, b) => `${b ? 'bold ' : ''}${n}px ${face.css}`;
  if (drawn) { ctx = Object.assign(document.createElement('canvas'), { width: W * 2, height: H * 2 }).getContext('2d'); wide = (t, n, b) => { ctx.font = font(n, b); return ctx.measureText(t).width; }; }
  const list = pages(doc, wide, look), foot = n => ({ t: `Page ${n + 1} of ${list.length}`, x: look.margin, y: H - 34, size: 9, grey: true });
  add('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n'); object(1, '<</Type/Catalog/Pages 2 0 R/Lang(en-GB)>>'); object(2, `<</Type/Pages/Count ${list.length}/Kids[${list.map((_, n) => `${6 + n * 2} 0 R`).join(' ')}]>>`);
  for (const [n, name] of [[3, face.names[0]], [4, face.names[1]]]) object(n, `<</Type/Font/Subtype/Type1/BaseFont/${name}/Encoding/WinAnsiEncoding>>`);
  object(5, `<</Title<feff${[...clean(doc.title)].flatMap(c => c.split('')).map(c => c.charCodeAt(0).toString(16).padStart(4, '0')).join('')}>>>`);
  list.forEach((lines, n) => {
    const id = 6 + n * 2, all = [...lines, foot(n)];
    if (drawn) {
      ctx.setTransform(2, 0, 0, 2, 0, 0); ctx.fillStyle = look.paper; ctx.fillRect(0, 0, W, H);
      for (const l of all) { ctx.font = font(l.size, l.bold); ctx.fillStyle = ink(l); ctx.fillText(l.t, l.x, l.y); }
      const jpg = bytes(atob(ctx.canvas.toDataURL('image/jpeg', 0.9).split(',')[1])), image = 6 + list.length * 2 + n;
      object(id, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${W} ${H}]/Resources<</XObject<</I ${image} 0 R>>>>/Contents ${id + 1} 0 R>>`); object(id + 1, ...stream('', bytes(`q ${W} 0 0 ${H} 0 0 cm /I Do Q`)));
      object(image, ...stream(`/Type/XObject/Subtype/Image/Width ${W * 2}/Height ${H * 2}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode`, jpg));
    } else {
      object(id, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${W} ${H}]/Resources<</Font<</F0 3 0 R/F1 4 0 R>>>>/Contents ${id + 1} 0 R>>`);
      object(id + 1, ...stream('', bytes(`${fill(look.paper)} rg 0 0 ${W} ${H} re f\n` + all.map(l => `BT /F${l.bold ? 1 : 0} ${l.size} Tf ${fill(ink(l))} rg ${l.x.toFixed(1)} ${(H - l.y).toFixed(1)} Td ${quote(l.t)} Tj ET`).join('\n'))));
    }
  });
  const start = size; add(`xref\n0 ${at.length}\n0000000000 65535 f \n${at.slice(1).map(x => `${String(x).padStart(10, '0')} 00000 n \n`).join('')}trailer<</Size ${at.length}/Root 1 0 R/Info 5 0 R>>\nstartxref\n${start}\n%%EOF`);
  const file = new Uint8Array(size); let n = 0; for (const b of out) { file.set(b, n); n += b.length; } return file;
}
/** A page of marks and feedback, as the teacher approved them. */
export const markSheet = (i, date) => ({
  title: i.meta.piece || i.title, about: [[i.meta.student, i.meta.class].filter(Boolean).join(', '), [i.meta.course, date && `Marked ${date}`].filter(Boolean).join('. ')].filter(Boolean),
  parts: [{ heading: `Mark: ${i.meta.marks.reduce((a, m) => a + m.mark, 0)} out of ${i.meta.marks.reduce((a, m) => a + m.max, 0)}`, text: '' }, { heading: 'Feedback', text: i.draft },
    ...i.meta.marks.map(m => ({ heading: `${m.code} ${m.name}: ${m.mark} out of ${m.max}`, text: [m.mark === (i.meta.first_marks?.[m.code] ?? m.mark) && m.reason, m.evidence && m.found !== false && `From the work: \u201c${m.evidence}\u201d`].filter(Boolean).join('\n') }))],
});
