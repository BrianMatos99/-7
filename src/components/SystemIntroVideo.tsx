import React, { useCallback, useEffect, useRef, useState } from 'react';

export const SYSTEM_INTRO_VIDEO_SRC =
  '/assets/aistudio/ideal-otica-abertura-sistema__1__add74c25.webm';

const TRANSITION_DURATION_MS = 800;

interface Props {
  onFinish: () => void;
  onTransitionStart?: () => void;
  manualReplay?: boolean;
}

export const SystemIntroVideo: React.FC<Props> = ({
  onFinish,
  onTransitionStart,
  manualReplay = false,
}) => {
  const [exiting, setExiting] = useState(false);
  const [videoError, setVideoError] = useState(false);
  const startedExitRef = useRef(false);
  const finishTimerRef = useRef<number | null>(null);

  const onFinishRef = useRef(onFinish);
  const onTransitionStartRef = useRef(onTransitionStart);
  onFinishRef.current = onFinish;
  onTransitionStartRef.current = onTransitionStart;

  const startTransition = useCallback(() => {
    if (startedExitRef.current) return;
    startedExitRef.current = true;
    setExiting(true);
    onTransitionStartRef.current?.();
    finishTimerRef.current = window.setTimeout(() => {
      onFinishRef.current();
    }, TRANSITION_DURATION_MS);
  }, []);

  useEffect(() => {
    if (
      !manualReplay &&
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      onTransitionStartRef.current?.();
      onFinishRef.current();
      return;
    }

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        startTransition();
      }
    };
    window.addEventListener('keydown', onKey);

    const safetyTimeout = window.setTimeout(() => {
      startTransition();
    }, 9500);

    return () => {
      window.removeEventListener('keydown', onKey);
      window.clearTimeout(safetyTimeout);
      if (finishTimerRef.current !== null) {
        window.clearTimeout(finishTimerRef.current);
      }
    };
  }, [manualReplay, startTransition]);

  useEffect(() => {
    if (!videoError) return;
    const fallbackTimer = window.setTimeout(() => {
      startTransition();
    }, 650);
    return () => window.clearTimeout(fallbackTimer);
  }, [videoError, startTransition]);

  return (
    <div
      role="presentation"
      aria-hidden={exiting}
      className={`fixed inset-0 z-[100] w-screen h-[100dvh] overflow-hidden bg-[#030304] select-none transition-opacity duration-[800ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
        exiting ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      {!videoError ? (
        <video
          src={SYSTEM_INTRO_VIDEO_SRC}
          autoPlay
          muted
          playsInline
          preload="auto"
          onEnded={startTransition}
          onError={() => setVideoError(true)}
          className={`w-full h-full portrait:object-contain landscape:object-cover bg-[#030304] transition-all duration-[800ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
            exiting ? 'scale-[1.06] blur-[5px] opacity-0' : 'scale-100 blur-0 opacity-100'
          }`}
        />
      ) : (
        <div
          className={`w-full h-full flex flex-col items-center justify-center text-center p-8 space-y-4 transition-all duration-[800ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
            exiting ? 'scale-[1.06] opacity-0' : 'scale-100 opacity-100'
          }`}
        >
          <img
            src="/assets/aistudio/Gemini_Generated_Image_8fcb827af480ce7d_e362f12e.jpeg"
            alt="Ideal Ótica"
            className="w-28 h-28 rounded-2xl object-cover shadow-[0_0_30px_-6px_rgba(245,196,81,0.5)] border border-[#D4AF37]/60"
          />
          <div>
            <p className="font-display text-2xl font-bold text-white">
              Sistema Ideal Vision
            </p>
            <p className="text-sm text-[#F5C451] mt-1">O ideal para sua visão.</p>
          </div>
        </div>
      )}

      {/* Véu luminoso Dourado Reluzente na transição de entrada para o sistema */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_48%,rgba(245,196,81,0.26)_0%,rgba(212,175,55,0.06)_42%,transparent_72%)] transition-all duration-[800ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
          exiting ? 'opacity-100 scale-125' : 'opacity-0 scale-95'
        }`}
      />
    </div>
  );
};
