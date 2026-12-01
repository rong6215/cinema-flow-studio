# CinemaFlow AI Studio (100% Google Stack)

AI Movie Production Studio using **Gemini API** (LLM, Native Image, Native TTS, Veo 3) + **FFmpeg** (bundled via `ffmpeg-static`).

## 5-Step Workflow
1. **Cast & Quota** — Add/remove main cast with locked Reference Images & Gemini TTS voices, plus strict per-scene Extras Quota.
2. **Script & Director** — Brainstorm/generate Shot Lists (70/30 cinematic camera rule) and polish Thai dialogue with **AI Dialogue Doctor**.
3. **Audio-First TTS** — Generate Gemini Native TTS dialogue first with emotion, speed, and pause controls to lock exact shot timing.
4. **Keyframe & Veo 3** — Generate locked Scene Keyframes → Veo 3 (SFX only, strictly no dialogue) → automatic FFmpeg split into `video_silent.mp4` + `sfx.wav`.
5. **Final Cinema Mix** — Mix TTS Dialogue + Veo 3 SFX (with FFmpeg Auto-Ducking) + custom BGM/audio tracks and export `.mp4`.

## Quick Start
```bash
npm install
npm run build
npm start
```
Open `http://localhost:3001` and enter your **Gemini API Key** in the top bar (or set `GEMINI_API_KEY` in `.env`).
