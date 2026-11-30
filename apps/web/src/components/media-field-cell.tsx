import { useEffect, useRef, useState } from 'react';
import {
  Check,
  ImagePlus,
  Link2,
  Loader2,
  Mic,
  Pause,
  Play,
  Square,
  Upload,
  X,
} from 'lucide-react';
import { useI18n } from '@/i18n';
import {
  deleteDeckMediaIfOwned,
  isValidMediaUrl,
  MediaUploadError,
  uploadDeckMedia,
  type MediaKind,
} from '@/lib/media-storage';

interface MediaFieldCellProps {
  kind: MediaKind;
  value: string;
  uid: string | null;
  onChange: (nextUrl: string) => void;
  onBusyChange?: (busy: boolean) => void;
}

function pickRecorderMimeType(): string | undefined {
  if (typeof MediaRecorder === 'undefined' || !MediaRecorder.isTypeSupported) return undefined;
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  return candidates.find((t) => MediaRecorder.isTypeSupported(t));
}

function formatSeconds(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function MediaFieldCell({
  kind,
  value,
  uid,
  onChange,
  onBusyChange,
}: MediaFieldCellProps) {
  const { t } = useI18n();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [dragOver, setDragOver] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [brokenUrl, setBrokenUrl] = useState<string | null>(null);
  const imgBroken = Boolean(value) && brokenUrl === value;

  // URL paste mode
  const [urlMode, setUrlMode] = useState(false);
  const [urlDraft, setUrlDraft] = useState('');

  // Audio playback preview
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);

  // Audio recording
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const [recording, setRecording] = useState(false);
  const [recordSec, setRecordSec] = useState(0);

  // Track URLs uploaded in this editor session so replacing/clearing them cleans up Storage
  // without deleting media belonging to an already-saved deck if the user navigates away.
  const sessionUrlsRef = useRef<Set<string>>(new Set());

  const canRecord =
    kind === 'audio' &&
    typeof window !== 'undefined' &&
    typeof MediaRecorder !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia);

  const onBusyChangeRef = useRef(onBusyChange);
  useEffect(() => {
    onBusyChangeRef.current = onBusyChange;
  }, [onBusyChange]);

  useEffect(() => {
    onBusyChangeRef.current?.(uploading || recording);
  }, [uploading, recording]);

  // Recording timer
  useEffect(() => {
    if (!recording) return;
    const id = window.setInterval(() => setRecordSec((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [recording]);

  // Cleanup audio playback & mic stream on unmount
  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
      }
      streamRef.current?.getTracks().forEach((tr) => tr.stop());
      onBusyChangeRef.current?.(false);
    };
  }, []);

  const stopPreviewAudio = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      audioRef.current = null;
    }
    setPlaying(false);
  };

  const cleanupSessionUrl = (oldUrl: string) => {
    if (sessionUrlsRef.current.has(oldUrl)) {
      sessionUrlsRef.current.delete(oldUrl);
      void deleteDeckMediaIfOwned(oldUrl, uid);
    }
  };

  const handleUploadBlob = async (blob: Blob) => {
    setError(null);
    setUploading(true);
    setProgress(0);
    stopPreviewAudio();
    try {
      const url = await uploadDeckMedia(blob, kind, uid, setProgress);
      if (value && value !== url) cleanupSessionUrl(value);
      sessionUrlsRef.current.add(url);
      onChange(url);
      setUrlMode(false);
    } catch (err) {
      if (err instanceof MediaUploadError) {
        switch (err.code) {
          case 'invalid_type':
            setError(kind === 'image' ? t('editor.media_err_image_type') : t('editor.media_err_audio_type'));
            break;
          case 'too_large':
            setError(kind === 'image' ? t('editor.media_err_image_size') : t('editor.media_err_audio_size'));
            break;
          case 'not_signed_in':
            setError(t('editor.media_err_sign_in'));
            break;
          case 'quota_exceeded':
            setError(t('editor.media_err_quota'));
            break;
          default:
            setError(t('editor.media_err_upload'));
        }
      } else {
        setError(t('editor.media_err_upload'));
      }
    } finally {
      setUploading(false);
      setProgress(0);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) void handleUploadBlob(file);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    if (uploading || recording) return;
    const file = e.dataTransfer.files?.[0];
    if (file) void handleUploadBlob(file);
  };

  const handlePaste = (e: React.ClipboardEvent) => {
    if (uploading || recording || urlMode) return;
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of items) {
      if (item.kind === 'file' && item.type.startsWith(`${kind}/`)) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          void handleUploadBlob(file);
          return;
        }
      }
    }
  };

  const handleClear = () => {
    stopPreviewAudio();
    if (value) cleanupSessionUrl(value);
    setError(null);
    onChange('');
  };

  const handleTogglePlay = () => {
    if (!value) return;
    if (playing && audioRef.current) {
      stopPreviewAudio();
      return;
    }
    stopPreviewAudio();
    const audio = new Audio(value);
    audioRef.current = audio;
    audio.onended = () => {
      if (audioRef.current === audio) {
        audioRef.current = null;
        setPlaying(false);
      }
    };
    audio.onerror = () => {
      if (audioRef.current === audio) {
        audioRef.current = null;
        setPlaying(false);
        setError(t('editor.media_err_playback'));
      }
    };
    setPlaying(true);
    void audio.play().catch(() => {
      setPlaying(false);
      setError(t('editor.media_err_playback'));
    });
  };

  const startRecording = async () => {
    if (!canRecord || uploading) return;
    setError(null);
    stopPreviewAudio();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mimeType = pickRecorderMimeType();
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      recorderRef.current = recorder;
      chunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((tr) => tr.stop());
        streamRef.current = null;
        recorderRef.current = null;
        setRecording(false);
        const type = recorder.mimeType || mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type });
        chunksRef.current = [];
        if (blob.size > 0) void handleUploadBlob(blob);
      };

      recorder.start();
      setRecordSec(0);
      setRecording(true);
    } catch {
      setError(t('editor.media_err_mic'));
    }
  };

  const stopRecording = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
  };

  const commitUrl = () => {
    const trimmed = urlDraft.trim();
    if (!trimmed) {
      setUrlMode(false);
      return;
    }
    if (!isValidMediaUrl(trimmed)) {
      setError(t('editor.media_err_url'));
      return;
    }
    if (value && value !== trimmed) cleanupSessionUrl(value);
    setError(null);
    onChange(trimmed);
    setUrlMode(false);
    setUrlDraft('');
  };

  const openPicker = () => {
    if (uploading || recording) return;
    fileInputRef.current?.click();
  };

  return (
    <div
      className="min-w-0 flex flex-col gap-1"
      onDragOver={(e) => {
        e.preventDefault();
        if (!uploading && !recording) setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={handleDrop}
      onPaste={handlePaste}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept={kind === 'image' ? 'image/*' : 'audio/*'}
        onChange={handleFileChange}
        className="hidden"
      />

      {uploading ? (
        <div className="h-10 px-2.5 rounded-md border border-border bg-muted/40 flex items-center gap-2 text-xs text-muted-foreground min-w-0">
          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0 text-primary" />
          <span className="truncate">
            {progress > 0 ? t('editor.media_uploading_pct', { pct: progress }) : t('editor.media_uploading')}
          </span>
        </div>
      ) : recording ? (
        <div className="h-10 px-2 rounded-md border border-red-500/50 bg-red-500/10 flex items-center justify-between gap-2 text-xs min-w-0">
          <span className="flex items-center gap-1.5 text-red-600 dark:text-red-400 font-medium tabular-nums truncate">
            <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse shrink-0" />
            {formatSeconds(recordSec)}
          </span>
          <button
            type="button"
            onClick={stopRecording}
            aria-label={t('editor.media_stop_recording')}
            title={t('editor.media_stop_recording')}
            className="h-7 px-2 rounded bg-red-600 text-white hover:bg-red-700 flex items-center gap-1 text-xs font-medium cursor-pointer shrink-0"
          >
            <Square className="w-3 h-3 fill-current" />
            <span>{t('editor.media_stop')}</span>
          </button>
        </div>
      ) : urlMode ? (
        <div className="h-10 px-1.5 rounded-md border border-foreground/30 bg-muted/40 flex items-center gap-1 min-w-0">
          <input
            type="url"
            value={urlDraft}
            onChange={(e) => setUrlDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commitUrl();
              } else if (e.key === 'Escape') {
                setUrlMode(false);
                setUrlDraft('');
              }
            }}
            placeholder={t('editor.media_url_placeholder')}
            autoFocus
            className="flex-1 min-w-0 bg-transparent outline-none text-xs px-1"
          />
          <button
            type="button"
            onClick={commitUrl}
            aria-label={t('editor.confirm')}
            className="h-6 w-6 rounded flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted cursor-pointer shrink-0"
          >
            <Check className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setUrlMode(false);
              setUrlDraft('');
            }}
            aria-label={t('editor.cancel')}
            className="h-6 w-6 rounded flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ) : value ? (
        kind === 'image' ? (
          <div
            className={`h-10 px-1.5 rounded-md border flex items-center justify-between gap-1.5 min-w-0 transition-colors ${
              dragOver ? 'border-primary bg-primary/10' : 'border-border bg-muted/20'
            }`}
          >
            <button
              type="button"
              onClick={openPicker}
              title={t('editor.media_replace')}
              className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer group"
            >
              {imgBroken ? (
                <span className="h-7 w-10 rounded bg-muted flex items-center justify-center text-[10px] text-muted-foreground shrink-0">
                  ?
                </span>
              ) : (
                <img
                  src={value}
                  alt=""
                  onError={() => setBrokenUrl(value)}
                  className="h-7 w-10 rounded object-cover border border-border/60 shrink-0"
                />
              )}
              <span className="text-xs text-muted-foreground group-hover:text-foreground truncate">
                {t('editor.media_replace')}
              </span>
            </button>
            <button
              type="button"
              onClick={handleClear}
              aria-label={t('editor.media_remove')}
              title={t('editor.media_remove')}
              className="h-6 w-6 rounded flex items-center justify-center text-muted-foreground hover:text-red-500 hover:bg-muted cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          <div
            className={`h-10 px-1.5 rounded-md border flex items-center justify-between gap-1 min-w-0 transition-colors ${
              dragOver ? 'border-primary bg-primary/10' : 'border-border bg-muted/20'
            }`}
          >
            <button
              type="button"
              onClick={handleTogglePlay}
              aria-label={playing ? t('editor.media_pause') : t('editor.media_play')}
              className="h-7 px-2 rounded bg-primary/10 text-primary hover:bg-primary/20 flex items-center gap-1.5 text-xs font-medium cursor-pointer min-w-0 truncate"
            >
              {playing ? (
                <Pause className="w-3.5 h-3.5 fill-current shrink-0" />
              ) : (
                <Play className="w-3.5 h-3.5 fill-current shrink-0" />
              )}
              <span className="truncate">{playing ? t('editor.media_playing') : t('editor.media_play')}</span>
            </button>
            <div className="flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                onClick={openPicker}
                aria-label={t('editor.media_replace')}
                title={t('editor.media_replace')}
                className="h-6 w-6 rounded flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleClear}
                aria-label={t('editor.media_remove')}
                title={t('editor.media_remove')}
                className="h-6 w-6 rounded flex items-center justify-center text-muted-foreground hover:text-red-500 hover:bg-muted cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )
      ) : (
        <div
          tabIndex={0}
          className={`h-10 px-1.5 rounded-md border border-dashed flex items-center justify-between gap-1 min-w-0 transition-colors outline-none focus:border-foreground/40 ${
            dragOver
              ? 'border-primary bg-primary/10'
              : 'border-border/80 hover:border-foreground/30 hover:bg-muted/30'
          }`}
        >
          <button
            type="button"
            onClick={openPicker}
            className="flex-1 min-w-0 h-full px-1 flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground cursor-pointer truncate"
          >
            {kind === 'image' ? (
              <ImagePlus className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <Upload className="w-3.5 h-3.5 shrink-0" />
            )}
            <span className="truncate">
              {kind === 'image' ? t('editor.media_add_image') : t('editor.media_add_audio')}
            </span>
          </button>
          <div className="flex items-center gap-0.5 shrink-0">
            {canRecord && (
              <button
                type="button"
                onClick={() => void startRecording()}
                aria-label={t('editor.media_record')}
                title={t('editor.media_record')}
                className="h-7 w-7 rounded flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted cursor-pointer"
              >
                <Mic className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setError(null);
                setUrlDraft(value);
                setUrlMode(true);
              }}
              aria-label={t('editor.media_paste_url')}
              title={t('editor.media_paste_url')}
              className="h-7 w-7 rounded flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted cursor-pointer"
            >
              <Link2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {error && (
        <p className="text-[11px] leading-tight text-red-600 dark:text-red-400 px-0.5">{error}</p>
      )}
    </div>
  );
}
