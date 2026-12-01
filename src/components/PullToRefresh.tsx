import { ArrowDown, LoaderCircle } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { dampedDistance, shouldRefresh } from '../utils/gestures';
export function PullToRefresh({
  children,
  onRefresh,
  disabled,
  refreshing,
}: {
  children: ReactNode;
  onRefresh: () => Promise<void>;
  disabled: boolean;
  refreshing: boolean;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [pull, setPull] = useState(0);
  const [dragging, setDragging] = useState(false);
  const latest = useRef({ onRefresh, disabled, refreshing });
  latest.current = { onRefresh, disabled, refreshing };
  useEffect(() => {
    const element = root.current;
    if (!element) return;
    let startY: number | null = null;
    let startX = 0;
    let distance = 0;
    let card: Element | null = null;
    let suppressedCard: Element | null = null;
    let suppressUntil = 0;
    const eligible = () =>
      window.scrollY <= 0 &&
      !latest.current.disabled &&
      !latest.current.refreshing &&
      !document.querySelector('[role="dialog"]');
    const start = (event: TouchEvent) => {
      startY = null;
      suppressedCard = null;
      if (!eligible() || event.touches.length !== 1 || !(event.target instanceof Element)) return;
      const target = event.target;
      card = target.closest('[data-pull-card]');
      if (
        target.closest('input,select,textarea,a,summary,.scene-bar') ||
        (target.closest('button') && !card)
      )
        return;
      startY = event.touches[0].clientY;
      startX = event.touches[0].clientX;
      distance = 0;
    };
    const move = (event: TouchEvent) => {
      if (startY === null) return;
      if (event.touches.length !== 1 || !eligible()) {
        startY = null;
        setPull(0);
        setDragging(false);
        return;
      }
      const y = event.touches[0].clientY - startY;
      if (!distance && Math.max(Math.abs(y), Math.abs(event.touches[0].clientX - startX)) < 8)
        return;
      if (y <= 0 || Math.abs(event.touches[0].clientX - startX) > Math.abs(y)) {
        startY = null;
        return;
      }
      event.preventDefault();
      suppressedCard = card;
      distance = y;
      setDragging(true);
      setPull(Math.min(112, dampedDistance(y)));
    };
    const end = () => {
      const trigger = startY !== null && shouldRefresh(distance) && eligible();
      startY = null;
      distance = 0;
      setDragging(false);
      setPull(0);
      suppressUntil = Date.now() + 500;
      if (trigger) void latest.current.onRefresh();
    };
    const cancel = () => {
      suppressedCard = null;
      startY = null;
      distance = 0;
      setDragging(false);
      setPull(0);
    };
    const click = (event: MouseEvent) => {
      if (
        suppressedCard &&
        Date.now() <= suppressUntil &&
        event.target instanceof Node &&
        suppressedCard.contains(event.target)
      ) {
        event.preventDefault();
        event.stopPropagation();
        suppressedCard = null;
      }
    };
    element.addEventListener('click', click, true);
    element.addEventListener('touchstart', start, { passive: true });
    element.addEventListener('touchmove', move, { passive: false });
    element.addEventListener('touchend', end);
    element.addEventListener('touchcancel', cancel);
    return () => {
      element.removeEventListener('click', click, true);
      element.removeEventListener('touchstart', start);
      element.removeEventListener('touchmove', move);
      element.removeEventListener('touchend', end);
      element.removeEventListener('touchcancel', cancel);
    };
  }, []);
  return (
    <div ref={root} style={{ overscrollBehaviorY: 'contain' }}>
      <div
        role="status"
        style={{
          height: refreshing ? 44 : pull,
          transition: dragging ? 'none' : 'height 220ms ease',
        }}
        className="flex items-center justify-center gap-2 overflow-hidden text-xs text-muted"
      >
        {refreshing ? (
          <>
            <LoaderCircle size={15} className="animate-spin" />
            正在刷新…
          </>
        ) : pull > 0 ? (
          <>
            <ArrowDown size={15} className={pull >= dampedDistance(88) ? 'rotate-180' : ''} />
            {pull >= dampedDistance(88) ? '松开刷新' : '下拉刷新'}
          </>
        ) : null}
      </div>
      {children}
    </div>
  );
}
