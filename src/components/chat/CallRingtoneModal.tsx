import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Film,
  Loader2,
  Music,
  Play,
  Square,
  Trash2,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import { useBackButtonClose } from '../../hooks/useOverlayDismiss';
import {
  DEFAULT_RINGTONE_PRESETS,
  RingtonePreference,
  RingtonePresetId,
  ringtoneService,
} from '../../services/ringtoneService';

interface CallRingtoneModalProps {
  isOpen: boolean;
  onClose: () => void;
  userId?: string;
  familyId?: string;
}

export const CallRingtoneModal: React.FC<CallRingtoneModalProps> = ({
  isOpen,
  onClose,
  userId,
  familyId,
}) => {
  const [pref, setPref] = useState<RingtonePreference>(() =>
    ringtoneService.getPreference(userId)
  );
  const [previewClip, setPreviewClip] = useState<{
    url: string;
    mediaType: 'audio' | 'video';
    fileName: string;
    isObjectUrl: boolean;
  } | null>(null);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useBackButtonClose(isOpen, onClose, 'call-ringtone-modal');

  useEffect(() => {
    if (!isOpen) {
      ringtoneService.stopActivePlayback();
      setIsPreviewing(false);
      return;
    }

    let active = true;
    ringtoneService.syncFromCloud(userId, familyId).then((synced) => {
      if (active) setPref(synced);
    });
    const unsub = ringtoneService.subscribe(() => {
      if (active) setPref(ringtoneService.getPreference(userId));
    });
    return () => {
      active = false;
      unsub();
      ringtoneService.stopActivePlayback();
    };
  }, [isOpen, userId, familyId]);

  useEffect(() => {
    if (!isOpen || pref.mode !== 'custom') {
      setPreviewClip(null);
      return;
    }
    let cancelled = false;
    let objUrl: string | null = null;

    ringtoneService.getCustomClipUrl(userId).then((clip) => {
      if (cancelled) {
        if (clip?.url && clip.isObjectUrl) URL.revokeObjectURL(clip.url);
        return;
      }
      objUrl = clip?.isObjectUrl ? clip.url : null;
      setPreviewClip(clip);
    });

    return () => {
      cancelled = true;
      if (objUrl) URL.revokeObjectURL(objUrl);
    };
  }, [isOpen, pref.mode, pref.updatedAt, userId]);

  if (!isOpen) return null;

  const handleSelectPreset = async (presetId: RingtonePresetId) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    ringtoneService.stopActivePlayback();
    setIsPreviewing(false);
    const updated = await ringtoneService.setPresetRingtone(userId, presetId, familyId);
    setPref(updated);

    setIsPreviewing(true);
    await ringtoneService.startIncomingRingtone(userId, { loop: false });
    setTimeout(() => setIsPreviewing(false), 2400);
  };

  const handleTogglePreview = async () => {
    setErrorMsg(null);
    if (isPreviewing) {
      ringtoneService.stopActivePlayback();
      setIsPreviewing(false);
      return;
    }
    setIsPreviewing(true);
    await ringtoneService.startIncomingRingtone(userId, {
      loop: false,
      onAutoplayBlocked: () => setErrorMsg('Tap Play again to enable audio preview.'),
    });
    setTimeout(() => setIsPreviewing(false), 3200);
  };

  const handleFilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErrorMsg(null);
    setSuccessMsg(null);
    setSaving(true);
    setUploadPct(0);
    ringtoneService.stopActivePlayback();
    setIsPreviewing(false);

    try {
      const updated = await ringtoneService.saveCustomRingtone(
        userId,
        file,
        familyId,
        setUploadPct
      );
      setPref(updated);
      setSuccessMsg(
        updated.customMediaType === 'video'
          ? 'Video Caller Tune saved & shared with family.'
          : 'Audio Caller Tune saved & shared with family.'
      );
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not save audio/video clip.');
    } finally {
      setSaving(false);
      setUploadPct(0);
    }
  };

  const handleClearCustom = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    ringtoneService.stopActivePlayback();
    setIsPreviewing(false);
    const updated = await ringtoneService.clearCustomRingtone(userId, familyId);
    setPref(updated);
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[85] bg-black/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-150"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl shadow-2xl border border-slate-200/80 dark:border-slate-800 max-h-[88vh] flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-emerald-50 dark:bg-emerald-950/70 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <Music className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                Call Ringtone & Caller Tune
              </h3>
              <p className="text-[11px] text-slate-400 truncate">
                Callers hear or see your clip while ringing
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-full text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            aria-label="Close ringtone settings"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-5 overflow-y-auto space-y-4">
          {/* Active Summary + Preview */}
          <div className="p-3.5 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/35 border border-emerald-200/70 dark:border-emerald-900/50 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                Active Ringtone / Caller Tune
              </p>
              <p className="text-xs font-extrabold text-slate-900 dark:text-white truncate mt-0.5">
                {pref.mode === 'custom'
                  ? pref.customFileName || 'Custom Media Clip'
                  : DEFAULT_RINGTONE_PRESETS.find((p) => p.id === pref.presetId)?.name ||
                    'Family Marimba'}
              </p>
            </div>

            <button
              type="button"
              onClick={handleTogglePreview}
              className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors"
            >
              {isPreviewing ? (
                <>
                  <Square className="w-3 h-3 fill-current" />
                  <span>Stop</span>
                </>
              ) : (
                <>
                  <Play className="w-3 h-3 fill-current" />
                  <span>Preview</span>
                </>
              )}
            </button>
          </div>

          {/* Upload Custom Audio or Video Clip */}
          <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/70 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-extrabold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                  <Film className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>Set Your Own Audio or Video</span>
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                  Pick MP3, M4A, WAV audio or MP4, WebM short video (max 15 MB). Stops automatically when call is answered.
                </p>
              </div>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="audio/*,video/*,.mp3,.m4a,.wav,.ogg,.mp4,.webm,.mov"
              onChange={handleFilePicked}
              className="hidden"
            />

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => fileInputRef.current?.click()}
                className="flex-1 min-h-[42px] px-3.5 py-2 rounded-xl bg-slate-900 dark:bg-emerald-600 hover:bg-slate-800 dark:hover:bg-emerald-500 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 transition-colors"
              >
                {saving ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Saving{uploadPct > 0 ? ` ${uploadPct}%` : '...'}</span>
                  </>
                ) : (
                  <>
                    <Upload className="w-3.5 h-3.5" />
                    <span>Choose Audio or Video Clip</span>
                  </>
                )}
              </button>

              {pref.mode === 'custom' && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleClearCustom}
                  className="min-h-[42px] px-3 py-2 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 text-rose-600 dark:text-rose-300 text-xs font-bold flex items-center gap-1.5 cursor-pointer hover:bg-rose-100"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Reset</span>
                </button>
              )}
            </div>

            {saving && uploadPct > 0 && (
              <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                <div
                  className="h-full bg-emerald-600 transition-all duration-150"
                  style={{ width: `${uploadPct}%` }}
                />
              </div>
            )}

            {pref.mode === 'custom' && previewClip && (
              <div className="rounded-xl overflow-hidden bg-black/90 border border-slate-200/30">
                {previewClip.mediaType === 'video' ? (
                  <video
                    src={previewClip.url}
                    controls
                    playsInline
                    className="w-full max-h-40 object-contain"
                  />
                ) : (
                  <div className="p-2.5 flex items-center gap-2.5 bg-slate-900 text-white">
                    <Volume2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    <audio src={previewClip.url} controls className="w-full h-8" />
                  </div>
                )}
              </div>
            )}

            {errorMsg && (
              <p className="text-xs font-semibold text-rose-600 dark:text-rose-400">{errorMsg}</p>
            )}
            {successMsg && (
              <p className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                ✓ {successMsg}
              </p>
            )}
          </div>

          {/* Preset Tones */}
          <div className="space-y-2">
            <p className="text-xs font-bold text-slate-500 dark:text-slate-400">
              Built-In Call Tones (Tap to select & hear)
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {DEFAULT_RINGTONE_PRESETS.map((preset) => {
                const selected = pref.mode === 'preset' && pref.presetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleSelectPreset(preset.id)}
                    className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                      selected
                        ? 'border-emerald-600 bg-emerald-50 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-100 ring-2 ring-emerald-500/20'
                        : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-extrabold truncate">{preset.name}</span>
                      {selected && <Check className="w-4 h-4 text-emerald-600 shrink-0" />}
                    </div>
                    <p className="text-[11px] text-slate-400 mt-0.5 truncate">
                      {preset.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
