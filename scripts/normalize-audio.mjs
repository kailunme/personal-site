// Loudness-normalizes tracks for the iPod player, so every song plays at the same level
// on every device (iOS Safari ignores HTMLMediaElement.volume, so gain must be baked in).
//
// For each input it decodes the file, measures integrated loudness (ITU-R BS.1770, gated),
// applies one fixed gain to reach TARGET_LUFS (never letting the sample peak exceed
// PEAK_CEILING_DB), and encodes AAC into public/audio/<name>.m4a.
//
// macOS only: it uses the built-in `afconvert`. Keep the originals in audio-src/ (not deployed)
// and always encode from them, never from a previous .m4a.
//
// Usage: node scripts/normalize-audio.mjs audio-src/*.mp3
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, extname, join } from 'node:path';

const TARGET_LUFS = -15;
const PEAK_CEILING_DB = -1;
const AAC_BITRATE = 192000;
const OUT_DIR = 'public/audio';

const inputs = process.argv.slice(2);
if (inputs.length === 0) {
  console.error('usage: node scripts/normalize-audio.mjs <audio files...>');
  process.exit(1);
}

/** Reads a float32 WAV written by afconvert. */
function readWav(path) {
  const buf = readFileSync(path);
  let pos = 12;
  let channels = 0;
  let sampleRate = 0;
  let dataStart = 0;
  let dataLength = 0;
  while (pos + 8 <= buf.length) {
    const id = buf.toString('ascii', pos, pos + 4);
    const size = buf.readUInt32LE(pos + 4);
    if (id === 'fmt ') {
      channels = buf.readUInt16LE(pos + 10);
      sampleRate = buf.readUInt32LE(pos + 12);
    } else if (id === 'data') {
      dataStart = pos + 8;
      dataLength = Math.min(size, buf.length - dataStart);
      break;
    }
    pos += 8 + size + (size % 2);
  }
  if (!channels || !dataStart) throw new Error(`unreadable WAV: ${path}`);
  const copy = buf.buffer.slice(buf.byteOffset + dataStart, buf.byteOffset + dataStart + dataLength);
  return { buf, dataStart, channels, sampleRate, samples: new Float32Array(copy) };
}

function biquad(x, [b0, b1, b2], [a1, a2]) {
  const y = new Float64Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = x[i];
    const o = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = v; y2 = y1; y1 = o; y[i] = o;
  }
  return y;
}

/** BS.1770 K-weighting filter coefficients for a sample rate. */
function kWeighting(fs) {
  let K = Math.tan((Math.PI * 1681.974450955533) / fs);
  const Q1 = 0.7071752369554196;
  const Vh = 10 ** (3.999843853973347 / 20);
  const Vb = Vh ** 0.4996667741545416;
  const a0 = 1 + K / Q1 + K * K;
  const shelf = [
    [(Vh + (Vb * K) / Q1 + K * K) / a0, (2 * (K * K - Vh)) / a0, (Vh - (Vb * K) / Q1 + K * K) / a0],
    [(2 * (K * K - 1)) / a0, (1 - K / Q1 + K * K) / a0],
  ];
  K = Math.tan((Math.PI * 38.13547087602444) / fs);
  const Q2 = 0.5003270373238773;
  const b0 = 1 + K / Q2 + K * K;
  const highPass = [[1, -2, 1], [(2 * (K * K - 1)) / b0, (1 - K / Q2 + K * K) / b0]];
  return [shelf, highPass];
}

/** Integrated loudness (LUFS) and sample peak (dBFS) of interleaved samples. */
function measure({ samples, channels, sampleRate }) {
  const frames = samples.length / channels;
  const [shelf, highPass] = kWeighting(sampleRate);
  let peak = 0;
  const prefix = [];
  for (let c = 0; c < channels; c++) {
    const ch = new Float64Array(frames);
    for (let i = 0; i < frames; i++) {
      const v = samples[i * channels + c];
      ch[i] = v;
      if (Math.abs(v) > peak) peak = Math.abs(v);
    }
    const k = biquad(biquad(ch, ...shelf), ...highPass);
    const p = new Float64Array(frames + 1);
    for (let i = 0; i < frames; i++) p[i + 1] = p[i] + k[i] * k[i];
    prefix.push(p);
  }
  const block = Math.round(0.4 * sampleRate);
  const hop = Math.round(0.1 * sampleRate);
  const energies = [];
  for (let s = 0; s + block <= frames; s += hop) {
    energies.push(prefix.reduce((sum, p) => sum + (p[s + block] - p[s]) / block, 0));
  }
  const lufs = e => -0.691 + 10 * Math.log10(e);
  const mean = list => list.reduce((a, b) => a + b, 0) / list.length;
  const aboveAbsolute = energies.filter(e => lufs(e) > -70);
  const relativeGate = lufs(mean(aboveAbsolute)) - 10;
  const gated = aboveAbsolute.filter(e => lufs(e) > relativeGate);
  return { lufs: lufs(mean(gated)), peakDb: 20 * Math.log10(peak) };
}

const fmt = n => (n >= 0 ? '+' : '') + n.toFixed(1);
const work = mkdtempSync(join(tmpdir(), 'normalize-audio-'));
try {
  for (const input of inputs) {
    const name = basename(input, extname(input));
    const decoded = join(work, 'decoded.wav');
    const scaled = join(work, 'scaled.wav');
    const check = join(work, 'check.wav');
    const output = join(OUT_DIR, `${name}.m4a`);

    execFileSync('afconvert', [input, decoded, '-f', 'WAVE', '-d', 'LEF32']);
    const wav = readWav(decoded);
    const before = measure(wav);
    const gainDb = Math.min(TARGET_LUFS - before.lufs, PEAK_CEILING_DB - before.peakDb);
    const gain = 10 ** (gainDb / 20);

    const scaledSamples = new Float32Array(wav.samples.length);
    for (let i = 0; i < wav.samples.length; i++) scaledSamples[i] = wav.samples[i] * gain;
    const header = wav.buf.subarray(0, wav.dataStart);
    writeFileSync(scaled, Buffer.concat([header, Buffer.from(scaledSamples.buffer)]));

    execFileSync('afconvert', [scaled, output, '-f', 'm4af', '-d', 'aac', '-b', String(AAC_BITRATE), '-s', '2', '-q', '127']);
    execFileSync('afconvert', [output, check, '-f', 'WAVE', '-d', 'LEF32']);
    const after = measure(readWav(check));

    console.log(
      `${name}: ${before.lufs.toFixed(1)} LUFS (peak ${before.peakDb.toFixed(1)}) ` +
        `gain ${fmt(gainDb)} dB -> ${after.lufs.toFixed(1)} LUFS (peak ${after.peakDb.toFixed(1)}) ${output}`,
    );
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}
