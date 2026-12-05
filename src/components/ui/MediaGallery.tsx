import React, { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FileText,
  Film,
  Image as ImageIcon,
  Maximize2,
  Mic,
  X,
} from 'lucide-react';
import { resolveAttachmentMediaUrl } from '../../lib/firestoreStore';
import type { Attachment } from '../../types/cms';

function isImageAttachment(att: Attachment): boolean {
  if (att.fileType === 'photo') return true;
  if (att.mimeType?.startsWith('image/')) return true;
  return /\.(jpe?g|png|webp|gif)$/i.test(att.fileName || att.fileUrl);
}

function isVideoAttachment(att: Attachment): boolean {
  if (att.fileType === 'video') return true;
  if (att.mimeType?.startsWith('video/')) return true;
  return /\.(mp4|webm|mov|m4v|ogg)$/i.test(att.fileName || att.fileUrl);
}

function isAudioAttachment(att: Attachment): boolean {
  if (att.fileType === 'audio') return true;
  if (att.mimeType?.startsWith('audio/')) return true;
  return /\.(mp3|wav|m4a|ogg|webm|aac)$/i.test(att.fileName) && att.fileType !== 'video';
}

function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

interface MediaGalleryProps {
  attachments: Attachment[];
  title?: string;
  emptyText?: string;
}

export function MediaGallery({
  attachments,
  title = 'Attached Photos, Videos & Voice Notes',
  emptyText = 'No photos, videos, or voice notes attached yet.',
}: MediaGalleryProps) {
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});
  const [resolvedUrls, setResolvedUrls] = useState<Record<string, string>>({});

  useEffect(() => {
    let active = true;
    const toResolve = attachments.filter(
      (a) => a.fileUrl.startsWith('firestore://chunked/') && !resolvedUrls[a.id]
    );
    if (toResolve.length === 0) return;

    for (const att of toResolve) {
      void resolveAttachmentMediaUrl(att)
        .then((url) => {
          if (active) {
            setResolvedUrls((prev) => ({ ...prev, [att.id]: url }));
          }
        })
        .catch(() => {
          if (active) {
            setBrokenImages((prev) => ({ ...prev, [att.id]: true }));
          }
        });
    }

    return () => {
      active = false;
    };
  }, [attachments, resolvedUrls]);

  const getUrl = (att: Attachment): string => {
    if (att.fileUrl.startsWith('firestore://chunked/')) {
      return resolvedUrls[att.id] || '';
    }
    return att.fileUrl;
  };

  const mediaItems = attachments.filter((a) => isImageAttachment(a) || isVideoAttachment(a));
  const audioItems = attachments.filter((a) => !isImageAttachment(a) && !isVideoAttachment(a) && isAudioAttachment(a));
  const docItems = attachments.filter((a) => !isImageAttachment(a) && !isVideoAttachment(a) && !isAudioAttachment(a));

  const photos = mediaItems.filter(isImageAttachment);
  const videos = mediaItems.filter(isVideoAttachment);

  const activeLightboxItem =
    lightboxIndex !== null && mediaItems[lightboxIndex] ? mediaItems[lightboxIndex] : null;

  const openLightboxFor = (att: Attachment) => {
    const idx = mediaItems.findIndex((m) => m.id === att.id);
    if (idx >= 0) setLightboxIndex(idx);
  };

  if (attachments.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white/60 dark:bg-slate-900/40 px-4 py-5 text-xs text-slate-500 dark:text-slate-400">
        {emptyText}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
          {title}
        </h3>
        <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
          {photos.length} Photo{photos.length === 1 ? '' : 's'} · {videos.length} Video
          {videos.length === 1 ? '' : 's'}
          {audioItems.length > 0 ? ` · ${audioItems.length} Voice` : ''}
          {docItems.length > 0 ? ` · ${docItems.length} Doc${docItems.length === 1 ? '' : 's'}` : ''}
        </span>
      </div>

      {/* Inline Photos & Playable Videos Grid */}
      {mediaItems.length > 0 && (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {mediaItems.map((att) => {
            const isVid = isVideoAttachment(att);
            const isBroken = brokenImages[att.id];
            const src = getUrl(att);

            if (isVid) {
              return (
                <div key={att.id} className="milk-card rounded-2xl overflow-hidden flex flex-col">
                  <div className="relative bg-slate-950 aspect-video w-full overflow-hidden flex items-center justify-center">
                    {src ? (
                      <video
                        src={src}
                        controls
                        playsInline
                        preload="metadata"
                        className="w-full h-full object-contain bg-black"
                        aria-label={`Video: ${att.fileName}`}
                      >
                        Your browser does not support inline video playback.
                      </video>
                    ) : (
                      <span className="text-xs text-slate-400">Loading video from cloud...</span>
                    )}
                  </div>
                  <div className="p-3 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 dark:text-white truncate flex items-center gap-1.5">
                        <Film className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                        <span className="truncate">{att.fileName}</span>
                      </div>
                      <div className="text-[11px] font-mono text-slate-500 tabular-nums mt-0.5">
                        Video {att.sizeBytes ? `· ${formatFileSize(att.sizeBytes)}` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => openLightboxFor(att)}
                        aria-label={`Expand video ${att.fileName}`}
                        className="btn-3d-secondary rounded-lg p-1.5 min-h-[32px] min-w-[32px] flex items-center justify-center"
                      >
                        <Maximize2 className="h-3.5 w-3.5" />
                      </button>
                      {src && (
                        <a
                          href={src}
                          download={att.fileName}
                          aria-label={`Download ${att.fileName}`}
                          className="btn-3d-secondary rounded-lg p-1.5 min-h-[32px] min-w-[32px] flex items-center justify-center"
                        >
                          <Download className="h-3.5 w-3.5" />
                        </a>
                      )}
                    </div>
                  </div>
                </div>
              );
            }

            return (
              <div key={att.id} className="milk-card rounded-2xl overflow-hidden flex flex-col group">
                <button
                  type="button"
                  onClick={() => openLightboxFor(att)}
                  className="relative aspect-[4/3] w-full overflow-hidden bg-slate-100 dark:bg-slate-800 text-left focus:outline-none"
                  aria-label={`View photo ${att.fileName}`}
                >
                  {isBroken || !src ? (
                    <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 bg-gradient-to-br from-blue-50 to-slate-100 dark:from-slate-800 dark:to-slate-900 text-slate-500 p-4">
                      <ImageIcon className="h-7 w-7 text-blue-500" />
                      <span className="text-xs font-medium text-center truncate max-w-full">
                        {isBroken ? att.fileName : 'Loading photo...'}
                      </span>
                    </div>
                  ) : (
                    <img
                      src={src}
                      alt={att.fileName}
                      referrerPolicy="no-referrer"
                      onError={() => setBrokenImages((prev) => ({ ...prev, [att.id]: true }))}
                      className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-105"
                    />
                  )}
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/75 via-slate-950/25 to-transparent p-2.5 flex items-end justify-end">
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-white">
                      <Maximize2 className="h-3 w-3" />
                      View Full
                    </span>
                  </div>
                </button>
                <div className="p-3 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 dark:text-white truncate flex items-center gap-1.5">
                      <ImageIcon className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span className="truncate">{att.fileName}</span>
                    </div>
                    <div className="text-[11px] font-mono text-slate-500 tabular-nums mt-0.5">
                      Photo {att.sizeBytes ? `· ${formatFileSize(att.sizeBytes)}` : ''}
                    </div>
                  </div>
                  {src && (
                    <a
                      href={src}
                      download={att.fileName}
                      aria-label={`Download ${att.fileName}`}
                      className="btn-3d-secondary rounded-lg p-1.5 min-h-[32px] min-w-[32px] flex items-center justify-center shrink-0"
                    >
                      <Download className="h-3.5 w-3.5" />
                    </a>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Voice Notes / Audio Recordings */}
      {audioItems.length > 0 && (
        <div className="grid sm:grid-cols-2 gap-3">
          {audioItems.map((att) => {
            const src = getUrl(att);
            return (
              <div key={att.id} className="milk-card-blue rounded-2xl p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="font-semibold text-slate-900 dark:text-white truncate flex items-center gap-1.5">
                    <Mic className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                    <span className="truncate">{att.fileName}</span>
                  </div>
                  {src && (
                    <a
                      href={src}
                      download={att.fileName}
                      aria-label={`Download ${att.fileName}`}
                      className="btn-3d-secondary rounded-lg p-1.5 min-h-[30px] min-w-[30px] flex items-center justify-center shrink-0"
                    >
                      <Download className="h-3.5 w-3.5" />
                    </a>
                  )}
                </div>
                {src ? (
                  <audio src={src} controls className="w-full h-9" />
                ) : (
                  <div className="text-xs text-slate-500">Loading audio...</div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Attached Reports / PDFs */}
      {docItems.length > 0 && (
        <div className="flex flex-wrap gap-2.5">
          {docItems.map((doc) => {
            const src = getUrl(doc);
            return (
              <a
                key={doc.id}
                href={src || '#'}
                target="_blank"
                rel="noreferrer"
                download={doc.fileName}
                className="btn-3d-secondary rounded-xl px-3.5 py-2 text-xs font-semibold inline-flex items-center gap-2 text-blue-700 dark:text-blue-300"
              >
                <FileText className="h-4 w-4 shrink-0" />
                <span className="truncate max-w-[220px]">{doc.fileName}</span>
                <ExternalLink className="h-3.5 w-3.5 shrink-0 opacity-70" />
              </a>
            );
          })}
        </div>
      )}

      {/* Fullscreen Lightbox Modal for Photos & Videos */}
      {activeLightboxItem && lightboxIndex !== null && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Media preview: ${activeLightboxItem.fileName}`}
          onClick={() => setLightboxIndex(null)}
        >
          <div
            className="milk-card rounded-2xl max-w-4xl w-full overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="font-display text-sm font-bold text-slate-900 dark:text-white truncate">
                  {activeLightboxItem.fileName}
                </p>
                <p className="text-[11px] font-mono text-slate-500 tabular-nums">
                  {lightboxIndex + 1} of {mediaItems.length}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {getUrl(activeLightboxItem) && (
                  <a
                    href={getUrl(activeLightboxItem)}
                    download={activeLightboxItem.fileName}
                    className="btn-3d-secondary rounded-xl px-3 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => setLightboxIndex(null)}
                  aria-label="Close media preview"
                  className="btn-3d-secondary rounded-xl p-2 min-h-[36px] min-w-[36px] flex items-center justify-center"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="relative bg-slate-950 flex items-center justify-center max-h-[75vh] min-h-[300px]">
              {isVideoAttachment(activeLightboxItem) ? (
                <video
                  key={activeLightboxItem.id}
                  src={getUrl(activeLightboxItem)}
                  controls
                  autoPlay
                  playsInline
                  className="max-h-[72vh] w-full object-contain"
                />
              ) : (
                <img
                  src={getUrl(activeLightboxItem)}
                  alt={activeLightboxItem.fileName}
                  referrerPolicy="no-referrer"
                  className="max-h-[72vh] w-auto max-w-full object-contain"
                />
              )}

              {mediaItems.length > 1 && (
                <>
                  <button
                    type="button"
                    aria-label="Previous media"
                    onClick={() =>
                      setLightboxIndex((prev) =>
                        prev === null ? 0 : (prev - 1 + mediaItems.length) % mediaItems.length
                      )
                    }
                    className="btn-3d-secondary absolute left-3 top-1/2 -translate-y-1/2 rounded-xl p-2 min-h-[40px] min-w-[40px] flex items-center justify-center"
                  >
                    <ChevronLeft className="h-5 w-5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Next media"
                    onClick={() =>
                      setLightboxIndex((prev) =>
                        prev === null ? 0 : (prev + 1) % mediaItems.length
                      )
                    }
                    className="btn-3d-secondary absolute right-3 top-1/2 -translate-y-1/2 rounded-xl p-2 min-h-[40px] min-w-[40px] flex items-center justify-center"
                  >
                    <ChevronRight className="h-5 w-5" />
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
