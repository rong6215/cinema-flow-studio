export interface CastMember {
  id: string;
  name: string;
  role: string;
  description: string;
  voiceName: string;
  refImageUrl: string;
}

export interface ShotItem {
  id: string;
  speakerId: string;
  castIds: string[];
  extrasCount: number;
  cameraMode: 'safe' | 'mouth';
  cameraAngle: string;
  visualAction: string;
  dialogue: string;
  emotion: string;
  speed: number;
  pauseSec: number;
  ttsWavUrl: string;
  ttsDurationSec: number;
  keyframeUrl: string;
  clipDurationSec: number;
  sfxTags: string[];
  silentVideoUrl: string;
  sfxWavUrl: string;
}

export interface ExtraAudioTrack {
  id: string;
  name: string;
  fileUrl: string;
  originalName: string;
  volume: number;
  muted: boolean;
}

export interface ProjectState {
  title: string;
  filmStyle: string;
  plot: string;
  defaultExtrasCount: number;
  extrasRules: {
    shallowDof: boolean;
    noCameraLook: boolean;
    distinctFaces: boolean;
  };
  cast: CastMember[];
  shots: ShotItem[];
  ttsVolume: number;
  sfxVolume: number;
  autoDucking: boolean;
  extraTracks: ExtraAudioTrack[];
  finalMovieUrl: string;
}

export const GEMINI_VOICES = [
  { id: 'Kore', label: 'Kore (นุ่มนวล ธรรมชาติ)' },
  { id: 'Charon', label: 'Charon (ทุ้ม อบอุ่น)' },
  { id: 'Puck', label: 'Puck (สดใส เป็นกันเอง)' },
  { id: 'Fenrir', label: 'Fenrir (เข้ม จริงจัง)' },
  { id: 'Aoede', label: 'Aoede (ชัดเจน น่าฟัง)' },
  { id: 'Leda', label: 'Leda (สุขุม ดราม่า)' },
  { id: 'Orus', label: 'Orus (หนักแน่น มีพลัง)' },
  { id: 'Zephyr', label: 'Zephyr (เบาสบาย ผ่อนคลาย)' },
];

export const FILM_STYLES = [
  '35mm Cinematic Film (Photorealistic)',
  'Warm Indie Thai Cinema (Natural Light)',
  'Neo-Noir High Contrast Thriller',
  'Anamorphic Sci-Fi Blockbuster',
  'Stylized Cinematic 3D Animation',
];

export function createEmptyProject(): ProjectState {
  return {
    title: '',
    filmStyle: FILM_STYLES[0],
    plot: '',
    defaultExtrasCount: 0,
    extrasRules: {
      shallowDof: true,
      noCameraLook: true,
      distinctFaces: true,
    },
    cast: [],
    shots: [],
    ttsVolume: 100,
    sfxVolume: 65,
    autoDucking: true,
    extraTracks: [],
    finalMovieUrl: '',
  };
}
