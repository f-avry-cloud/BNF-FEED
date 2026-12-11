"use client";

import { CircleCheck, Info } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

export type ToastTone = "success" | "info";

export interface ToastMessage {
  id: number;
  message: string;
  tone: ToastTone;
}

export const TOAST_DURATION_MS = 4000;

/** Gestion d'un toast unique, masqué automatiquement après `duration` ms. */
export function useToast() {
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const counter = useRef(0);

  useEffect(() => () => clearTimeout(timer.current), []);

  const showToast = useCallback(
    (message: string, options: { tone?: ToastTone; duration?: number } = {}) => {
      clearTimeout(timer.current);
      counter.current += 1;
      setToast({ id: counter.current, message, tone: options.tone ?? "success" });
      timer.current = setTimeout(() => setToast(null), options.duration ?? TOAST_DURATION_MS);
    },
    [],
  );

  const dismissToast = useCallback(() => {
    clearTimeout(timer.current);
    setToast(null);
  }, []);

  return { toast, showToast, dismissToast };
}

export function Toast({ toast, onDismiss }: { toast: ToastMessage | null; onDismiss: () => void }) {
  return (
    <div
      aria-live="polite"
      role="status"
      className="pointer-events-none fixed inset-x-0 bottom-0 z-50 flex justify-center px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]"
    >
      {toast && (
        <button
          key={toast.id}
          type="button"
          onClick={onDismiss}
          className="animate-toast-in pointer-events-auto flex max-w-md items-start gap-2.5 rounded-lg bg-ink px-4 py-3 text-left text-sm leading-snug text-paper shadow-lg shadow-black/20"
        >
          {toast.tone === "success" ? (
            <CircleCheck className="mt-px size-4 shrink-0" aria-hidden="true" />
          ) : (
            <Info className="mt-px size-4 shrink-0" aria-hidden="true" />
          )}
          <span>{toast.message}</span>
        </button>
      )}
    </div>
  );
}
