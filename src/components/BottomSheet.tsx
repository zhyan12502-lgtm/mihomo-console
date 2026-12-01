import { registerSheet } from '../utils/androidBack';
import { X } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { dampedDistance, shouldCloseSheet } from '../utils/gestures';
export function BottomSheet({
  title,
  onClose,
  children,
  busy = false,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  busy?: boolean;
}) {
  const dialog = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const busyRef = useRef(busy);
  busyRef.current = busy;
  useEffect(
    () => registerSheet({ busy: () => busyRef.current, close: () => closeRef.current() }),
    [],
  );
  const viewport = window.visualViewport;
  const viewportBounds = () => ({
    top: viewport?.offsetTop ?? 0,
    height: viewport?.height ?? window.innerHeight,
  });
  const [bounds, setBounds] = useState(viewportBounds);
  useEffect(() => {
    const sync = () => setBounds(viewportBounds());
    const target = viewport || window;
    sync();
    target.addEventListener('resize', sync);
    viewport?.addEventListener('scroll', sync);
    return () => {
      target.removeEventListener('resize', sync);
      viewport?.removeEventListener('scroll', sync);
    };
  }, [viewport]);
  useEffect(() => {
    if (bounds.height >= 560) return;
    const search = dialog.current?.querySelector<HTMLInputElement>('[data-picker-search]');
    if (search && search === document.activeElement) {
      const scroller = search.closest('.picker-body');
      if (scroller)
        scroller.scrollTop +=
          search.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 6;
    }
  }, [bounds.height]);
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{
    id: number;
    y: number;
    lastY: number;
    lastTime: number;
    velocity: number;
  } | null>(null);
  useEffect(() => {
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previous = document.body.style.overflow;
    const scrollY = window.scrollY;
    const previousPosition = document.body.style.position;
    const previousTop = document.body.style.top;
    const previousWidth = document.body.style.width;
    document.body.style.overflow = 'hidden';
    document.body.style.position = 'fixed';
    document.body.style.top = `-${scrollY}px`;
    document.body.style.width = '100%';
    dialog.current?.focus({ preventScroll: true });
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busyRef.current) {
        event.preventDefault();
        closeRef.current();
      }
      if (event.key !== 'Tab') return;
      const targets = dialog.current?.querySelectorAll<HTMLElement>(
        'button:not(:disabled), input:not(:disabled), select:not(:disabled), a[href], [tabindex="0"]',
      );
      if (!targets?.length) {
        event.preventDefault();
        dialog.current?.focus();
        return;
      }
      const first = targets[0];
      const last = targets[targets.length - 1];
      if (
        event.shiftKey &&
        (document.activeElement === first || document.activeElement === dialog.current)
      ) {
        event.preventDefault();
        last.focus();
      }
      if (
        !event.shiftKey &&
        (document.activeElement === last || document.activeElement === dialog.current)
      ) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', keydown);
    return () => {
      document.body.style.overflow = previous;
      document.body.style.position = previousPosition;
      document.body.style.top = previousTop;
      document.body.style.width = previousWidth;
      if (scrollY !== window.scrollY) window.scrollTo({ top: scrollY, behavior: 'instant' });
      document.removeEventListener('keydown', keydown);
      trigger?.focus({ preventScroll: true });
    };
  }, []);
  return createPortal(
    <div
      className="fixed inset-0 z-40 flex items-end justify-center"
      style={viewport ? { top: bounds.top, bottom: 'auto', height: bounds.height } : undefined}
    >
      <button
        aria-label="关闭底部抽屉"
        disabled={busy}
        onClick={onClose}
        className="absolute inset-0 bg-black/65 backdrop-blur-sm"
      />
      <div
        ref={dialog}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-busy={busy}
        data-compact={bounds.height < 560 || undefined}
        style={{
          maxHeight: viewport ? '85%' : undefined,
          transform: `translateY(${offset}px)`,
          transition: dragging ? 'none' : 'transform 220ms cubic-bezier(.2,.8,.2,1)',
        }}
        className="sheet relative flex w-full max-w-[480px] flex-col rounded-t-[30px] border border-line bg-card shadow-sheet"
      >
        <div
          aria-label="下拉关闭抽屉"
          className="flex h-11 shrink-0 touch-none items-center justify-center rounded-t-[30px]"
          onPointerDown={(event) => {
            if (busy || !event.isPrimary || event.button !== 0) return;
            drag.current = {
              id: event.pointerId,
              y: event.clientY,
              lastY: event.clientY,
              lastTime: event.timeStamp,
              velocity: 0,
            };
            event.currentTarget.setPointerCapture?.(event.pointerId);
            setDragging(true);
          }}
          onPointerMove={(event) => {
            const current = drag.current;
            if (!current || current.id !== event.pointerId) return;
            const elapsed = event.timeStamp - current.lastTime;
            if (elapsed > 0) current.velocity = (event.clientY - current.lastY) / elapsed;
            current.lastY = event.clientY;
            current.lastTime = event.timeStamp;
            setOffset(dampedDistance(event.clientY - current.y));
          }}
          onPointerUp={(event) => {
            const current = drag.current;
            drag.current = null;
            setDragging(false);
            setOffset(0);
            if (!current || current.id !== event.pointerId) return;
            const recent = event.timeStamp - current.lastTime < 100 ? current.velocity : 0;
            if (!busyRef.current && shouldCloseSheet(event.clientY - current.y, recent))
              closeRef.current();
          }}
          onPointerCancel={() => {
            drag.current = null;
            setDragging(false);
            setOffset(0);
          }}
        >
          <span className="h-1 w-12 rounded-full bg-muted/40" />
        </div>
        <div className="flex shrink-0 items-center justify-between gap-2 px-5 py-2">
          <h2 id={titleId} className="min-w-0 break-words text-lg font-semibold">
            {title}
          </h2>
          <button
            aria-label="关闭抽屉"
            disabled={busy}
            onClick={onClose}
            className="icon-button shrink-0 text-muted"
          >
            <X size={20} />
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}
