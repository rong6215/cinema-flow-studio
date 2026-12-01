import React, { useEffect, useState } from 'react';
import {
  Clapperboard,
  Users,
  FileText,
  Mic,
  Film,
  Sliders,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  Sparkles,
  Upload,
  Key,
  RotateCcw,
  Loader2,
  Volume2,
  VolumeX,
  Download,
  CheckCircle2,
  AlertCircle,
  X,
} from 'lucide-react';
import {
  CastMember,
  ShotItem,
  ProjectState,
  GEMINI_VOICES,
  FILM_STYLES,
  createEmptyProject,
} from './types';
import * as api from './api';

const STORAGE_PROJECT_KEY = 'cinemaflow_project_v1';
const STORAGE_APIKEY_KEY = 'cinemaflow_gemini_api_key';

function uid(prefix: string) {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

export default function App() {
  const [step, setStep] = useState<number>(1);
  const [apiKey, setApiKey] = useState<string>(() => localStorage.getItem(STORAGE_APIKEY_KEY) || '');
  const [showKeyInput, setShowKeyInput] = useState<boolean>(false);

  const [project, setProject] = useState<ProjectState>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_PROJECT_KEY);
      if (saved) return { ...createEmptyProject(), ...JSON.parse(saved) };
    } catch {
      // ignore corrupted storage
    }
    return createEmptyProject();
  });

  // UI transient states
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [scriptTone, setScriptTone] = useState<string>('ดราม่าหนังโรง');
  const [scriptShotCount, setScriptShotCount] = useState<number>(4);
  const [polishTargetId, setPolishTargetId] = useState<string | null>(null);
  const [polishOptions, setPolishOptions] = useState<Array<{ tone: string; text: string }>>([]);
  const [sfxDrafts, setSfxDrafts] = useState<Record<string, string>>({});

  useEffect(() => {
    localStorage.setItem(STORAGE_PROJECT_KEY, JSON.stringify(project));
  }, [project]);

  useEffect(() => {
    localStorage.setItem(STORAGE_APIKEY_KEY, apiKey);
  }, [apiKey]);

  const runTask = async (id: string, fn: () => Promise<void>) => {
    setErrorMsg(null);
    setBusyId(id);
    try {
      await fn();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'เกิดข้อผิดพลาดที่ไม่ทราบสาเหตุ');
    } finally {
      setBusyId(null);
    }
  };

  const resetProject = () => {
    if (!window.confirm('ต้องการล้างข้อมูลทั้งหมดและเริ่มโปรเจกต์ว่างใหม่หรือไม่?')) return;
    setProject(createEmptyProject());
    setPolishTargetId(null);
    setPolishOptions([]);
    setStep(1);
  };

  // ================= STEP 1: CAST HANDLERS =================
  const addCastMember = () => {
    const member: CastMember = {
      id: uid('cast'),
      name: '',
      role: '',
      description: '',
      voiceName: GEMINI_VOICES[0].id,
      refImageUrl: '',
    };
    setProject((p) => ({ ...p, cast: [...p.cast, member] }));
  };

  const updateCast = (id: string, patch: Partial<CastMember>) => {
    setProject((p) => ({
      ...p,
      cast: p.cast.map((c) => (c.id === id ? { ...c, ...patch } : c)),
    }));
  };

  const removeCast = (id: string) => {
    setProject((p) => ({
      ...p,
      cast: p.cast.filter((c) => c.id !== id),
      shots: p.shots.map((s) => ({
        ...s,
        speakerId: s.speakerId === id ? '' : s.speakerId,
        castIds: s.castIds.filter((cid) => cid !== id),
      })),
    }));
  };

  const handleGenCastRef = (member: CastMember) =>
    runTask(`cast_${member.id}`, async () => {
      if (!member.name.trim() && !member.description.trim()) {
        throw new Error('กรุณากรอกชื่อหรือคำอธิบายลักษณะตัวละครก่อนสร้างภาพอ้างอิง');
      }
      const res = await api.generateCastRef(apiKey, {
        name: member.name || 'Character',
        role: member.role,
        description: member.description,
        filmStyle: project.filmStyle,
      });
      updateCast(member.id, { refImageUrl: res.url });
    });

  const handleUploadCastRef = async (memberId: string, file?: File) => {
    if (!file) return;
    await runTask(`cast_${memberId}`, async () => {
      const res = await api.uploadFile(file);
      updateCast(memberId, { refImageUrl: res.url });
    });
  };

  // ================= STEP 2: SCRIPT & SHOT HANDLERS =================
  const addShot = () => {
    const newShot: ShotItem = {
      id: uid('shot'),
      speakerId: project.cast[0]?.id || '',
      castIds: project.cast.slice(0, 2).map((c) => c.id),
      extrasCount: project.defaultExtrasCount,
      cameraMode: 'safe',
      cameraAngle: 'OTS ข้ามไหล่คนพูด',
      visualAction: '',
      dialogue: '',
      emotion: '',
      speed: 1.0,
      pauseSec: 0.4,
      ttsWavUrl: '',
      ttsDurationSec: 0,
      keyframeUrl: '',
      clipDurationSec: 5,
      sfxTags: [],
      silentVideoUrl: '',
      sfxWavUrl: '',
    };
    setProject((p) => ({ ...p, shots: [...p.shots, newShot] }));
  };

  const updateShot = (id: string, patch: Partial<ShotItem>) => {
    setProject((p) => ({
      ...p,
      shots: p.shots.map((s) => (s.id === id ? { ...s, ...patch } : s)),
    }));
  };

  const removeShot = (id: string) => {
    setProject((p) => ({ ...p, shots: p.shots.filter((s) => s.id !== id) }));
    if (polishTargetId === id) {
      setPolishTargetId(null);
      setPolishOptions([]);
    }
  };

  const moveShot = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= project.shots.length) return;
    setProject((p) => {
      const next = [...p.shots];
      [next[index], next[target]] = [next[target], next[index]];
      return { ...p, shots: next };
    });
  };

  const toggleShotCast = (shot: ShotItem, castId: string) => {
    const exists = shot.castIds.includes(castId);
    const castIds = exists ? shot.castIds.filter((x) => x !== castId) : [...shot.castIds, castId];
    updateShot(shot.id, { castIds });
  };

  const handleGenerateScript = () =>
    runTask('gen_script', async () => {
      if (!project.plot.trim()) {
        throw new Error('กรุณาพิมพ์พล็อตเรื่องหรือไอเดียฉากก่อนให้ AI ช่วยแตก Shot List');
      }
      const res = await api.generateScriptShots(apiKey, {
        plot: project.plot,
        cast: project.cast.map((c) => ({
          id: c.id,
          name: c.name,
          role: c.role,
          description: c.description,
        })),
        extrasCount: project.defaultExtrasCount,
        shotCount: scriptShotCount,
        tone: scriptTone,
        filmStyle: project.filmStyle,
      });

      const created: ShotItem[] = res.shots.map((s) => ({
        id: uid('shot'),
        speakerId: s.speakerId || '',
        castIds: Array.isArray(s.castIds) ? s.castIds : [],
        extrasCount: typeof s.extrasCount === 'number' ? s.extrasCount : project.defaultExtrasCount,
        cameraMode: s.cameraMode === 'mouth' ? 'mouth' : 'safe',
        cameraAngle: s.cameraAngle || 'OTS ข้ามไหล่คนพูด',
        visualAction: s.visualAction || '',
        dialogue: s.dialogue || '',
        emotion: s.emotion || '',
        speed: 1.0,
        pauseSec: 0.4,
        ttsWavUrl: '',
        ttsDurationSec: 0,
        keyframeUrl: '',
        clipDurationSec: 5,
        sfxTags: Array.isArray(s.sfxTags) ? s.sfxTags : [],
        silentVideoUrl: '',
        sfxWavUrl: '',
      }));

      setProject((p) => ({ ...p, shots: [...p.shots, ...created] }));
    });

  const handlePolishDialogue = (shot: ShotItem) =>
    runTask(`polish_${shot.id}`, async () => {
      if (!shot.dialogue.trim()) {
        throw new Error('กรุณาพิมพ์บทพูดดิบในช็อตนี้ก่อนกดเกลาบทพูด');
      }
      const speaker = project.cast.find((c) => c.id === shot.speakerId);
      setPolishTargetId(shot.id);
      const res = await api.polishDialogue(apiKey, {
        dialogue: shot.dialogue,
        speakerName: speaker?.name || '',
        context: shot.visualAction || project.plot,
      });
      setPolishOptions(res.options);
    });

  // ================= STEP 3: TTS HANDLERS =================
  const handleGenTts = (shot: ShotItem) =>
    runTask(`tts_${shot.id}`, async () => {
      const speaker = project.cast.find((c) => c.id === shot.speakerId);
      const res = await api.generateTts(apiKey, {
        text: shot.dialogue,
        voiceName: speaker?.voiceName || 'Kore',
        emotion: shot.emotion,
        speed: shot.speed,
        pauseSec: shot.pauseSec,
      });
      const recommendedClip = Math.max(4, Math.min(8, Math.ceil(res.durationSec)));
      updateShot(shot.id, {
        ttsWavUrl: res.url,
        ttsDurationSec: res.durationSec,
        clipDurationSec: recommendedClip,
      });
    });

  const handleGenAllTts = () =>
    runTask('tts_all', async () => {
      const speakingShots = project.shots.filter((s) => s.dialogue.trim().length > 0);
      if (speakingShots.length === 0) {
        throw new Error('ยังไม่มีช็อตที่มีบทพูดสำหรับสร้างเสียง TTS');
      }
      for (const shot of speakingShots) {
        const speaker = project.cast.find((c) => c.id === shot.speakerId);
        const res = await api.generateTts(apiKey, {
          text: shot.dialogue,
          voiceName: speaker?.voiceName || 'Kore',
          emotion: shot.emotion,
          speed: shot.speed,
          pauseSec: shot.pauseSec,
        });
        const recommendedClip = Math.max(4, Math.min(8, Math.ceil(res.durationSec)));
        updateShot(shot.id, {
          ttsWavUrl: res.url,
          ttsDurationSec: res.durationSec,
          clipDurationSec: recommendedClip,
        });
      }
    });

  // ================= STEP 4: KEYFRAME & VEO 3 HANDLERS =================
  const handleGenKeyframe = (shot: ShotItem) =>
    runTask(`kf_${shot.id}`, async () => {
      const members = project.cast.filter((c) => shot.castIds.includes(c.id));
      const rules: string[] = [];
      if (project.extrasRules.shallowDof) rules.push('Out of focus background (shallow DOF)');
      if (project.extrasRules.noCameraLook) rules.push('Never looking at camera or talking');
      if (project.extrasRules.distinctFaces) rules.push('Visually distinct faces from main cast');

      const res = await api.generateKeyframe(apiKey, {
        visualAction: shot.visualAction || shot.dialogue || 'Cinematic movie scene',
        cameraAngle: shot.cameraAngle,
        cameraMode: shot.cameraMode,
        filmStyle: project.filmStyle,
        extrasCount: shot.extrasCount,
        extrasRules: rules.join(', '),
        castMembers: members.map((m) => ({
          name: m.name,
          role: m.role,
          description: m.description,
          refImageUrl: m.refImageUrl,
        })),
      });
      updateShot(shot.id, { keyframeUrl: res.url });
    });

  const handleGenVeo = (shot: ShotItem) =>
    runTask(`veo_${shot.id}`, async () => {
      const res = await api.generateVeoAndSplit(apiKey, {
        keyframeUrl: shot.keyframeUrl,
        visualAction: shot.visualAction,
        cameraAngle: shot.cameraAngle,
        cameraMode: shot.cameraMode,
        sfxTags: shot.sfxTags,
        durationSec: shot.clipDurationSec,
      });
      updateShot(shot.id, {
        silentVideoUrl: res.silentVideoUrl,
        sfxWavUrl: res.sfxWavUrl,
      });
    });

  const addSfxTag = (shot: ShotItem) => {
    const val = (sfxDrafts[shot.id] || '').trim();
    if (!val) return;
    updateShot(shot.id, { sfxTags: [...shot.sfxTags, val] });
    setSfxDrafts((d) => ({ ...d, [shot.id]: '' }));
  };

  const removeSfxTag = (shot: ShotItem, idx: number) => {
    updateShot(shot.id, { sfxTags: shot.sfxTags.filter((_, i) => i !== idx) });
  };

  // ================= STEP 5: MIXER & EXPORT HANDLERS =================
  const addExtraTrack = () => {
    setProject((p) => ({
      ...p,
      extraTracks: [
        ...p.extraTracks,
        {
          id: uid('track'),
          name: `แทร็กเสียงเสริม #${p.extraTracks.length + 1}`,
          fileUrl: '',
          originalName: '',
          volume: 30,
          muted: false,
        },
      ],
    }));
  };

  const updateExtraTrack = (id: string, patch: Partial<ProjectState['extraTracks'][number]>) => {
    setProject((p) => ({
      ...p,
      extraTracks: p.extraTracks.map((t) => (t.id === id ? { ...t, ...patch } : t)),
    }));
  };

  const removeExtraTrack = (id: string) => {
    setProject((p) => ({
      ...p,
      extraTracks: p.extraTracks.filter((t) => t.id !== id),
    }));
  };

  const handleUploadTrackFile = async (trackId: string, file?: File) => {
    if (!file) return;
    await runTask(`track_${trackId}`, async () => {
      const res = await api.uploadFile(file);
      updateExtraTrack(trackId, { fileUrl: res.url, originalName: res.originalName });
    });
  };

  const handleRenderMix = () =>
    runTask('render_mix', async () => {
      const res = await api.renderFinalMix(apiKey, {
        shots: project.shots.map((s) => ({
          silentVideoUrl: s.silentVideoUrl,
          sfxWavUrl: s.sfxWavUrl,
          ttsWavUrl: s.ttsWavUrl,
          durationSec: s.ttsDurationSec > 0 ? s.ttsDurationSec : s.clipDurationSec,
        })),
        ttsVolume: project.ttsVolume,
        sfxVolume: project.sfxVolume,
        autoDucking: project.autoDucking,
        extraTracks: project.extraTracks.map((t) => ({
          fileUrl: t.fileUrl,
          volume: t.volume,
          muted: t.muted,
        })),
      });
      setProject((p) => ({ ...p, finalMovieUrl: res.url }));
    });

  // Computed metrics
  const safeShotsCount = project.shots.filter((s) => s.cameraMode === 'safe').length;
  const safeRatio = project.shots.length > 0 ? Math.round((safeShotsCount / project.shots.length) * 100) : 0;
  const totalTtsDuration = project.shots.reduce((acc, s) => acc + (s.ttsDurationSec || 0), 0);

  const steps = [
    { num: 1, title: 'Cast & Quota', sub: `ตัวละคร (${project.cast.length})`, icon: Users },
    { num: 2, title: 'Script & Director', sub: `ช็อต (${project.shots.length})`, icon: FileText },
    { num: 3, title: 'TTS Studio', sub: 'เสียงพูดล็อคเวลา', icon: Mic },
    { num: 4, title: 'Keyframe & Veo 3', sub: 'ภาพ → วิดีโอ + SFX', icon: Film },
    { num: 5, title: 'Final Mix', sub: 'มิกซ์ 3 แทร็ก & Export', icon: Sliders },
  ];

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      <div className="max-w-6xl mx-auto px-4 py-5 space-y-5">
        {/* TOP HEADER */}
        <header className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4 space-y-3">
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
            <div className="flex items-center gap-3 flex-1 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-amber-500 text-zinc-950 flex items-center justify-center shrink-0">
                <Clapperboard className="w-5 h-5" />
              </div>
              <div className="flex-1 min-w-0">
                <input
                  type="text"
                  value={project.title}
                  onChange={(e) => setProject((p) => ({ ...p, title: e.target.value }))}
                  placeholder="ตั้งชื่อโปรเจกต์หนังของคุณ..."
                  className="bg-transparent text-base font-semibold text-zinc-100 placeholder:text-zinc-500 w-full focus:outline-none focus:border-b focus:border-amber-500"
                />
                <p className="text-xs text-zinc-400 mt-0.5">
                  100% Google Stack (Gemini API + Veo 3 + FFmpeg Audio Split)
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <button
                onClick={() => setShowKeyInput((v) => !v)}
                className={`inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg border transition cursor-pointer ${
                  apiKey
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                    : 'bg-amber-500/10 border-amber-500/40 text-amber-300'
                }`}
              >
                <Key className="w-3.5 h-3.5" />
                {apiKey ? 'ตั้งค่า Gemini API Key แล้ว' : 'ใส่ Gemini API Key'}
              </button>
              <button
                onClick={resetProject}
                className="inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-300 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                เริ่มโปรเจกต์ว่างใหม่
              </button>
            </div>
          </div>

          {showKeyInput && (
            <div className="pt-3 border-t border-zinc-800 flex flex-col sm:flex-row gap-2 items-stretch sm:items-center">
              <input
                type="password"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="วาง Gemini API Key ของคุณที่นี่ (เก็บไว้ในเบราว์เซอร์ของคุณเท่านั้น)"
                className="flex-1 bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-xs text-zinc-100 focus:outline-none focus:border-amber-500"
              />
              <button
                onClick={() => setShowKeyInput(false)}
                className="text-xs px-4 py-2 rounded-lg bg-amber-500 text-zinc-950 font-semibold cursor-pointer"
              >
                บันทึก Key
              </button>
            </div>
          )}
        </header>

        {/* ERROR BANNER */}
        {errorMsg && (
          <div className="bg-red-500/10 border border-red-500/30 text-red-300 rounded-xl px-4 py-3 text-xs flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
            <button onClick={() => setErrorMsg(null)} className="cursor-pointer hover:text-white">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* 5-STEP STEPPER */}
        <nav className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          {steps.map((s) => {
            const Icon = s.icon;
            const active = step === s.num;
            return (
              <button
                key={s.num}
                onClick={() => setStep(s.num)}
                className={`text-left p-3 rounded-xl border transition cursor-pointer ${
                  active
                    ? 'bg-amber-500 text-zinc-950 border-amber-400'
                    : 'bg-zinc-900 text-zinc-200 border-zinc-800 hover:border-zinc-600'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold opacity-75">STEP {s.num}</span>
                  <Icon className="w-4 h-4 opacity-80" />
                </div>
                <div className="text-sm font-semibold mt-1">{s.title}</div>
                <div className="text-xs opacity-75 truncate">{s.sub}</div>
              </button>
            );
          })}
        </nav>

        {/* ==================== STEP 1: CAST & QUOTA ==================== */}
        {step === 1 && (
          <section className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2 bg-zinc-900 border border-zinc-800 rounded-2xl p-4 space-y-4">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div>
                  <h2 className="text-sm font-semibold">คลังตัวละครหลัก ({project.cast.length})</h2>
                  <p className="text-xs text-zinc-400">
                    เพิ่มหรือลบตัวละครได้อิสระ ล็อคภาพอ้างอิงและเสียง Gemini TTS ประจำตัว
                  </p>
                </div>
                <button
                  onClick={addCastMember}
                  className="inline-flex items-center gap-1.5 text-xs px-3 py-2 rounded-lg bg-amber-500 text-zinc-950 font-semibold cursor-pointer hover:bg-amber-400"
                >
                  <Plus className="w-4 h-4" />
                  เพิ่มตัวละคร
                </button>
              </div>

              {project.cast.length === 0 ? (
                <div className="border border-dashed border-zinc-700 rounded-xl p-10 text-center space-y-2">
                  <Users className="w-8 h-8 text-zinc-600 mx-auto" />
                  <p className="text-sm text-zinc-400">ยังไม่มีตัวละครในโปรเจกต์</p>
                  <p className="text-xs text-zinc-500">
                    กดปุ่ม "+ เพิ่มตัวละคร" เพื่อเริ่มสร้างพระเอก นางเอก หรือตัวละครที่ต้องการ
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {project.cast.map((c) => {
                    const isBusy = busyId === `cast_${c.id}`;
                    return (
                      <div
                        key={c.id}
                        className="bg-zinc-950 border border-zinc-800 rounded-xl p-3 space-y-3"
                      >
                        <div className="flex items-start gap-3">
                          <div className="w-20 h-20 rounded-lg bg-zinc-900 border border-zinc-800 overflow-hidden shrink-0 flex items-center justify-center">
                            {c.refImageUrl ? (
                              <img
                                src={c.refImageUrl}
                                alt={c.name}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <span className="text-[11px] text-zinc-500 text-center px-1">
                                ยังไม่มีภาพ Ref
                              </span>
                            )}
                          </div>
                          <div className="flex-1 min-w-0 space-y-1.5">
                            <div className="flex items-center gap-1.5">
                              <input
                                type="text"
                                value={c.name}
                                onChange={(e) => updateCast(c.id, { name: e.target.value })}
                                placeholder="ชื่อตัวละคร (เช่น พระเอก)"
                                className="flex-1 bg-zinc-900 border border-zinc-800 rounded-md px-2 py-1 text-xs text-zinc-100 focus:outline-none focus:border-amber-500"
                              />
                              <button
                                onClick={() => removeCast(c.id)}
                                title="ลบตัวละคร"
                                className="p-1.5 rounded-md bg-zinc-900 border border-zinc-800 text-red-400 hover:bg-red-500/10 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            <input
                              type="text"
                              value={c.role}
                              onChange={(e) => updateCast(c.id, { role: e.target.value })}
                              placeholder="บทบาท (เช่น พระเอก, นางเอก, ตัวร้าย)"
                              className="w-full bg-zinc-900 border border-zinc-800 rounded-md px-2 py-1 text-xs text-zinc-300 focus:outline-none focus:border-amber-500"
                            />
                          </div>
                        </div>

                        <textarea
                          rows={2}
                          value={c.description}
                          onChange={(e) => updateCast(c.id, { description: e.target.value })}
                          placeholder="ลักษณะคงที่ (Visual DNA): เพศ อายุ ทรงผม ชุดที่ใส่..."
                          className="w-full bg-zinc-900 border border-zinc-800 rounded-lg p-2 text-xs text-zinc-200 focus:outline-none focus:border-amber-500"
                        />

                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="text-zinc-400 shrink-0">เสียง TTS:</span>
                          <select
                            value={c.voiceName}
                            onChange={(e) => updateCast(c.id, { voiceName: e.target.value })}
                            className="flex-1 bg-zinc-900 border border-zinc-800 rounded-md px-2 py-1 text-xs text-zinc-200"
                          >
                            {GEMINI_VOICES.map((v) => (
                              <option key={v.id} value={v.id}>
                                {v.label}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="flex items-center gap-2 pt-1">
                          <button
                            disabled={isBusy}
                            onClick={() => handleGenCastRef(c)}
                            className="flex-1 inline-flex items-center justify-center gap-1.5 text-xs py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-100 cursor-pointer disabled:opacity-50"
                          >
                            {isBusy ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                            )}
                            เจนภาพ Ref
                          </button>
                          <label className="inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 cursor-pointer">
                            <Upload className="w-3.5 h-3.5" />
                            อัปโหลด
                            <input
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={(e) => handleUploadCastRef(c.id, e.target.files?.[0])}
                            />
                          </label>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* EXTRAS QUOTA & FILM STYLE */}
            <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4 space-y-4">
              <div>
                <h2 className="text-sm font-semibold">โควต้าตัวประกอบ &amp; สไตล์หนัง</h2>
                <p className="text-xs text-zinc-400">
                  กำหนดจำนวนตัวประกอบเริ่มต้น เพื่อกัน AI เจนคนเกินหรือหน้าซ้ำ
                </p>
              </div>

              <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-3 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium">จำนวนตัวประกอบเริ่มต้น</span>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() =>
                        setProject((p) => ({
                          ...p,
                          defaultExtrasCount: Math.max(0, p.defaultExtrasCount - 1),
                        }))
                      }
                      className="w-7 h-7 rounded-md bg-zinc-900 border border-zinc-700 text-sm font-bold cursor-pointer hover:border-amber-500"
                    >
                      −
                    </button>
                    <span className="font-mono text-sm font-semibold w-12 text-center text-amber-400">
                      {project.defaultExtrasCount} คน
                    </span>
                    <button
                      onClick={() =>
                        setProject((p) => ({
                          ...p,
                          defaultExtrasCount: Math.min(20, p.defaultExtrasCount + 1),
                        }))
                      }
                      className="w-7 h-7 rounded-md bg-zinc-900 border border-zinc-700 text-sm font-bold cursor-pointer hover:border-amber-500"
                    >
                      +
                    </button>
                  </div>
                </div>
                <input
                  type="range"
                  min={0}
                  max={20}
                  value={project.defaultExtrasCount}
                  onChange={(e) =>
                    setProject((p) => ({ ...p, defaultExtrasCount: Number(e.target.value) }))
                  }
                  className="w-full accent-amber-500 cursor-pointer"
                />
              </div>

              <div className="space-y-2 text-xs text-zinc-300">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={project.extrasRules.shallowDof}
                    onChange={(e) =>
                      setProject((p) => ({
                        ...p,
                        extrasRules: { ...p.extrasRules, shallowDof: e.target.checked },
                      }))
                    }
                    className="accent-amber-500"
                  />
                  เบลอตัวประกอบฉากหลัง (Shallow DOF)
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={project.extrasRules.noCameraLook}
                    onChange={(e) =>
                      setProject((p) => ({
                        ...p,
                        extrasRules: { ...p.extrasRules, noCameraLook: e.target.checked },
                      }))
                    }
                    className="accent-amber-500"
                  />
                  ห้ามตัวประกอบมองกล้องหรือขยับปาก
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={project.extrasRules.distinctFaces}
                    onChange={(e) =>
                      setProject((p) => ({
                        ...p,
                        extrasRules: { ...p.extrasRules, distinctFaces: e.target.checked },
                      }))
                    }
                    className="accent-amber-500"
                  />
                  บังคับหน้าตาต่างจากตัวละครหลัก 100%
                </label>
              </div>

              <div className="pt-3 border-t border-zinc-800 space-y-1.5">
                <label className="text-xs text-zinc-400 block">สไตล์ภาพของหนัง:</label>
                <select
                  value={project.filmStyle}
                  onChange={(e) => setProject((p) => ({ ...p, filmStyle: e.target.value }))}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-zinc-200"
                >
                  {FILM_STYLES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </section>
        )}

        {/* ==================== STEP 2: SCRIPT & DIALOGUE DOCTOR ==================== */}
        {step === 2 && (
          <section className="space-y-4">
            {/* Plot Idea -> AI Shot Generator */}
            <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div>
                  <h2 className="text-sm font-semibold">ช่วยคิดเรื่อง &amp; แตก Shot List อัตโนมัติ (กฎ 70/30)</h2>
                  <p className="text-xs text-zinc-400">
                    พิมพ์พล็อตคร่าวๆ ให้ Gemini ช่วยแตกช็อต หรือจะกดเพิ่มช็อตเองทีละช็อตด้านล่างก็ได้
                  </p>
                </div>
                <div className="flex items-center gap-2 text-xs">
                  <span className="text-zinc-400">จำนวนช็อต:</span>
                  <button
                    onClick={() => setScriptShotCount((n) => Math.max(1, n - 1))}
                    className="w-6 h-6 rounded bg-zinc-800 border border-zinc-700 font-bold cursor-pointer"
                  >
                    −
                  </button>
                  <span className="font-mono w-6 text-center">{scriptShotCount}</span>
                  <button
                    onClick={() => setScriptShotCount((n) => Math.min(15, n + 1))}
                    className="w-6 h-6 rounded bg-zinc-800 border border-zinc-700 font-bold cursor-pointer"
                  >
                    +
                  </button>
                </div>
              </div>

              <textarea
                rows={2}
                value={project.plot}
                onChange={(e) => setProject((p) => ({ ...p, plot: e.target.value }))}
                placeholder="พิมพ์พล็อตเรื่องหรือเหตุการณ์ในฉากนี้..."
                className="w-full bg-zinc-950 border border-zinc-800 rounded-xl p-3 text-xs text-zinc-100 focus:outline-none focus:border-amber-500"
              />

              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-2 text-xs">
                  <span className="text-zinc-400">โทนเรื่อง:</span>
                  <input
                    type="text"
                    value={scriptTone}
                    onChange={(e) => setScriptTone(e.target.value)}
                    className="bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs text-zinc-200 w-44"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <button
                    disabled={busyId === 'gen_script'}
                    onClick={handleGenerateScript}
                    className="inline-flex items-center gap-1.5 text-xs px-3.5 py-2 rounded-lg bg-amber-500 text-zinc-950 font-semibold cursor-pointer hover:bg-amber-400 disabled:opacity-50"
                  >
                    {busyId === 'gen_script' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5" />
                    )}
                    ให้ Gemini แตก Shot List
                  </button>
                  <button
                    onClick={addShot}
                    className="inline-flex items-center gap-1 text-xs px-3 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-100 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    เพิ่มช็อตเอง
                  </button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              {/* Shot List */}
              <div className="lg:col-span-2 bg-zinc-900 border border-zinc-800 rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <h3 className="text-sm font-semibold">รายการช็อตทั้งหมด ({project.shots.length})</h3>
                  {project.shots.length > 0 && (
                    <span className="text-xs px-2.5 py-1 rounded-full bg-zinc-950 border border-zinc-800 text-emerald-400">
                      มุมกล้องเนียน 100%: {safeRatio}% ({safeShotsCount}/{project.shots.length})
                    </span>
                  )}
                </div>

                {project.shots.length === 0 ? (
                  <div className="border border-dashed border-zinc-700 rounded-xl p-10 text-center space-y-2">
                    <FileText className="w-8 h-8 text-zinc-600 mx-auto" />
                    <p className="text-sm text-zinc-400">ยังไม่มีช็อตในสคริปต์</p>
                    <p className="text-xs text-zinc-500">
                      กด "+ เพิ่มช็อตเอง" หรือพิมพ์พล็อตด้านบนแล้วให้ Gemini ช่วยแตกช็อตได้เลย
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {project.shots.map((s, idx) => (
                      <div
                        key={s.id}
                        className="bg-zinc-950 border border-zinc-800 rounded-xl p-3 space-y-2.5"
                      >
                        <div className="flex items-center justify-between flex-wrap gap-2">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs font-mono font-bold px-2 py-0.5 rounded bg-zinc-900 border border-zinc-700">
                              SHOT {String(idx + 1).padStart(2, '0')}
                            </span>
                            <select
                              value={s.speakerId}
                              onChange={(e) => updateShot(s.id, { speakerId: e.target.value })}
                              className="bg-zinc-900 border border-zinc-800 rounded-md px-2 py-1 text-xs text-amber-300"
                            >
                              <option value="">-- ไม่มีคนพูด --</option>
                              {project.cast.map((c) => (
                                <option key={c.id} value={c.id}>
                                  คนพูด: {c.name || '(ยังไม่ตั้งชื่อ)'}
                                </option>
                              ))}
                            </select>
                            <select
                              value={s.cameraMode}
                              onChange={(e) =>
                                updateShot(s.id, {
                                  cameraMode: e.target.value as 'safe' | 'mouth',
                                })
                              }
                              className="bg-zinc-900 border border-zinc-800 rounded-md px-2 py-1 text-xs text-zinc-200"
                            >
                              <option value="safe">มุมไม่เห็นปาก (เนียน 100%)</option>
                              <option value="mouth">มุมเห็นปาก (Veo ขยับปาก)</option>
                            </select>
                          </div>

                          <div className="flex items-center gap-1">
                            <button
                              disabled={idx === 0}
                              onClick={() => moveShot(idx, -1)}
                              className="p-1 rounded bg-zinc-900 border border-zinc-800 disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              disabled={idx === project.shots.length - 1}
                              onClick={() => moveShot(idx, 1)}
                              className="p-1 rounded bg-zinc-900 border border-zinc-800 disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => removeShot(s.id)}
                              className="p-1 rounded bg-zinc-900 border border-zinc-800 text-red-400 hover:bg-red-500/10 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <input
                            type="text"
                            value={s.cameraAngle}
                            onChange={(e) => updateShot(s.id, { cameraAngle: e.target.value })}
                            placeholder="มุมกล้อง (เช่น OTS ข้ามไหล่, Reaction, Wide)"
                            className="bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs text-zinc-200"
                          />
                          <div className="flex items-center justify-between bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1 text-xs">
                            <span className="text-zinc-400">ตัวประกอบในช็อตนี้:</span>
                            <div className="flex items-center gap-2">
                              <button
                                onClick={() =>
                                  updateShot(s.id, { extrasCount: Math.max(0, s.extrasCount - 1) })
                                }
                                className="px-1.5 font-bold cursor-pointer"
                              >
                                −
                              </button>
                              <span className="font-mono text-amber-400">{s.extrasCount}</span>
                              <button
                                onClick={() =>
                                  updateShot(s.id, { extrasCount: Math.min(20, s.extrasCount + 1) })
                                }
                                className="px-1.5 font-bold cursor-pointer"
                              >
                                +
                              </button>
                            </div>
                          </div>
                        </div>

                        {project.cast.length > 0 && (
                          <div className="flex items-center gap-1.5 flex-wrap text-xs">
                            <span className="text-zinc-500">ตัวละครในเฟรม:</span>
                            {project.cast.map((c) => {
                              const selected = s.castIds.includes(c.id);
                              return (
                                <button
                                  key={c.id}
                                  onClick={() => toggleShotCast(s, c.id)}
                                  className={`px-2 py-0.5 rounded-full border cursor-pointer transition ${
                                    selected
                                      ? 'bg-amber-500/20 border-amber-500 text-amber-300'
                                      : 'bg-zinc-900 border-zinc-800 text-zinc-500'
                                  }`}
                                >
                                  {c.name || '(ไม่มีชื่อ)'}
                                </button>
                              );
                            })}
                          </div>
                        )}

                        <input
                          type="text"
                          value={s.visualAction}
                          onChange={(e) => updateShot(s.id, { visualAction: e.target.value })}
                          placeholder="คำอธิบายภาพและการเคลื่อนไหวในช็อตนี้..."
                          className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs text-zinc-200"
                        />

                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between">
                            <span className="text-xs text-zinc-400">บทพูด (Dialogue):</span>
                            <button
                              disabled={busyId === `polish_${s.id}`}
                              onClick={() => handlePolishDialogue(s)}
                              className="inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-md bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-amber-300 cursor-pointer disabled:opacity-50"
                            >
                              {busyId === `polish_${s.id}` ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <Sparkles className="w-3 h-3" />
                              )}
                              เกลาบทพูด (Dialogue Doctor)
                            </button>
                          </div>
                          <textarea
                            rows={2}
                            value={s.dialogue}
                            onChange={(e) => updateShot(s.id, { dialogue: e.target.value })}
                            placeholder="พิมพ์บทพูดของช็อตนี้ (หรือเว้นว่างถ้าเป็นช็อตเงียบ)..."
                            className="w-full bg-zinc-900 border border-zinc-800 rounded-lg p-2 text-xs text-zinc-100 focus:outline-none focus:border-amber-500"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* AI Dialogue Doctor Panel */}
              <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4 space-y-3 h-fit">
                <div>
                  <h3 className="text-sm font-semibold">AI Dialogue Doctor</h3>
                  <p className="text-xs text-zinc-400">
                    กดปุ่ม "เกลาบทพูด" ที่ช็อตใดก็ได้ เพื่อให้ Gemini ช่วยปรับคำพูดให้เข้าปาก
                  </p>
                </div>

                {polishOptions.length === 0 ? (
                  <div className="border border-dashed border-zinc-800 rounded-xl p-6 text-center text-xs text-zinc-500">
                    ยังไม่มีผลลัพธ์การเกลาบทพูด
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {polishOptions.map((opt, i) => (
                      <div
                        key={i}
                        className="bg-zinc-950 border border-zinc-800 rounded-xl p-3 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-amber-400">{opt.tone}</span>
                          <button
                            onClick={() => {
                              if (polishTargetId) {
                                updateShot(polishTargetId, { dialogue: opt.text });
                              }
                            }}
                            className="text-xs px-2.5 py-1 rounded bg-amber-500 text-zinc-950 font-semibold cursor-pointer"
                          >
                            ใช้บทนี้
                          </button>
                        </div>
                        <p className="text-xs text-zinc-200 leading-relaxed">"{opt.text}"</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </section>
        )}

        {/* ==================== STEP 3: AUDIO-FIRST TTS ==================== */}
        {step === 3 && (
          <section className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4 space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div>
                <h2 className="text-sm font-semibold">Audio-First Gemini TTS (สร้างเสียงพูดก่อนล็อคเวลา)</h2>
                <p className="text-xs text-zinc-400">
                  ปรับอารมณ์ ความเร็ว และจังหวะเว้นวรรคของแต่ละช็อต แล้วสร้างไฟล์เสียง WAV เพื่อล็อคเวลาวิดีโอ
                </p>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-mono px-3 py-1.5 rounded-full bg-zinc-950 border border-zinc-800 text-emerald-400">
                  เวลารวม TTS: {totalTtsDuration.toFixed(1)}s
                </span>
                <button
                  disabled={busyId === 'tts_all' || project.shots.length === 0}
                  onClick={handleGenAllTts}
                  className="inline-flex items-center gap-1.5 text-xs px-3.5 py-2 rounded-lg bg-amber-500 text-zinc-950 font-semibold cursor-pointer hover:bg-amber-400 disabled:opacity-40"
                >
                  {busyId === 'tts_all' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Mic className="w-3.5 h-3.5" />
                  )}
                  สร้างเสียงทั้งหมด
                </button>
              </div>
            </div>

            {project.shots.length === 0 ? (
              <div className="border border-dashed border-zinc-700 rounded-xl p-10 text-center text-xs text-zinc-500">
                ยังไม่มีช็อต กรุณาเพิ่มช็อตใน STEP 2 ก่อนครับ
              </div>
            ) : (
              <div className="space-y-3">
                {project.shots.map((s, idx) => {
                  const speaker = project.cast.find((c) => c.id === s.speakerId);
                  const isBusy = busyId === `tts_${s.id}`;
                  return (
                    <div
                      key={s.id}
                      className="bg-zinc-950 border border-zinc-800 rounded-xl p-3 space-y-3"
                    >
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-mono font-bold px-2 py-0.5 rounded bg-zinc-900 border border-zinc-700">
                            SHOT {String(idx + 1).padStart(2, '0')}
                          </span>
                          <span className="text-xs font-medium text-amber-300">
                            {speaker ? `${speaker.name} (${speaker.voiceName})` : 'ไม่ได้เลือกตัวละคร (Kore)'}
                          </span>
                        </div>

                        <div className="flex items-center gap-2 flex-wrap text-xs">
                          <div className="flex items-center gap-1 bg-zinc-900 border border-zinc-800 rounded-md px-2 py-1">
                            <span className="text-zinc-400">ความเร็ว:</span>
                            <button
                              onClick={() =>
                                updateShot(s.id, {
                                  speed: Math.max(0.6, +(s.speed - 0.1).toFixed(1)),
                                })
                              }
                              className="px-1 font-bold cursor-pointer"
                            >
                              −
                            </button>
                            <span className="font-mono w-8 text-center">{s.speed.toFixed(1)}x</span>
                            <button
                              onClick={() =>
                                updateShot(s.id, {
                                  speed: Math.min(1.6, +(s.speed + 0.1).toFixed(1)),
                                })
                              }
                              className="px-1 font-bold cursor-pointer"
                            >
                              +
                            </button>
                          </div>

                          <div className="flex items-center gap-1 bg-zinc-900 border border-zinc-800 rounded-md px-2 py-1">
                            <span className="text-zinc-400">เว้นวรรค:</span>
                            <button
                              onClick={() =>
                                updateShot(s.id, {
                                  pauseSec: Math.max(0, +(s.pauseSec - 0.2).toFixed(1)),
                                })
                              }
                              className="px-1 font-bold cursor-pointer"
                            >
                              −
                            </button>
                            <span className="font-mono w-8 text-center">
                              {s.pauseSec.toFixed(1)}s
                            </span>
                            <button
                              onClick={() =>
                                updateShot(s.id, {
                                  pauseSec: Math.min(4, +(s.pauseSec + 0.2).toFixed(1)),
                                })
                              }
                              className="px-1 font-bold cursor-pointer"
                            >
                              +
                            </button>
                          </div>

                          <button
                            disabled={isBusy || !s.dialogue.trim()}
                            onClick={() => handleGenTts(s)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-100 cursor-pointer disabled:opacity-40"
                          >
                            {isBusy ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Mic className="w-3.5 h-3.5 text-amber-400" />
                            )}
                            สร้างเสียง TTS
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                        <input
                          type="text"
                          value={s.emotion}
                          onChange={(e) => updateShot(s.id, { emotion: e.target.value })}
                          placeholder="สั่งอารมณ์น้ำเสียง (เช่น แผ่วเบา, โกรธ, กระซิบ)"
                          className="bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs text-zinc-200"
                        />
                        <div className="md:col-span-2 bg-zinc-900/60 border border-zinc-800/80 rounded-lg px-3 py-1.5 text-xs text-zinc-300">
                          {s.dialogue || <span className="text-zinc-500">(ช็อตนี้ไม่มีบทพูด)</span>}
                        </div>
                      </div>

                      {s.ttsWavUrl && (
                        <div className="flex items-center gap-3 pt-1">
                          <audio controls src={s.ttsWavUrl} className="h-8 flex-1" />
                          <span className="text-xs font-mono px-2.5 py-1 rounded bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 shrink-0">
                            ล็อคเวลา: {s.ttsDurationSec}s
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* ==================== STEP 4: KEYFRAME -> VEO 3 + FFMPEG SPLIT ==================== */}
        {step === 4 && (
          <section className="space-y-4">
            {project.shots.length === 0 ? (
              <div className="bg-zinc-900 border border-dashed border-zinc-700 rounded-2xl p-10 text-center text-xs text-zinc-500">
                ยังไม่มีช็อต กรุณาเพิ่มช็อตใน STEP 2 ก่อนครับ
              </div>
            ) : (
              project.shots.map((s, idx) => {
                const isKfBusy = busyId === `kf_${s.id}`;
                const isVeoBusy = busyId === `veo_${s.id}`;
                return (
                  <div
                    key={s.id}
                    className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4 space-y-4"
                  >
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-mono font-bold px-2.5 py-1 rounded bg-zinc-950 border border-zinc-700">
                          SHOT {String(idx + 1).padStart(2, '0')}
                        </span>
                        <span className="text-xs text-zinc-300">{s.cameraAngle}</span>
                        <span className="text-xs px-2 py-0.5 rounded-full bg-zinc-950 border border-zinc-800 text-zinc-400">
                          ตัวประกอบ {s.extrasCount} คน
                        </span>
                      </div>

                      <div className="flex items-center gap-2 text-xs">
                        <span className="text-zinc-400">ความยาว Veo 3:</span>
                        <button
                          onClick={() =>
                            updateShot(s.id, {
                              clipDurationSec: Math.max(4, s.clipDurationSec - 1),
                            })
                          }
                          className="w-6 h-6 rounded bg-zinc-800 border border-zinc-700 font-bold cursor-pointer"
                        >
                          −
                        </button>
                        <span className="font-mono w-7 text-center">{s.clipDurationSec}s</span>
                        <button
                          onClick={() =>
                            updateShot(s.id, {
                              clipDurationSec: Math.min(8, s.clipDurationSec + 1),
                            })
                          }
                          className="w-6 h-6 rounded bg-zinc-800 border border-zinc-700 font-bold cursor-pointer"
                        >
                          +
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                      {/* 4A Keyframe */}
                      <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-3 space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold">4A. Scene Keyframe (Gemini Image)</span>
                          <button
                            disabled={isKfBusy}
                            onClick={() => handleGenKeyframe(s)}
                            className="inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-amber-300 cursor-pointer disabled:opacity-50"
                          >
                            {isKfBusy ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Sparkles className="w-3.5 h-3.5" />
                            )}
                            สร้างภาพ Keyframe
                          </button>
                        </div>

                        <div className="aspect-video rounded-lg bg-zinc-900 border border-zinc-800 overflow-hidden flex items-center justify-center">
                          {s.keyframeUrl ? (
                            <img
                              src={s.keyframeUrl}
                              alt={`Keyframe ${idx + 1}`}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <span className="text-xs text-zinc-500">
                              ยังไม่ได้สร้างภาพตั้งต้น (Keyframe)
                            </span>
                          )}
                        </div>
                      </div>

                      {/* 4B Veo 3 + FFmpeg Split */}
                      <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-3 space-y-3">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span className="text-xs font-semibold">
                            4B. Veo 3 (SFX Only) + FFmpeg Split
                          </span>
                          <button
                            disabled={isVeoBusy}
                            onClick={() => handleGenVeo(s)}
                            className="inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg bg-amber-500 text-zinc-950 font-semibold cursor-pointer hover:bg-amber-400 disabled:opacity-50"
                          >
                            {isVeoBusy ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Film className="w-3.5 h-3.5" />
                            )}
                            {isVeoBusy ? 'กำลังสร้าง Veo 3...' : 'สร้างวิดีโอ + แยก SFX'}
                          </button>
                        </div>

                        {/* SFX Tags (Add/Remove) */}
                        <div className="space-y-2">
                          <div className="flex flex-wrap gap-1.5">
                            <span className="text-[11px] px-2 py-0.5 rounded-full bg-red-500/10 border border-red-500/30 text-red-300">
                              ห้ามมีเสียงพูด (No Dialogue)
                            </span>
                            {s.sfxTags.map((tag, tIdx) => (
                              <span
                                key={tIdx}
                                className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-zinc-900 border border-zinc-700 text-zinc-200"
                              >
                                {tag}
                                <button
                                  onClick={() => removeSfxTag(s, tIdx)}
                                  className="text-red-400 hover:text-red-300 cursor-pointer"
                                >
                                  ×
                                </button>
                              </span>
                            ))}
                          </div>
                          <div className="flex gap-1.5">
                            <input
                              type="text"
                              value={sfxDrafts[s.id] || ''}
                              onChange={(e) =>
                                setSfxDrafts((d) => ({ ...d, [s.id]: e.target.value }))
                              }
                              onKeyDown={(e) => e.key === 'Enter' && addSfxTag(s)}
                              placeholder="เพิ่มแท็กเสียง SFX เช่น เสียงฝนตก, เสียงฝีเท้า..."
                              className="flex-1 bg-zinc-900 border border-zinc-800 rounded-md px-2.5 py-1 text-xs text-zinc-200"
                            />
                            <button
                              onClick={() => addSfxTag(s)}
                              className="text-xs px-2.5 py-1 rounded-md bg-zinc-800 border border-zinc-700 cursor-pointer"
                            >
                              + เพิ่ม
                            </button>
                          </div>
                        </div>

                        {s.silentVideoUrl ? (
                          <div className="space-y-2">
                            <video
                              controls
                              muted
                              src={s.silentVideoUrl}
                              className="w-full aspect-video rounded-lg bg-black border border-zinc-800"
                            />
                            <div className="flex items-center gap-2 text-xs">
                              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                              <span className="text-zinc-400 shrink-0">แทร็ก SFX ที่แยกแล้ว:</span>
                              <audio controls src={s.sfxWavUrl} className="h-7 flex-1" />
                            </div>
                          </div>
                        ) : (
                          <div className="aspect-video rounded-lg bg-zinc-900 border border-dashed border-zinc-800 flex items-center justify-center text-xs text-zinc-500 text-center px-4">
                            เมื่อสร้างเสร็จ ระบบจะแยกเป็น video_silent.mp4 (เงียบ 100%) + sfx.wav ให้อัตโนมัติ
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </section>
        )}

        {/* ==================== STEP 5: FINAL 3-TRACK CINEMA MIX ==================== */}
        {step === 5 && (
          <section className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4 space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div>
                <h2 className="text-sm font-semibold">Final Cinema Mix &amp; Export (FFmpeg)</h2>
                <p className="text-xs text-zinc-400">
                  รวมภาพเงียบ + เสียงพูด TTS + เสียง SFX (Auto-Ducking) + แทร็กเพลง/เสียงเสริมที่คุณเพิ่มเอง
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={addExtraTrack}
                  className="inline-flex items-center gap-1 text-xs px-3 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-100 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  เพิ่มแทร็กเสียง (BGM / เสริม)
                </button>
                <button
                  disabled={busyId === 'render_mix'}
                  onClick={handleRenderMix}
                  className="inline-flex items-center gap-1.5 text-xs px-4 py-2 rounded-lg bg-amber-500 text-zinc-950 font-semibold cursor-pointer hover:bg-amber-400 disabled:opacity-50"
                >
                  {busyId === 'render_mix' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Film className="w-3.5 h-3.5" />
                  )}
                  {busyId === 'render_mix' ? 'กำลัง Render...' : 'Export Final Movie (.mp4)'}
                </button>
              </div>
            </div>

            {/* Core Track 1: TTS */}
            <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center gap-3">
              <div className="w-48 shrink-0">
                <div className="text-xs font-semibold text-amber-400">Track 1: TTS Dialogue</div>
                <div className="text-[11px] text-zinc-500">เสียงพูดจาก Gemini TTS</div>
              </div>
              <div className="flex-1 h-2 bg-zinc-800 rounded-full overflow-hidden">
                <div
                  style={{ width: `${project.ttsVolume}%` }}
                  className="h-full bg-amber-500 transition-all"
                />
              </div>
              <div className="flex items-center gap-2 w-40 shrink-0 text-xs">
                <input
                  type="range"
                  min={0}
                  max={150}
                  value={project.ttsVolume}
                  onChange={(e) =>
                    setProject((p) => ({ ...p, ttsVolume: Number(e.target.value) }))
                  }
                  className="w-full accent-amber-500"
                />
                <span className="font-mono w-10 text-right">{project.ttsVolume}%</span>
              </div>
            </div>

            {/* Core Track 2: Veo 3 SFX */}
            <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center gap-3">
              <div className="w-48 shrink-0 space-y-1">
                <div className="text-xs font-semibold text-emerald-400">Track 2: Veo 3 SFX</div>
                <label className="inline-flex items-center gap-1.5 text-[11px] text-zinc-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={project.autoDucking}
                    onChange={(e) =>
                      setProject((p) => ({ ...p, autoDucking: e.target.checked }))
                    }
                    className="accent-emerald-500"
                  />
                  Auto-Ducking (ลด SFX ตอนคนพูด)
                </label>
              </div>
              <div className="flex-1 h-2 bg-zinc-800 rounded-full overflow-hidden">
                <div
                  style={{ width: `${Math.min(100, project.sfxVolume)}%` }}
                  className="h-full bg-emerald-500 transition-all"
                />
              </div>
              <div className="flex items-center gap-2 w-40 shrink-0 text-xs">
                <input
                  type="range"
                  min={0}
                  max={150}
                  value={project.sfxVolume}
                  onChange={(e) =>
                    setProject((p) => ({ ...p, sfxVolume: Number(e.target.value) }))
                  }
                  className="w-full accent-emerald-500"
                />
                <span className="font-mono w-10 text-right">{project.sfxVolume}%</span>
              </div>
            </div>

            {/* Dynamic Extra Tracks (BGM / Custom Audio) */}
            {project.extraTracks.map((tr) => (
              <div
                key={tr.id}
                className="bg-zinc-950 border border-zinc-800 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center gap-3"
              >
                <div className="w-48 shrink-0 space-y-1">
                  <input
                    type="text"
                    value={tr.name}
                    onChange={(e) => updateExtraTrack(tr.id, { name: e.target.value })}
                    className="bg-transparent text-xs font-semibold text-zinc-200 w-full focus:outline-none focus:underline"
                  />
                  <label className="inline-flex items-center gap-1 text-[11px] text-amber-300 cursor-pointer hover:underline">
                    <Upload className="w-3 h-3" />
                    {tr.originalName || 'อัปโหลดไฟล์เสียง (.mp3/.wav)'}
                    <input
                      type="file"
                      accept="audio/*"
                      className="hidden"
                      onChange={(e) => handleUploadTrackFile(tr.id, e.target.files?.[0])}
                    />
                  </label>
                </div>

                <div className="flex-1 h-2 bg-zinc-800 rounded-full overflow-hidden">
                  <div
                    style={{ width: tr.muted ? '0%' : `${Math.min(100, tr.volume)}%` }}
                    className="h-full bg-sky-400 transition-all"
                  />
                </div>

                <div className="flex items-center gap-2 shrink-0 text-xs">
                  <button
                    onClick={() => updateExtraTrack(tr.id, { muted: !tr.muted })}
                    className="p-1.5 rounded bg-zinc-900 border border-zinc-800 cursor-pointer"
                  >
                    {tr.muted ? (
                      <VolumeX className="w-3.5 h-3.5 text-zinc-500" />
                    ) : (
                      <Volume2 className="w-3.5 h-3.5 text-sky-400" />
                    )}
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={tr.volume}
                    onChange={(e) => updateExtraTrack(tr.id, { volume: Number(e.target.value) })}
                    className="w-24 accent-sky-400"
                  />
                  <span className="font-mono w-9 text-right">{tr.volume}%</span>
                  <button
                    onClick={() => removeExtraTrack(tr.id)}
                    className="p-1.5 rounded bg-zinc-900 border border-zinc-800 text-red-400 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}

            {/* Final Rendered Movie Output */}
            {project.finalMovieUrl && (
              <div className="pt-4 border-t border-zinc-800 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-emerald-400">
                    หนังฉบับสมบูรณ์พร้อมดาวน์โหลดแล้ว
                  </span>
                  <a
                    href={project.finalMovieUrl}
                    download
                    className="inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg bg-emerald-500 text-zinc-950 font-semibold"
                  >
                    <Download className="w-3.5 h-3.5" />
                    ดาวน์โหลด (.mp4)
                  </a>
                </div>
                <video
                  controls
                  src={project.finalMovieUrl}
                  className="w-full max-w-2xl mx-auto rounded-xl border border-zinc-800 bg-black"
                />
              </div>
            )}
          </section>
        )}

        {/* BOTTOM NAVIGATION */}
        <footer className="flex items-center justify-between pt-2">
          <button
            disabled={step === 1}
            onClick={() => setStep((s) => Math.max(1, s - 1))}
            className="text-xs px-4 py-2 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-200 disabled:opacity-30 cursor-pointer"
          >
            ← ขั้นตอนก่อนหน้า
          </button>
          <span className="text-xs font-mono text-zinc-500">STEP {step} / 5</span>
          <button
            disabled={step === 5}
            onClick={() => setStep((s) => Math.min(5, s + 1))}
            className="text-xs px-4 py-2 rounded-lg bg-amber-500 text-zinc-950 font-semibold disabled:opacity-30 cursor-pointer"
          >
            ขั้นตอนถัดไป →
          </button>
        </footer>
      </div>
    </div>
  );
}
