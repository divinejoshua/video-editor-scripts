# video-editor-scripts

UGC-style auto-caption burner. Transcribes a video with Whisper and burns
word-highlighted animated captions into it using ffmpeg + libass.

## Requirements

- **Node.js** ≥ 18 (only the standard library is used — no npm install needed)
- **Python 3** with [`openai-whisper`](https://github.com/openai/whisper)
  ```sh
  pip install openai-whisper
  ```
- **ffmpeg built with libass** (the `subtitles` filter must be present).
  Homebrew's default `ffmpeg` formula ships **without** libass, so install
  `ffmpeg-full`:
  ```sh
  brew install ffmpeg-full
  ```
  The script auto-detects `/opt/homebrew/opt/ffmpeg-full/bin/ffmpeg` and falls
  back to plain `ffmpeg` on PATH if not found.
- The **Montserrat Black** font installed system-wide (or pass `--font` to use
  another installed font).

Verify your ffmpeg has libass:
```sh
ffmpeg -filters | grep subtitles
```
If the line is missing, captions cannot be burned in.

## Usage

```sh
node autocaption.js <video> [options]
```

Or, via npm:
```sh
npm run autocaption -- <video> [options]
```

### Options

| Flag | Default | Description |
|---|---|---|
| `-o`, `--output <path>` | `<input>_captioned.mp4` | Output video path |
| `--model <name>` | `base` | Whisper model: `tiny`, `base`, `small`, `medium`, `large` |
| `--words-per-chunk <n>` | `3` | Words per caption line |
| `--font <name>` | `Montserrat Black` | Font family |
| `--font-size <n>` | `80` | Font size in px |
| `--primary <hex>` | `#FFFFFF` | Primary text color |
| `--highlight <hex>` | `#FFE500` | Active-word highlight color |
| `--outline <hex>` | `#000000` | Text outline color |
| `--position <pos>` | `middle` | `bottom`, `middle`, or `top` |
| `--keep-srt` | off | Keep the generated `.ass` subtitle file next to the output |

### Example

```sh
node autocaption.js clip.mp4 \
  --model small \
  --words-per-chunk 4 \
  --highlight "#00E5FF" \
  --position bottom
```

## How it works

1. **Transcribe** — runs Whisper with `--word_timestamps True` to get per-word
   start/end times, emitted as JSON into a temp dir.
2. **Chunk** — groups words into lines of `words-per-chunk`.
3. **Render ASS** — writes an ASS subtitle file where each chunk emits one
   dialogue event per active word, so the "current" word is scaled and
   recoloured. The first word of each chunk also gets a pop-in animation.
4. **Burn** — ffmpeg's `subtitles` filter (libass) renders the ASS over the
   video, re-encoded with `libx264 crf=18`; audio is stream-copied.

Temp files are cleaned up unless `--keep-srt` is passed.
