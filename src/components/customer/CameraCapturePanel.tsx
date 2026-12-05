import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Mic,
  RefreshCw,
  RotateCcw,
  Square,
  Upload,
  Video,
  X,
} from 'lucide-react';

type CaptureMode = 'photo' | 'video' | 'audio';

interface CameraCapturePanelProps {
  onUploadFile: (file: File) => void | Promise<void>;
  uploading?: boolean;
  uploadButtonLabel?: string;
}

function formatTimer(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function pickSupportedMime(candidates: string[]): string {
  if (typeof MediaRecorder === 'undefined') return '';
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return '';
}

export function CameraCapturePanel({
  onUploadFile,
  uploading = false,
  uploadButtonLabel = 'Upload',
}: CameraCapturePanelProps) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<CaptureMode>('photo');
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState('');

  const [isRecording, setIsRecording] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);

  const [capturedFile, setCapturedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);

  const stopTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const stopStream = useCallback(() => {
    stopTimer();
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try {
        recorderRef.current.stop();
      } catch {
        // ignore stop errors on teardown
      }
    }
    recorderRef.current = null;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setIsRecording(false);
    setCameraReady(false);
  }, [stopTimer]);

  const clearPreview = useCallback(() => {
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
    }
    setPreviewUrl(null);
    setCapturedFile(null);
    setElapsedSec(0);
  }, [previewUrl]);

  const startDeviceStream = useCallback(
    async (targetMode: CaptureMode, facing: 'environment' | 'user') => {
      stopStream();
      setCameraError('');
      setCameraReady(false);

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraError('Live browser camera is unavailable here. Use the device capture buttons below.');
        return;
      }

      try {
        let stream: MediaStream;
        if (targetMode === 'audio') {
          stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        } else if (targetMode === 'video') {
          try {
            stream = await navigator.mediaDevices.getUserMedia({
              video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 } },
              audio: true,
            });
          } catch {
            // Fallback to video-only if microphone permission is denied
            stream = await navigator.mediaDevices.getUserMedia({
              video: { facingMode: { ideal: facing } },
            });
          }
        } else {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: facing }, width: { ideal: 1600 }, height: { ideal: 1200 } },
          });
        }

        streamRef.current = stream;
        if (targetMode !== 'audio' && videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        setCameraReady(true);
      } catch (err) {
        const msg =
          err instanceof Error && err.name === 'NotAllowedError'
            ? 'Camera or microphone permission was denied. Allow access in your browser or use the quick capture buttons below.'
            : 'Could not open live camera/microphone on this device. Use the quick capture buttons below.';
        setCameraError(msg);
      }
    },
    [stopStream]
  );

  useEffect(() => {
    if (open && !capturedFile) {
      void startDeviceStream(mode, facingMode);
    }
    return () => {
      stopStream();
    };
  }, [open, mode, facingMode, capturedFile, startDeviceStream, stopStream]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const openPanel = (initialMode: CaptureMode) => {
    clearPreview();
    setMode(initialMode);
    setOpen(true);
  };

  const closePanel = () => {
    stopStream();
    clearPreview();
    setOpen(false);
  };

  const handleCapturePhoto = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
        const file = new File([blob], `camera-photo-${stamp}.jpg`, { type: 'image/jpeg' });
        stopStream();
        setCapturedFile(file);
        setPreviewUrl(URL.createObjectURL(blob));
      },
      'image/jpeg',
      0.88
    );
  };

  const handleStartRecording = () => {
    const stream = streamRef.current;
    if (!stream || typeof MediaRecorder === 'undefined') {
      setCameraError('Recording is not supported in this browser. Use the quick device capture button below.');
      return;
    }

    const isAudioOnly = mode === 'audio';
    const mimeType = isAudioOnly
      ? pickSupportedMime(['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'])
      : pickSupportedMime(['video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4']);

    try {
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType, videoBitsPerSecond: isAudioOnly ? undefined : 1_200_000 })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        stopTimer();
        const finalType =
          recorder.mimeType || (isAudioOnly ? 'audio/webm' : 'video/webm');
        const ext = finalType.includes('mp4')
          ? isAudioOnly
            ? 'm4a'
            : 'mp4'
          : finalType.includes('ogg')
            ? 'ogg'
            : 'webm';
        const blob = new Blob(chunksRef.current, { type: finalType });
        if (blob.size === 0) return;

        const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
        const prefix = isAudioOnly ? 'voice-note' : 'camera-video';
        const file = new File([blob], `${prefix}-${stamp}.${ext}`, { type: finalType });

        if (streamRef.current) {
          streamRef.current.getTracks().forEach((t) => t.stop());
          streamRef.current = null;
        }
        if (videoRef.current) {
          videoRef.current.srcObject = null;
        }
        setCameraReady(false);
        setIsRecording(false);
        setCapturedFile(file);
        setPreviewUrl(URL.createObjectURL(blob));
      };

      recorderRef.current = recorder;
      recorder.start(250);
      setElapsedSec(0);
      setIsRecording(true);
      timerRef.current = window.setInterval(() => {
        setElapsedSec((prev) => {
          const next = prev + 1;
          // Auto-stop video at 60s / audio at 120s so files stay crisp and upload quickly
          if ((!isAudioOnly && next >= 60) || (isAudioOnly && next >= 120)) {
            if (recorderRef.current && recorderRef.current.state === 'recording') {
              recorderRef.current.stop();
            }
          }
          return next;
        });
      }, 1000);
    } catch {
      setCameraError('Could not start recording. Use the device capture button below.');
    }
  };

  const handleStopRecording = () => {
    if (recorderRef.current && recorderRef.current.state === 'recording') {
      recorderRef.current.stop();
    }
  };

  const handleNativeFallbackPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    stopStream();
    clearPreview();
    setCapturedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
    e.target.value = '';
  };

  const handleConfirmUpload = async () => {
    if (!capturedFile) return;
    await onUploadFile(capturedFile);
    clearPreview();
    setOpen(false);
  };

  const handleRetake = () => {
    clearPreview();
  };

  if (!open) {
    return (
      <div className="milk-card-blue rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-xs font-bold text-blue-900 dark:text-blue-200">
              Live Web Camera & Voice Recorder
            </p>
            <p className="text-[11px] text-slate-600 dark:text-slate-400">
              Click a photo, record a video, or record a voice note right here and upload directly.
            </p>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <button
            type="button"
            onClick={() => openPanel('photo')}
            className="btn-3d-primary rounded-xl px-3.5 py-2.5 text-xs font-semibold min-h-[44px] flex items-center justify-center gap-2"
          >
            <Camera className="h-4 w-4 shrink-0" />
            Open Camera (Photo)
          </button>
          <button
            type="button"
            onClick={() => openPanel('video')}
            className="btn-3d-amber rounded-xl px-3.5 py-2.5 text-xs font-semibold min-h-[44px] flex items-center justify-center gap-2"
          >
            <Video className="h-4 w-4 shrink-0" />
            Record Video
          </button>
          <button
            type="button"
            onClick={() => openPanel('audio')}
            className="btn-3d-secondary rounded-xl px-3.5 py-2.5 text-xs font-semibold min-h-[44px] flex items-center justify-center gap-2"
          >
            <Mic className="h-4 w-4 shrink-0" />
            Record Voice Note
          </button>
        </div>
      </div>
    );
  }

  const modeTitle =
    mode === 'photo' ? 'Click Photo' : mode === 'video' ? 'Record Video' : 'Record Voice Note';

  return (
    <div className="milk-card rounded-2xl p-4 sm:p-5 space-y-4 border-2 border-blue-200/80 dark:border-blue-900/60">
      {/* Header & Mode Switcher */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-200/80 dark:border-slate-800 pb-3">
        <div className="flex items-center gap-1.5 min-w-0">
          {(['photo', 'video', 'audio'] as const).map((m) => (
            <button
              key={m}
              type="button"
              disabled={isRecording || uploading}
              onClick={() => {
                clearPreview();
                setMode(m);
              }}
              className={`rounded-xl px-2.5 sm:px-3 py-1.5 text-xs font-semibold min-h-[36px] flex items-center gap-1 whitespace-nowrap ${
                mode === m ? 'btn-3d-primary' : 'btn-3d-secondary'
              }`}
            >
              {m === 'photo' && <Camera className="h-3.5 w-3.5 shrink-0" />}
              {m === 'video' && <Video className="h-3.5 w-3.5 shrink-0" />}
              {m === 'audio' && <Mic className="h-3.5 w-3.5 shrink-0" />}
              {m === 'photo' ? 'Photo' : m === 'video' ? 'Video' : 'Voice'}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={closePanel}
          disabled={uploading}
          aria-label="Close camera recorder"
          className="btn-3d-secondary rounded-xl p-2 min-h-[36px] min-w-[36px] flex items-center justify-center shrink-0"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Preview Stage (after capture) OR Live Viewfinder */}
      {capturedFile && previewUrl ? (
        <div className="space-y-3">
          <div className="rounded-xl overflow-hidden bg-slate-950 border border-slate-200 dark:border-slate-800">
            {capturedFile.type.startsWith('image/') ? (
              <img
                src={previewUrl}
                alt="Captured complaint photo preview"
                className="w-full max-h-80 object-contain mx-auto"
              />
            ) : capturedFile.type.startsWith('video/') ? (
              <video
                src={previewUrl}
                controls
                playsInline
                className="w-full max-h-80 bg-black"
              />
            ) : (
              <div className="p-6 bg-slate-50 dark:bg-slate-900 flex flex-col items-center gap-3">
                <Mic className="h-8 w-8 text-blue-600 dark:text-blue-400" />
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  {capturedFile.name} ({(capturedFile.size / (1024 * 1024)).toFixed(2)} MB)
                </p>
                <audio src={previewUrl} controls className="w-full max-w-md" />
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <p className="text-xs text-slate-600 dark:text-slate-400 font-mono truncate">
              {capturedFile.name} · {(capturedFile.size / (1024 * 1024)).toFixed(2)} MB
            </p>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                disabled={uploading}
                onClick={handleRetake}
                className="btn-3d-secondary rounded-xl px-3.5 py-2.5 text-xs font-semibold min-h-[42px] inline-flex items-center gap-1.5"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Retake
              </button>
              <button
                type="button"
                disabled={uploading}
                onClick={() => void handleConfirmUpload()}
                className="btn-3d-success rounded-xl px-4 py-2.5 text-xs font-semibold min-h-[42px] inline-flex items-center gap-1.5"
              >
                <Upload className="h-4 w-4" />
                {uploading ? 'Uploading...' : `${uploadButtonLabel} ${mode === 'photo' ? 'Photo' : mode === 'video' ? 'Video' : 'Voice'}`}
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {cameraError ? (
            <div className="milk-card-amber rounded-xl p-4 space-y-3 text-xs">
              <p className="font-semibold text-amber-900 dark:text-amber-200">{cameraError}</p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void startDeviceStream(mode, facingMode)}
                  className="btn-3d-secondary rounded-xl px-3 py-2 text-xs font-semibold min-h-[38px]"
                >
                  Retry Camera Access
                </button>
                <label className="btn-3d-primary rounded-xl px-3.5 py-2 text-xs font-semibold min-h-[38px] inline-flex items-center gap-1.5 cursor-pointer">
                  {mode === 'photo' ? (
                    <>
                      <Camera className="h-3.5 w-3.5" />
                      Capture Photo via Device
                      <input
                        type="file"
                        accept="image/*"
                        capture="environment"
                        onChange={handleNativeFallbackPick}
                        className="sr-only"
                      />
                    </>
                  ) : mode === 'video' ? (
                    <>
                      <Video className="h-3.5 w-3.5" />
                      Record Video via Device
                      <input
                        type="file"
                        accept="video/*"
                        capture="environment"
                        onChange={handleNativeFallbackPick}
                        className="sr-only"
                      />
                    </>
                  ) : (
                    <>
                      <Mic className="h-3.5 w-3.5" />
                      Pick Audio File
                      <input
                        type="file"
                        accept="audio/*"
                        onChange={handleNativeFallbackPick}
                        className="sr-only"
                      />
                    </>
                  )}
                </label>
              </div>
            </div>
          ) : mode === 'audio' ? (
            <div className="rounded-xl bg-slate-900/95 text-white p-6 flex flex-col items-center justify-center gap-3">
              <div
                className={`h-14 w-14 rounded-full flex items-center justify-center ${
                  isRecording ? 'bg-rose-600 animate-pulse' : 'bg-blue-600'
                }`}
              >
                <Mic className="h-7 w-7 text-white" />
              </div>
              <p className="text-sm font-semibold">
                {isRecording ? 'Recording Voice Note...' : cameraReady ? 'Microphone Ready' : 'Requesting Microphone...'}
              </p>
              <p className="font-mono text-xl font-bold tabular-nums text-sky-300">
                {formatTimer(elapsedSec)}
              </p>
            </div>
          ) : (
            <div className="relative rounded-xl overflow-hidden bg-slate-950 aspect-video max-h-80 flex items-center justify-center">
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="w-full h-full object-cover"
              />
              {!cameraReady && (
                <div className="absolute inset-0 flex items-center justify-center bg-slate-950/75 text-xs font-semibold text-white">
                  Starting camera...
                </div>
              )}
              {isRecording && (
                <div className="absolute top-3 left-3 flex items-center gap-2 rounded-lg bg-rose-600/95 px-2.5 py-1 text-xs font-mono font-bold text-white shadow">
                  <span className="h-2 w-2 rounded-full bg-white animate-pulse" />
                  REC {formatTimer(elapsedSec)}
                </div>
              )}
              {cameraReady && !isRecording && (
                <button
                  type="button"
                  onClick={() => setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'))}
                  aria-label="Switch front or back camera"
                  className="absolute top-3 right-3 rounded-xl bg-slate-900/80 hover:bg-slate-900 text-white px-2.5 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5 backdrop-blur-sm"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Flip Camera
                </button>
              )}
            </div>
          )}

          {/* Action Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              {modeTitle}
              {mode === 'video' ? ' (up to 60 sec)' : mode === 'audio' ? ' (up to 2 min)' : ''}
            </span>

            <div className="flex items-center gap-2.5">
              {mode === 'photo' && (
                <button
                  type="button"
                  disabled={!cameraReady}
                  onClick={handleCapturePhoto}
                  className="btn-3d-primary rounded-xl px-5 py-2.5 text-xs font-semibold min-h-[42px] inline-flex items-center gap-2"
                >
                  <Camera className="h-4 w-4" />
                  Click Photo
                </button>
              )}

              {(mode === 'video' || mode === 'audio') && !isRecording && (
                <button
                  type="button"
                  disabled={!cameraReady}
                  onClick={handleStartRecording}
                  className="btn-3d-danger rounded-xl px-5 py-2.5 text-xs font-semibold min-h-[42px] inline-flex items-center gap-2"
                >
                  {mode === 'video' ? <Video className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                  Start Recording
                </button>
              )}

              {(mode === 'video' || mode === 'audio') && isRecording && (
                <button
                  type="button"
                  onClick={handleStopRecording}
                  className="btn-3d-danger rounded-xl px-5 py-2.5 text-xs font-semibold min-h-[42px] inline-flex items-center gap-2"
                >
                  <Square className="h-3.5 w-3.5 fill-current" />
                  Stop ({formatTimer(elapsedSec)})
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
