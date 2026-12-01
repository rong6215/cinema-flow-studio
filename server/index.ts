import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import multer from 'multer';
import fs from 'node:fs/promises';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import { pcmToWav, splitVideoAndSfx, renderCinemaMix } from './ffmpeg.ts';

const app = express();
const PORT = Number(process.env.PORT || 3001);
const MEDIA_DIR = path.resolve(process.cwd(), 'workspace_media');

await fs.mkdir(MEDIA_DIR, { recursive: true });

app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use('/media', express.static(MEDIA_DIR));

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, MEDIA_DIR),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname) || '.bin';
      cb(null, `upload_${Date.now()}_${Math.random().toString(36).slice(2, 7)}${ext}`);
    },
  }),
});

function getClient(req: express.Request): GoogleGenAI {
  const headerKey = (req.headers['x-gemini-api-key'] as string | undefined)?.trim();
  const apiKey = headerKey || process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('กรุณาใส่ Gemini API Key ที่ด้านบนของแอปก่อนใช้งาน');
  }
  return new GoogleGenAI({ apiKey });
}

function resolveMediaPath(mediaUrl: string): string {
  const fileName = path.basename(mediaUrl);
  return path.join(MEDIA_DIR, fileName);
}

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, ffmpeg: true });
});

// Upload any user image (character ref) or audio (BGM/extra track)
app.post('/api/upload', upload.single('file'), (req, res) => {
  if (!req.file) {
    res.status(400).json({ error: 'ไม่พบไฟล์ที่อัปโหลด' });
    return;
  }
  res.json({
    url: `/media/${req.file.filename}`,
    filename: req.file.filename,
    originalName: req.file.originalname,
  });
});

// 1. Generate Character Reference Sheet Image (Gemini Image)
app.post('/api/cast/generate-ref', async (req, res) => {
  try {
    const ai = getClient(req);
    const { name, role, description, filmStyle } = req.body;
    const prompt = [
      `Cinematic character reference sheet portrait for a movie.`,
      `Character: ${name} (${role || 'Main Cast'}).`,
      `Appearance & Wardrobe (keep strictly consistent): ${description}.`,
      `Style: ${filmStyle || '35mm cinematic film, natural lighting, photorealistic'}.`,
      `Clean neutral studio background, clear front-facing upper-body portrait, high detail, no text, no watermark.`,
    ].join(' ');

    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash-image',
      contents: prompt,
      config: { responseModalities: ['IMAGE'] },
    });

    const parts = response.candidates?.[0]?.content?.parts || [];
    const imgPart = parts.find((p) => p.inlineData?.data);
    if (!imgPart?.inlineData?.data) {
      throw new Error('โมเดลไม่ได้ส่งภาพกลับมา กรุณาลองใหม่อีกครั้ง');
    }

    const mime = imgPart.inlineData.mimeType || 'image/png';
    const ext = mime.includes('jpeg') ? '.jpg' : '.png';
    const fileName = `cast_${Date.now()}_${Math.random().toString(36).slice(2, 6)}${ext}`;
    const outPath = path.join(MEDIA_DIR, fileName);
    await fs.writeFile(outPath, Buffer.from(imgPart.inlineData.data, 'base64'));

    res.json({ url: `/media/${fileName}` });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'เกิดข้อผิดพลาดในการสร้างภาพตัวละคร';
    res.status(500).json({ error: message });
  }
});

// 2A. AI Script & Cinematic Shot List Generator (70/30 Rule)
app.post('/api/script/generate', async (req, res) => {
  try {
    const ai = getClient(req);
    const { plot, cast, extrasCount, shotCount, tone, filmStyle } = req.body;
    const castSummary = (cast || [])
      .map((c: { id: string; name: string; role: string; description: string }) =>
        `- id: "${c.id}", name: "${c.name}", role: "${c.role}", visual: "${c.description}"`
      )
      .join('\n');

    const prompt = `คุณคือผู้กำกับภาพยนตร์มืออาชีพ ช่วยแตกพล็อตเรื่องต่อไปนี้เป็น Shot List ภาษาไทยสำหรับสร้างหนัง AI
พล็อตเรื่อง: ${plot}
โทนเรื่อง: ${tone || 'ดราม่าหนังโรง'}
สไตล์ภาพ: ${filmStyle || '35mm Cinematic Film'}
จำนวนช็อตที่ต้องการ: ${shotCount || 4} ช็อต
จำนวนตัวประกอบสูงสุดในฉาก (Extras Quota): ${extrasCount ?? 0} คน
รายชื่อตัวละครที่มี (ใช้เฉพาะตัวละครเหล่านี้เท่านั้น ห้ามสร้างตัวละครหลักเพิ่มเอง):
${castSummary || '- (ยังไม่ได้ระบุตัวละคร)'}

กฎเหล็กผู้กำกับ 70/30:
- 70-80% ของช็อต ให้ใช้มุมกล้องแบบ "safe" (ไม่เห็นปากคนพูดชัด เช่น Over-the-Shoulder ข้ามไหล่, Reaction Shot จับหน้าคนฟัง, Wide Shot, Side Silhouette, Insert มือ/สิ่งของ) เพื่อให้วางเสียงพากย์ TTS ได้เนียน 100%
- 20-30% ของช็อต ใช้มุมกล้องแบบ "mouth" (Close-up / Medium Shot เห็นหน้าคนพูด)

ตอบกลับเป็น JSON Array เท่านั้น ไม่มี markdown อื่นปน รูปแบบ:
[
  {
    "speakerId": "id ของตัวละครที่พูด หรือ empty string ถ้าไม่มีบทพูด",
    "castIds": ["id ตัวละครที่อยู่ในเฟรมนี้"],
    "extrasCount": 0,
    "cameraMode": "safe" หรือ "mouth",
    "cameraAngle": "ชื่อมุมกล้องภาษาไทย+อังกฤษสั้นๆ เช่น OTS ข้ามไหล่คนพูด",
    "visualAction": "คำอธิบายภาพและการเคลื่อนไหวในช็อตนี้ (ภาษาอังกฤษหรือไทยชัดเจน)",
    "dialogue": "บทพูดภาษาไทยที่ธรรมชาติเหมือนหนังจริง",
    "emotion": "อารมณ์น้ำเสียงสำหรับ TTS เช่น แผ่วเบา เป็นห่วง",
    "sfxTags": ["เสียง Effect ที่ควรมี เช่น เสียงฝนตก"]
  }
]`;

    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: prompt,
      config: { responseMimeType: 'application/json' },
    });

    const raw = response.text || '[]';
    const parsed = JSON.parse(raw);
    res.json({ shots: Array.isArray(parsed) ? parsed : [] });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'เกิดข้อผิดพลาดในการสร้างสคริปต์';
    res.status(500).json({ error: message });
  }
});

// 2B. AI Dialogue Doctor (Polish a single dialogue line into 3 cinematic options)
app.post('/api/script/polish', async (req, res) => {
  try {
    const ai = getClient(req);
    const { dialogue, speakerName, context } = req.body;
    const prompt = `คุณคือผู้เชี่ยวชาญการเกลาบทพูดภาพยนตร์ไทย (Dialogue Doctor)
ตัวละครที่พูด: ${speakerName || 'ตัวละคร'}
บริบทฉาก: ${context || '-'}
บทพูดต้นฉบับ: "${dialogue}"

ช่วยเกลาบทพูดนี้ใหม่เป็น 3 ทางเลือกที่พูดแล้วเข้าปาก เป็นธรรมชาติ มีจังหวะหยุดหายใจแบบหนังจริง (ไม่ใช่ภาษาเขียนแข็งๆ)
ตอบกลับเป็น JSON Array 3 รายการเท่านั้น:
[
  { "tone": "โทนดราม่าหนังโรง", "text": "..." },
  { "tone": "โทนกระชับ เก็บอารมณ์", "text": "..." },
  { "tone": "โทนธรรมชาติ เป็นกันเอง", "text": "..." }
]`;

    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: prompt,
      config: { responseMimeType: 'application/json' },
    });

    const parsed = JSON.parse(response.text || '[]');
    res.json({ options: Array.isArray(parsed) ? parsed : [] });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'เกิดข้อผิดพลาดในการเกลาบทพูด';
    res.status(500).json({ error: message });
  }
});

// 3. Audio-First Gemini Native TTS -> WAV + exact duration
app.post('/api/tts/generate', async (req, res) => {
  try {
    const ai = getClient(req);
    const { text, voiceName, emotion, speed, pauseSec } = req.body;
    if (!text?.trim()) {
      res.status(400).json({ error: 'กรุณาใส่บทพูดก่อนสร้างเสียง TTS' });
      return;
    }

    const promptText = emotion?.trim()
      ? `พูดประโยคต่อไปนี้เป็นภาษาไทยด้วยน้ำเสียงและอารมณ์ "${emotion}":\n${text}`
      : text;

    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash-preview-tts',
      contents: [{ parts: [{ text: promptText }] }],
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: {
              voiceName: voiceName || 'Kore',
            },
          },
        },
      },
    });

    const audioPart = response.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
    if (!audioPart?.inlineData?.data) {
      throw new Error('Gemini TTS ไม่ได้ส่งข้อมูลเสียงกลับมา');
    }

    const pcmBuffer = Buffer.from(audioPart.inlineData.data, 'base64');
    const fileName = `tts_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.wav`;
    const outPath = path.join(MEDIA_DIR, fileName);
    const durationSec = await pcmToWav(pcmBuffer, outPath, {
      speed: Number(speed) || 1.0,
      pauseSec: Number(pauseSec) || 0,
    });

    res.json({ url: `/media/${fileName}`, durationSec });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'เกิดข้อผิดพลาดในการสร้างเสียง TTS';
    res.status(500).json({ error: message });
  }
});

// 4A. Generate Locked Scene Keyframe using Character Reference Images + Extras Quota
app.post('/api/keyframe/generate', async (req, res) => {
  try {
    const ai = getClient(req);
    const { visualAction, cameraAngle, cameraMode, filmStyle, extrasCount, extrasRules, castMembers } = req.body;

    const contentParts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }> = [];
    const castDescLines: string[] = [];

    for (const member of castMembers || []) {
      castDescLines.push(`- ${member.name} (${member.role}): ${member.description}`);
      if (member.refImageUrl) {
        try {
          const imgPath = resolveMediaPath(member.refImageUrl);
          const buf = await fs.readFile(imgPath);
          const mimeType = imgPath.endsWith('.jpg') ? 'image/jpeg' : 'image/png';
          contentParts.push({ inlineData: { mimeType, data: buf.toString('base64') } });
        } catch {
          // Ignore missing local image file
        }
      }
    }

    const extrasInstruction =
      Number(extrasCount) > 0
        ? `Background Extras: EXACTLY ${extrasCount} background extra(s). ${extrasRules || 'Out of focus, shallow depth of field, not looking at camera, visually distinct from main cast.'}`
        : `Background Extras: ZERO (0) extra people. No crowd, no random bystanders.`;

    const cameraInstruction =
      cameraMode === 'safe'
        ? `Camera Framing: ${cameraAngle}. Do NOT show the speaking character's mouth directly facing camera (use over-the-shoulder, reaction shot, profile, or wide framing).`
        : `Camera Framing: ${cameraAngle}. Clear cinematic framing of the character's face.`;

    const promptText = [
      `Generate a 16:9 cinematic movie still keyframe.`,
      `Film Style: ${filmStyle || '35mm cinematic film, anamorphic lens, natural lighting'}.`,
      cameraInstruction,
      `Scene Action: ${visualAction}.`,
      castDescLines.length > 0
        ? `Main Cast in Frame (MUST match the attached character reference portraits strictly in face, hair, and wardrobe):\n${castDescLines.join('\n')}`
        : `No main cast face visible in this shot.`,
      extrasInstruction,
      `No text, no subtitles, no watermark.`,
    ].join('\n\n');

    contentParts.push({ text: promptText });

    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash-image',
      contents: [{ parts: contentParts }],
      config: { responseModalities: ['IMAGE'] },
    });

    const parts = response.candidates?.[0]?.content?.parts || [];
    const imgPart = parts.find((p) => p.inlineData?.data);
    if (!imgPart?.inlineData?.data) {
      throw new Error('ไม่สามารถสร้างภาพ Keyframe ได้ กรุณาลองใหม่');
    }

    const mime = imgPart.inlineData.mimeType || 'image/png';
    const ext = mime.includes('jpeg') ? '.jpg' : '.png';
    const fileName = `kf_${Date.now()}_${Math.random().toString(36).slice(2, 6)}${ext}`;
    const outPath = path.join(MEDIA_DIR, fileName);
    await fs.writeFile(outPath, Buffer.from(imgPart.inlineData.data, 'base64'));

    res.json({ url: `/media/${fileName}` });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'เกิดข้อผิดพลาดในการสร้าง Keyframe';
    res.status(500).json({ error: message });
  }
});

// 4B. Veo 3 Image-to-Video (SFX Only, No Dialogue) + Immediate FFmpeg Split
app.post('/api/veo/generate', async (req, res) => {
  try {
    const ai = getClient(req);
    const { keyframeUrl, visualAction, cameraAngle, cameraMode, sfxTags, durationSec, model } = req.body;

    const sfxLine =
      Array.isArray(sfxTags) && sfxTags.length > 0
        ? `Audio/SFX ONLY: ${sfxTags.join(', ')}.`
        : `Audio/SFX ONLY: subtle natural environmental room tone and ambient foley.`;

    const mouthRule =
      cameraMode === 'mouth'
        ? `Character exhibits subtle, natural emotional speaking lip movement silently.`
        : `No visible talking mouth movement required.`;

    const prompt = [
      `Cinematic movie shot. ${cameraAngle || ''}.`,
      `Action: ${visualAction || 'Subtle cinematic camera movement'}.`,
      mouthRule,
      sfxLine,
      `CRITICAL AUDIO RULE: STRICTLY NO SPEECH, NO DIALOGUE, NO VOICE, NO TALKING SOUND, NO SINGING. Generate only environmental ambient sound and foley SFX.`,
    ].join(' ');

    const imageParam = keyframeUrl
      ? {
          imageBytes: (await fs.readFile(resolveMediaPath(keyframeUrl))).toString('base64'),
          mimeType: keyframeUrl.endsWith('.jpg') ? 'image/jpeg' : 'image/png',
        }
      : undefined;

    let operation = await ai.models.generateVideos({
      model: model || 'veo-3.0-generate-preview',
      prompt,
      ...(imageParam ? { image: imageParam } : {}),
      config: {
        aspectRatio: '16:9',
        durationSeconds: Math.max(4, Math.min(8, Number(durationSec) || 5)),
      },
    });

    // Poll until complete (up to ~4 minutes)
    const maxPolls = 48;
    for (let i = 0; i < maxPolls && !operation.done; i++) {
      await new Promise((r) => setTimeout(r, 5000));
      operation = await ai.operations.getVideosOperation({ operation });
    }

    if (!operation.done) {
      throw new Error('Veo 3 ใช้เวลาสร้างนานเกินกำหนด กรุณาลองใหม่อีกครั้ง');
    }

    const generatedVideo = operation.response?.generatedVideos?.[0];
    if (!generatedVideo?.video) {
      throw new Error('Veo 3 ไม่ได้ส่งไฟล์วิดีโอกลับมา');
    }

    const stamp = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const rawMp4Path = path.join(MEDIA_DIR, `veo_raw_${stamp}.mp4`);
    const silentMp4Name = `video_silent_${stamp}.mp4`;
    const sfxWavName = `sfx_${stamp}.wav`;

    await ai.files.download({
      file: generatedVideo.video,
      downloadPath: rawMp4Path,
    });

    // Immediately split with FFmpeg into 100% silent video + independent SFX track
    await splitVideoAndSfx(
      rawMp4Path,
      path.join(MEDIA_DIR, silentMp4Name),
      path.join(MEDIA_DIR, sfxWavName)
    );

    await fs.unlink(rawMp4Path).catch(() => {});

    res.json({
      silentVideoUrl: `/media/${silentMp4Name}`,
      sfxWavUrl: `/media/${sfxWavName}`,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'เกิดข้อผิดพลาดในการสร้างวิดีโอ Veo 3';
    res.status(500).json({ error: message });
  }
});

// 5. Final 3-Track Cinema Mix & Render (FFmpeg)
app.post('/api/mix/render', async (req, res) => {
  try {
    const { shots, ttsVolume, sfxVolume, autoDucking, extraTracks } = req.body;
    if (!Array.isArray(shots) || shots.length === 0) {
      res.status(400).json({ error: 'ยังไม่มีช็อตวิดีโอสำหรับรวมร่าง' });
      return;
    }

    const validShots = shots
      .filter((s: { silentVideoUrl?: string }) => Boolean(s.silentVideoUrl))
      .map((s: { silentVideoUrl: string; sfxWavUrl?: string; ttsWavUrl?: string; durationSec?: number }) => ({
        silentVideoPath: resolveMediaPath(s.silentVideoUrl),
        sfxWavPath: s.sfxWavUrl ? resolveMediaPath(s.sfxWavUrl) : undefined,
        ttsWavPath: s.ttsWavUrl ? resolveMediaPath(s.ttsWavUrl) : undefined,
        durationSec: Number(s.durationSec) || 4,
      }));

    if (validShots.length === 0) {
      res.status(400).json({ error: 'กรุณาสร้างวิดีโอ Veo 3 อย่างน้อย 1 ช็อตก่อน Export' });
      return;
    }

    const mappedExtras = (extraTracks || [])
      .filter((t: { fileUrl?: string; muted?: boolean }) => Boolean(t.fileUrl) && !t.muted)
      .map((t: { fileUrl: string; volume: number }) => ({
        filePath: resolveMediaPath(t.fileUrl),
        volume: (Number(t.volume) || 0) / 100,
      }));

    const outName = `final_movie_${Date.now()}.mp4`;
    const outPath = path.join(MEDIA_DIR, outName);
    const workDir = path.join(MEDIA_DIR, `work_${Date.now()}`);
    await fs.mkdir(workDir, { recursive: true });

    try {
      await renderCinemaMix({
        shots: validShots,
        ttsVolume: (Number(ttsVolume ?? 100)) / 100,
        sfxVolume: (Number(sfxVolume ?? 65)) / 100,
        autoDucking: Boolean(autoDucking),
        extraTracks: mappedExtras,
        outputMp4Path: outPath,
        workDir,
      });
    } finally {
      await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
    }

    res.json({ url: `/media/${outName}` });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'เกิดข้อผิดพลาดในการรวมวิดีโอด้วย FFmpeg';
    res.status(500).json({ error: message });
  }
});

// Serve built frontend in production
const distDir = path.resolve(process.cwd(), 'dist');
app.use(express.static(distDir));
app.get('*', (_req, res) => {
  res.sendFile(path.join(distDir, 'index.html'));
});

app.listen(PORT, () => {
  console.log(`CinemaFlow AI Studio server running on http://localhost:${PORT}`);
});
