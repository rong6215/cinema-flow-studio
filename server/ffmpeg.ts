import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import path from 'node:path';
import ffmpegPath from 'ffmpeg-static';

const execFileAsync = promisify(execFile);

export function getFfmpegBin(): string {
  if (!ffmpegPath) {
    throw new Error('FFmpeg binary not found via ffmpeg-static');
  }
  return ffmpegPath;
}

/**
 * Convert raw 24kHz 16-bit mono PCM (from Gemini TTS) into a standard WAV file
 * and optionally adjust speed / append silence padding.
 */
export async function pcmToWav(
  pcmBuffer: Buffer,
  outWavPath: string,
  options: { speed?: number; pauseSec?: number } = {}
): Promise<number> {
  const tmpRaw = outWavPath.replace(/\.wav$/i, '.raw.pcm');
  await fs.writeFile(tmpRaw, pcmBuffer);

  const speed = Math.max(0.5, Math.min(2.0, options.speed ?? 1.0));
  const pauseSec = Math.max(0, Math.min(5.0, options.pauseSec ?? 0));

  const filters: string[] = [];
  if (Math.abs(speed - 1.0) > 0.01) {
    filters.push(`atempo=${speed.toFixed(2)}`);
  }
  if (pauseSec > 0.01) {
    filters.push(`apad=pad_dur=${pauseSec.toFixed(2)}`);
  }

  const args = [
    '-y',
    '-f', 's16le',
    '-ar', '24000',
    '-ac', '1',
    '-i', tmpRaw,
  ];
  if (filters.length > 0) {
    args.push('-af', filters.join(','));
  }
  args.push('-ar', '44100', '-ac', '2', outWavPath);

  try {
    await execFileAsync(getFfmpegBin(), args);
  } finally {
    await fs.unlink(tmpRaw).catch(() => {});
  }

  // Calculate WAV duration from file size (44100 Hz * 2 ch * 2 bytes/sample = 176400 bytes/sec)
  const stat = await fs.stat(outWavPath);
  const dataBytes = Math.max(0, stat.size - 44);
  return Number((dataBytes / 176400).toFixed(2));
}

/**
 * Split a Veo 3 generated video into:
 * 1) video_silent.mp4 (100% muted video)
 * 2) sfx.wav (extracted ambient/SFX audio track)
 */
export async function splitVideoAndSfx(
  inputMp4Path: string,
  outSilentMp4Path: string,
  outSfxWavPath: string
): Promise<{ hasAudio: boolean }> {
  const bin = getFfmpegBin();

  // 1. Silent video (strip audio completely)
  await execFileAsync(bin, [
    '-y',
    '-i', inputMp4Path,
    '-c:v', 'copy',
    '-an',
    outSilentMp4Path,
  ]);

  // 2. Extract SFX audio track (fallback to silent wav if video had no audio stream)
  try {
    await execFileAsync(bin, [
      '-y',
      '-i', inputMp4Path,
      '-vn',
      '-ar', '44100',
      '-ac', '2',
      '-c:a', 'pcm_s16le',
      outSfxWavPath,
    ]);
    return { hasAudio: true };
  } catch {
    await execFileAsync(bin, [
      '-y',
      '-f', 'lavfi',
      '-i', 'anullsrc=r=44100:cl=stereo',
      '-t', '4',
      '-c:a', 'pcm_s16le',
      outSfxWavPath,
    ]);
    return { hasAudio: false };
  }
}

export interface MixShotInput {
  silentVideoPath: string;
  sfxWavPath?: string;
  ttsWavPath?: string;
  durationSec: number;
}

export interface ExtraAudioTrackInput {
  filePath: string;
  volume: number; // 0..1
}

/**
 * Render final cinema MP4:
 * - Concatenates all silent shot videos (paced to shot duration)
 * - Mixes Track 1 (TTS Dialogue), Track 2 (Veo SFX with optional Auto-Ducking), and extra BGM/Audio tracks
 */
export async function renderCinemaMix(params: {
  shots: MixShotInput[];
  ttsVolume: number;
  sfxVolume: number;
  autoDucking: boolean;
  extraTracks: ExtraAudioTrackInput[];
  outputMp4Path: string;
  workDir: string;
}): Promise<void> {
  const bin = getFfmpegBin();
  const preparedShots: string[] = [];

  for (let i = 0; i < params.shots.length; i++) {
    const shot = params.shots[i];
    const shotOut = path.join(params.workDir, `mix_shot_${i}.mp4`);
    const dur = Math.max(1, shot.durationSec || 4);

    // Build per-shot video + mixed TTS & SFX
    const inputs: string[] = ['-i', shot.silentVideoPath];
    let ttsIdx = -1;
    let sfxIdx = -1;

    if (shot.ttsWavPath) {
      ttsIdx = inputs.length / 2;
      inputs.push('-i', shot.ttsWavPath);
    }
    if (shot.sfxWavPath) {
      sfxIdx = inputs.length / 2;
      inputs.push('-i', shot.sfxWavPath);
    }

    const filterParts: string[] = [];
    // Normalize video resolution & fps so concat never fails
    filterParts.push(`[0:v]scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,fps=24,setsar=1,trim=duration=${dur.toFixed(2)},setpts=PTS-STARTPTS[vout]`);

    if (ttsIdx !== -1 && sfxIdx !== -1) {
      const ttsVol = Math.max(0, Math.min(2, params.ttsVolume)).toFixed(2);
      const sfxVol = Math.max(0, Math.min(2, params.sfxVolume)).toFixed(2);
      filterParts.push(`[${ttsIdx}:a]aresample=44100,apad,atrim=duration=${dur.toFixed(2)},volume=${ttsVol}[tts_raw]`);
      filterParts.push(`[${sfxIdx}:a]aresample=44100,apad,atrim=duration=${dur.toFixed(2)},volume=${sfxVol}[sfx_raw]`);

      if (params.autoDucking) {
        // Sidechain compression ducks SFX whenever TTS speech is active
        filterParts.push(`[tts_raw]asplit=2[tts_main][tts_sc]`);
        filterParts.push(`[sfx_raw][tts_sc]sidechaincompress=threshold=0.02:ratio=6:attack=20:release=250[sfx_ducked]`);
        filterParts.push(`[tts_main][sfx_ducked]amix=inputs=2:duration=first:normalize=0[aout]`);
      } else {
        filterParts.push(`[tts_raw][sfx_raw]amix=inputs=2:duration=first:normalize=0[aout]`);
      }
    } else if (ttsIdx !== -1) {
      const ttsVol = Math.max(0, Math.min(2, params.ttsVolume)).toFixed(2);
      filterParts.push(`[${ttsIdx}:a]aresample=44100,apad,atrim=duration=${dur.toFixed(2)},volume=${ttsVol}[aout]`);
    } else if (sfxIdx !== -1) {
      const sfxVol = Math.max(0, Math.min(2, params.sfxVolume)).toFixed(2);
      filterParts.push(`[${sfxIdx}:a]aresample=44100,apad,atrim=duration=${dur.toFixed(2)},volume=${sfxVol}[aout]`);
    } else {
      filterParts.push(`anullsrc=r=44100:cl=stereo,atrim=duration=${dur.toFixed(2)}[aout]`);
    }

    await execFileAsync(bin, [
      '-y',
      ...inputs,
      '-filter_complex', filterParts.join(';'),
      '-map', '[vout]',
      '-map', '[aout]',
      '-c:v', 'libx264',
      '-pix_fmt', 'yuv420p',
      '-c:a', 'aac',
      '-b:a', '192k',
      shotOut,
    ]);
    preparedShots.push(shotOut);
  }

  // Concatenate all prepared shots
  const concatListPath = path.join(params.workDir, 'concat_list.txt');
  const concatText = preparedShots.map((p) => `file '${p.replace(/\\/g, '/')}'`).join('\n');
  await fs.writeFile(concatListPath, concatText, 'utf-8');

  const combinedPath = path.join(params.workDir, 'combined_base.mp4');
  await execFileAsync(bin, [
    '-y',
    '-f', 'concat',
    '-safe', '0',
    '-i', concatListPath,
    '-c', 'copy',
    combinedPath,
  ]);

  // If no extra BGM/audio tracks, we're done
  if (params.extraTracks.length === 0) {
    await fs.copyFile(combinedPath, params.outputMp4Path);
    return;
  }

  // Mix extra BGM/audio tracks over the combined movie
  const mixInputs: string[] = ['-i', combinedPath];
  const mixFilters: string[] = ['[0:a]aresample=44100[base_a]'];
  const mixLabels: string[] = ['[base_a]'];

  params.extraTracks.forEach((tr, idx) => {
    mixInputs.push('-stream_loop', '-1', '-i', tr.filePath);
    const inIdx = idx + 1;
    const vol = Math.max(0, Math.min(2, tr.volume)).toFixed(2);
    mixFilters.push(`[${inIdx}:a]aresample=44100,volume=${vol}[ex_${idx}]`);
    mixLabels.push(`[ex_${idx}]`);
  });

  mixFilters.push(`${mixLabels.join('')}amix=inputs=${mixLabels.length}:duration=first:normalize=0[final_a]`);

  await execFileAsync(bin, [
    '-y',
    ...mixInputs,
    '-filter_complex', mixFilters.join(';'),
    '-map', '0:v',
    '-map', '[final_a]',
    '-c:v', 'copy',
    '-c:a', 'aac',
    '-b:a', '192k',
    '-shortest',
    params.outputMp4Path,
  ]);
}
