async function postJson<T>(url: string, body: unknown, apiKey: string): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(apiKey ? { 'x-gemini-api-key': apiKey } : {}),
    },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export async function uploadFile(file: File): Promise<{ url: string; originalName: string }> {
  const form = new FormData();
  form.append('file', file);
  const res = await fetch('/api/upload', { method: 'POST', body: form });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'อัปโหลดไฟล์ไม่สำเร็จ');
  return data;
}

export function generateCastRef(
  apiKey: string,
  payload: { name: string; role: string; description: string; filmStyle: string }
) {
  return postJson<{ url: string }>('/api/cast/generate-ref', payload, apiKey);
}

export function generateScriptShots(
  apiKey: string,
  payload: {
    plot: string;
    cast: Array<{ id: string; name: string; role: string; description: string }>;
    extrasCount: number;
    shotCount: number;
    tone: string;
    filmStyle: string;
  }
) {
  return postJson<{
    shots: Array<{
      speakerId: string;
      castIds: string[];
      extrasCount: number;
      cameraMode: 'safe' | 'mouth';
      cameraAngle: string;
      visualAction: string;
      dialogue: string;
      emotion: string;
      sfxTags: string[];
    }>;
  }>('/api/script/generate', payload, apiKey);
}

export function polishDialogue(
  apiKey: string,
  payload: { dialogue: string; speakerName: string; context: string }
) {
  return postJson<{ options: Array<{ tone: string; text: string }> }>(
    '/api/script/polish',
    payload,
    apiKey
  );
}

export function generateTts(
  apiKey: string,
  payload: { text: string; voiceName: string; emotion: string; speed: number; pauseSec: number }
) {
  return postJson<{ url: string; durationSec: number }>('/api/tts/generate', payload, apiKey);
}

export function generateKeyframe(
  apiKey: string,
  payload: {
    visualAction: string;
    cameraAngle: string;
    cameraMode: 'safe' | 'mouth';
    filmStyle: string;
    extrasCount: number;
    extrasRules: string;
    castMembers: Array<{ name: string; role: string; description: string; refImageUrl: string }>;
  }
) {
  return postJson<{ url: string }>('/api/keyframe/generate', payload, apiKey);
}

export function generateVeoAndSplit(
  apiKey: string,
  payload: {
    keyframeUrl: string;
    visualAction: string;
    cameraAngle: string;
    cameraMode: 'safe' | 'mouth';
    sfxTags: string[];
    durationSec: number;
  }
) {
  return postJson<{ silentVideoUrl: string; sfxWavUrl: string }>(
    '/api/veo/generate',
    payload,
    apiKey
  );
}

export function renderFinalMix(
  apiKey: string,
  payload: {
    shots: Array<{
      silentVideoUrl: string;
      sfxWavUrl: string;
      ttsWavUrl: string;
      durationSec: number;
    }>;
    ttsVolume: number;
    sfxVolume: number;
    autoDucking: boolean;
    extraTracks: Array<{ fileUrl: string; volume: number; muted: boolean }>;
  }
) {
  return postJson<{ url: string }>('/api/mix/render', payload, apiKey);
}
