#!/usr/bin/env node
/**
 * autocaption.js — UGC-style auto captions (Captions.ai inspired)
 *
 * Usage:
 *   node autocaption.js <video> [options]
 *
 * Options:
 *   -o, --output <path>     Output video path (default: <input>_captioned.mp4)
 *   --model <name>          Whisper model: tiny|base|small|medium|large (default: base)
 *   --words-per-chunk <n>   Words per caption line (default: 3)
 *   --font <name>           Font family (default: "Montserrat Black")
 *   --font-size <n>         Font size px (default: 80)
 *   --primary <hex>         Primary text color as #RRGGBB (default: #FFFFFF)
 *   --highlight <hex>       Active-word highlight color (default: #FFE500)
 *   --outline <hex>         Outline color (default: #000000)
 *   --position <pos>        bottom|middle|top (default: middle)
 *   --keep-srt              Keep the generated .ass subtitle file
 *
 * Requires: ffmpeg, whisper (pip install openai-whisper)
 */

const { execSync, spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

// Prefer ffmpeg-full if present (homebrew-core's default ffmpeg ships without libass,
// so the `subtitles` filter is unavailable there).
const FFMPEG = fs.existsSync('/opt/homebrew/opt/ffmpeg-full/bin/ffmpeg')
  ? '/opt/homebrew/opt/ffmpeg-full/bin/ffmpeg'
  : 'ffmpeg';
const FFPROBE = fs.existsSync('/opt/homebrew/opt/ffmpeg-full/bin/ffprobe')
  ? '/opt/homebrew/opt/ffmpeg-full/bin/ffprobe'
  : 'ffprobe';

// ---------- arg parsing ----------
const args = process.argv.slice(2);
if (args.length === 0 || args[0] === '-h' || args[0] === '--help') {
  console.log(fs.readFileSync(__filename, 'utf8').split('*/')[0]);
  process.exit(0);
}

function getFlag(name, fallback) {
  const i = args.indexOf(name);
  if (i === -1) return fallback;
  return args[i + 1];
}
function hasFlag(name) {
  return args.includes(name);
}

const input = path.resolve(args[0]);
if (!fs.existsSync(input)) {
  console.error(`Input not found: ${input}`);
  process.exit(1);
}

const output = path.resolve(
  getFlag('-o') || getFlag('--output') ||
  input.replace(/\.([^.]+)$/, '_captioned.$1')
);
const model = getFlag('--model', 'base');
const wordsPerChunk = parseInt(getFlag('--words-per-chunk', '3'), 10);
const fontName = getFlag('--font', 'Montserrat Black');
const fontSize = parseInt(getFlag('--font-size', '80'), 10);
const primary = getFlag('--primary', '#FFFFFF');
const highlight = getFlag('--highlight', '#FFE500');
const outlineCol = getFlag('--outline', '#000000');
const position = getFlag('--position', 'middle');
const keepSrt = hasFlag('--keep-srt');

// ---------- helpers ----------
function hexToAssBgr(hex) {
  const h = hex.replace('#', '');
  const r = h.slice(0, 2), g = h.slice(2, 4), b = h.slice(4, 6);
  return `&H00${b}${g}${r}`.toUpperCase();
}

function fmtAssTime(sec) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = (sec % 60).toFixed(2).padStart(5, '0');
  return `${h}:${String(m).padStart(2, '0')}:${s}`;
}

function run(cmd, opts = {}) {
  console.log(`\n$ ${cmd}`);
  execSync(cmd, { stdio: 'inherit', ...opts });
}

// ---------- step 1: transcribe with whisper ----------
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'autocaption-'));
console.log(`\n→ Transcribing with Whisper (model=${model})...`);

const whisperResult = spawnSync('whisper', [
  input,
  '--model', model,
  '--word_timestamps', 'True',
  '--output_format', 'json',
  '--output_dir', tmpDir,
  '--verbose', 'False',
], { stdio: 'inherit' });

if (whisperResult.status !== 0) {
  console.error('Whisper failed.');
  process.exit(1);
}

const baseName = path.basename(input, path.extname(input));
const jsonPath = path.join(tmpDir, `${baseName}.json`);
const transcript = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));

// ---------- step 2: build word list ----------
const words = [];
for (const seg of transcript.segments || []) {
  for (const w of seg.words || []) {
    const clean = (w.word || '').trim();
    if (!clean) continue;
    words.push({ text: clean, start: w.start, end: w.end });
  }
}
if (words.length === 0) {
  console.error('No words detected in transcript.');
  process.exit(1);
}

// ---------- step 3: chunk into caption lines ----------
const chunks = [];
for (let i = 0; i < words.length; i += wordsPerChunk) {
  const slice = words.slice(i, i + wordsPerChunk);
  chunks.push({
    words: slice,
    start: slice[0].start,
    end: slice[slice.length - 1].end,
  });
}

// ---------- step 4: render ASS file ----------
// Video dimensions: probe to set PlayRes correctly
const probe = execSync(
  `${FFPROBE} -v error -select_streams v:0 -show_entries stream=width,height -of csv=p=0 "${input}"`
).toString().trim();
const [vw, vh] = probe.split(',').map(Number);

const alignment = position === 'top' ? 8 : position === 'bottom' ? 2 : 5; // 5 = middle-center
const marginV = position === 'middle' ? 0 : Math.round(vh * 0.12);

const primaryAss = hexToAssBgr(primary);
const highlightAss = hexToAssBgr(highlight);
const outlineAss = hexToAssBgr(outlineCol);

const assHeader = `[Script Info]
ScriptType: v4.00+
PlayResX: ${vw}
PlayResY: ${vh}
ScaledBorderAndShadow: yes
WrapStyle: 2

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: UGC,${fontName},${fontSize},${primaryAss},&H000000FF,${outlineAss},&H80000000,-1,0,0,0,100,100,0,0,1,6,2,${alignment},60,60,${marginV},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;

// Per-chunk: emit one dialogue line per "active word" step so the active word is highlighted.
// Plus a pop-in scale animation on first appearance of the chunk.
const events = [];
for (const chunk of chunks) {
  for (let i = 0; i < chunk.words.length; i++) {
    const active = chunk.words[i];
    const start = active.start;
    const end = i === chunk.words.length - 1 ? chunk.end : chunk.words[i + 1].start;

    // Build styled text for this step: highlight the active word
    const parts = chunk.words.map((w, j) => {
      const txt = w.text.replace(/[{}\\]/g, '');
      if (j === i) {
        return `{\\c${highlightAss}\\fscx115\\fscy115}${txt}{\\c${primaryAss}\\fscx100\\fscy100}`;
      }
      return txt;
    });

    // First step gets a pop-in animation (scale 60 → 100 in first 120ms)
    let prefix = '';
    if (i === 0) {
      prefix = `{\\fad(80,0)\\t(0,120,\\fscx100\\fscy100)\\fscx60\\fscy60}`;
    }

    const text = prefix + parts.join(' ');
    events.push(
      `Dialogue: 0,${fmtAssTime(start)},${fmtAssTime(end)},UGC,,0,0,0,,${text}`
    );
  }
}

const assPath = path.join(tmpDir, `${baseName}.ass`);
fs.writeFileSync(assPath, assHeader + events.join('\n') + '\n');

// ---------- step 5: burn into video ----------
// Escape path for ffmpeg subtitles filter:
//   - backslashes → forward slashes (Windows paths)
//   - colon → \: (filter-graph separator)
//   - comma → \, (option separator)
//   - single quote → '\'' (so the wrapping single-quotes remain balanced)
const escapedAss = assPath
  .replace(/\\/g, '/')
  .replace(/:/g, '\\:')
  .replace(/,/g, '\\,')
  .replace(/'/g, "'\\''");

console.log(`\n→ Burning captions into video...`);
run(
  `${FFMPEG} -y -i "${input}" -vf "subtitles=filename='${escapedAss}'" ` +
  `-c:v libx264 -preset medium -crf 18 -c:a copy "${output}"`
);

// ---------- cleanup ----------
if (keepSrt) {
  const savedAss = output.replace(/\.[^.]+$/, '.ass');
  fs.copyFileSync(assPath, savedAss);
  console.log(`\n✓ Subtitle file saved: ${savedAss}`);
}
fs.rmSync(tmpDir, { recursive: true, force: true });

console.log(`\n✓ Done: ${output}`);
