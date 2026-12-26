// Draws a QR code. Only one size is needed (version 4, low correction, up to 78 characters), which keeps this short.
const SIZE = 33, DATA = 80, FIX = 20;
const EXP = [], LOG = []; for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x = x << 1 ^ (x & 128 ? 285 : 0); }
const times = (a, b) => a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0;

/** Returns rows of true (dark) and false (light). */
export function qr(text) {
  const bytes = [...new TextEncoder().encode(text)]; if (bytes.length > 78) throw new Error('Too long for this code.');
  let bits = '0100' + bytes.length.toString(2).padStart(8, '0') + bytes.map(b => b.toString(2).padStart(8, '0')).join('') + '0000';
  bits = bits.slice(0, DATA * 8); bits = bits.padEnd(Math.ceil(bits.length / 8) * 8, '0');
  const data = bits.match(/.{8}/g).map(b => parseInt(b, 2)); for (let i = 0; data.length < DATA; i++) data.push(i % 2 ? 17 : 236);
  let gen = [1]; for (let i = 0; i < FIX; i++) { const n = Array(gen.length + 1).fill(0); gen.forEach((c, j) => { n[j] ^= c; n[j + 1] ^= times(c, EXP[i]); }); gen = n; }
  const rem = [...data, ...Array(FIX).fill(0)]; for (let i = 0; i < DATA; i++) { const f = rem[i]; gen.forEach((c, j) => { rem[i + j] ^= times(c, f); }); }
  const stream = [...data, ...rem.slice(DATA)].map(b => b.toString(2).padStart(8, '0')).join('');

  const m = Array.from({ length: SIZE }, () => Array(SIZE).fill(null));
  const square = (r0, c0, n, dark) => { for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (m[r0 + r]?.[c0 + c] !== undefined) m[r0 + r][c0 + c] = dark(Math.max(Math.abs(r - (n - 1) / 2), Math.abs(c - (n - 1) / 2))); };
  for (const [r, c] of [[-1, -1], [-1, SIZE - 8], [SIZE - 8, -1]]) square(r, c, 9, d => d !== 4 && d !== 2);
  square(24, 24, 5, d => d !== 1);
  for (let i = 8; i < SIZE - 8; i++) m[6][i] = m[i][6] = i % 2 === 0;
  // Correction level L with mask 0, already encoded as the standard requires.
  const format = '111011111000100', put = (r, c, i) => { m[r][c] = format[i] === '1'; };
  for (let i = 0; i < 6; i++) { put(8, i, i); put(i, 8, 14 - i); }
  put(8, 7, 6); put(8, 8, 7); put(7, 8, 8);
  for (let i = 0; i < 7; i++) put(SIZE - 1 - i, 8, i);
  for (let i = 0; i < 8; i++) put(8, SIZE - 8 + i, 7 + i);
  m[SIZE - 8][8] = true;
  let n = 0, up = true;
  for (let c = SIZE - 1; c > 0; c -= 2, up = !up) {
    if (c === 6) c--;
    for (let k = 0; k < SIZE; k++) for (const x of [c, c - 1]) { const r = up ? SIZE - 1 - k : k; if (m[r][x] === null) m[r][x] = (stream[n++] === '1') !== ((r + x) % 2 === 0); }
  }
  return m;
}
