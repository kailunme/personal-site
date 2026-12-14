// Generates public/images/kailun-button.gif: the 88x31 site button (a pale-blue terminal window).
// Line 1 shows "~/kailun.me"; line 2 types "$ welcome", then the cursor blinks, and the GIF loops.
// Everything is drawn pixel by pixel with a built-in 5x7 font, so no image libraries are needed.
//
// Usage: node scripts/generate-site-button.mjs
import { writeFileSync } from 'node:fs';

const W = 88;
const H = 31;
const OUT = 'public/images/kailun-button.gif';

const COLORS = {
  outline: '#5b88c0',
  titleBar: '#c8ddf5',
  titleSheen: '#dbe9f9',
  titleLine: '#9dbde3',
  dotWhite: '#ffffff',
  dotPale: '#a9cdf6',
  bodyTop: '#f4f9ff',
  bodyMid: '#eef5fd',
  bodyBottom: '#e8f1fc',
  textDark: '#2f6fbf',
  textLight: '#6aabf0',
};

// 5x7 pixel font (only the characters the button uses).
const GLYPHS = {
  k: ['X....', 'X....', 'X..X.', 'X.X..', 'XX...', 'X.X..', 'X..X.'],
  a: ['.....', '.....', '.XXX.', '....X', '.XXXX', 'X...X', '.XXXX'],
  i: ['..X..', '.....', '.XX..', '..X..', '..X..', '..X..', '.XXX.'],
  l: ['.XX..', '..X..', '..X..', '..X..', '..X..', '..X..', '.XXX.'],
  u: ['.....', '.....', 'X...X', 'X...X', 'X...X', 'X..XX', '.XX.X'],
  n: ['.....', '.....', 'X.XX.', 'XX..X', 'X...X', 'X...X', 'X...X'],
  '.': ['.....', '.....', '.....', '.....', '.....', '.XX..', '.XX..'],
  m: ['.....', '.....', 'XX.X.', 'X.X.X', 'X.X.X', 'X.X.X', 'X.X.X'],
  e: ['.....', '.....', '.XXX.', 'X...X', 'XXXXX', 'X....', '.XXX.'],
  w: ['.....', '.....', 'X...X', 'X...X', 'X.X.X', 'X.X.X', '.X.X.'],
  c: ['.....', '.....', '.XXXX', 'X....', 'X....', 'X....', '.XXXX'],
  o: ['.....', '.....', '.XXX.', 'X...X', 'X...X', 'X...X', '.XXX.'],
  '~': ['.....', '.....', '.XX.X', 'X..X.', '.....', '.....', '.....'],
  '/': ['....X', '....X', '...X.', '..X..', '.X...', 'X....', 'X....'],
  $: ['..X..', '.XXXX', 'X.X..', '.XXX.', '..X.X', 'XXXX.', '..X..'],
  ' ': [],
};

/** Draws one frame; returns an array of colour strings (null = transparent). */
function drawFrame(line2, cursorOn) {
  const px = new Array(W * H).fill(null);
  const set = (x, y, c) => { px[y * W + x] = c; };
  const rect = (x, y, w, h, c) => { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) set(i, j, c); };
  const write = (text, x, y, colorAt) => [...text].forEach((ch, n) => {
    (GLYPHS[ch] ?? []).forEach((row, j) => [...row].forEach((v, i) => { if (v === 'X') set(x + n * 6 + i, y + j, colorAt(n)); }));
  });

  // Window: 1px outline with the four corner pixels left transparent.
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const corner = (i === 0 || i === W - 1) && (j === 0 || j === H - 1);
    if (corner) continue;
    const edge = i === 0 || i === W - 1 || j === 0 || j === H - 1;
    set(i, j, edge ? COLORS.outline : COLORS.bodyMid);
  }
  // Title bar with three window dots and a short rule on the right.
  rect(1, 1, 86, 6, COLORS.titleBar);
  rect(1, 1, 86, 1, COLORS.titleSheen);
  rect(1, 7, 86, 1, COLORS.titleLine);
  rect(4, 3, 2, 2, COLORS.dotWhite);
  rect(8, 3, 2, 2, COLORS.dotPale);
  rect(12, 3, 2, 2, COLORS.textLight);
  rect(76, 4, 8, 1, COLORS.titleLine);
  // Body: three soft bands from top to bottom.
  const bands = [COLORS.bodyTop, COLORS.bodyMid, COLORS.bodyBottom];
  for (let j = 8; j < 30; j++) rect(1, j, 86, 1, bands[Math.min(2, Math.floor(((j - 8) / 22) * 3))]);

  write('~/kailun.me', 4, 10, n => (n < 2 ? COLORS.textLight : COLORS.textDark));
  write(line2, 4, 20, n => (n === 0 ? COLORS.textLight : COLORS.textDark));
  if (cursorOn) rect(4 + line2.length * 6, 20, 5, 7, COLORS.textLight);
  return px;
}

// Timeline: prompt, type "welcome" one letter at a time, then blink the cursor and loop.
const WORD = 'welcome';
const frames = [{ line: '$ ', cursor: true, delay: 40 }];
for (let n = 1; n <= WORD.length; n++) frames.push({ line: `$ ${WORD.slice(0, n)}`, cursor: true, delay: 11 });
for (const cursor of [false, true, false, true, false, true]) frames.push({ line: `$ ${WORD}`, cursor, delay: 50 });
frames[frames.length - 1].delay = 120;

// ---- GIF encoding (GIF89a, global palette, LZW) ----
const rendered = frames.map(f => drawFrame(f.line, f.cursor));
const palette = [null, ...new Set(rendered.flat().filter(c => c !== null))]; // index 0 = transparent
let bits = 1;
while (1 << bits < palette.length) bits++;
const tableSize = 1 << bits;
const indexOf = new Map(palette.map((c, i) => [c, i]));

function lzw(indices, minCodeSize) {
  const out = [];
  let cur = 0;
  let curBits = 0;
  const clear = 1 << minCodeSize;
  const end = clear + 1;
  let size = minCodeSize + 1;
  let next = end + 1;
  let dict = new Map();
  const emit = code => {
    cur |= code << curBits;
    curBits += size;
    while (curBits >= 8) { out.push(cur & 0xff); cur >>>= 8; curBits -= 8; }
    if (next > (1 << size) - 1 && size < 12) size++;
  };
  const reset = () => { dict = new Map(); size = minCodeSize + 1; next = end + 1; };
  emit(clear);
  let prefix = indices[0];
  for (let p = 1; p < indices.length; p++) {
    const k = indices[p];
    const key = prefix * 4096 + k;
    const found = dict.get(key);
    if (found !== undefined) { prefix = found; continue; }
    emit(prefix);
    if (next < 4096) dict.set(key, next++);
    else { emit(clear); reset(); }
    prefix = k;
  }
  emit(prefix);
  emit(end);
  if (curBits > 0) out.push(cur & 0xff);
  return out;
}

const bytes = [];
const u16 = n => bytes.push(n & 0xff, (n >> 8) & 0xff);
const str = s => [...s].forEach(ch => bytes.push(ch.charCodeAt(0)));
str('GIF89a');
u16(W); u16(H);
bytes.push(0x80 | ((bits - 1) << 4) | (bits - 1), 0, 0); // global colour table, background 0, no aspect
for (let i = 0; i < tableSize; i++) {
  const hex = palette[i] ?? '#000000';
  bytes.push(parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16));
}
// Loop forever (NETSCAPE2.0 extension).
bytes.push(0x21, 0xff, 0x0b); str('NETSCAPE2.0'); bytes.push(0x03, 0x01, 0x00, 0x00, 0x00);
const minCodeSize = Math.max(2, bits);
frames.forEach((f, n) => {
  // Graphic control: dispose to background, transparent index 0, delay in 1/100 s.
  bytes.push(0x21, 0xf9, 0x04, (2 << 2) | 0x01); u16(f.delay); bytes.push(0x00, 0x00);
  bytes.push(0x2c); u16(0); u16(0); u16(W); u16(H); bytes.push(0x00);
  bytes.push(minCodeSize);
  const data = lzw(rendered[n].map(c => (c === null ? 0 : indexOf.get(c))), minCodeSize);
  for (let i = 0; i < data.length; i += 255) {
    const chunk = data.slice(i, i + 255);
    bytes.push(chunk.length, ...chunk);
  }
  bytes.push(0x00);
});
bytes.push(0x3b);

writeFileSync(OUT, Buffer.from(bytes));
const total = frames.reduce((s, f) => s + f.delay, 0) / 100;
console.log(`${OUT}: ${W}x${H}, ${frames.length} frames, ${palette.length - 1} colours, ${total.toFixed(1)} s loop, ${bytes.length} bytes`);
