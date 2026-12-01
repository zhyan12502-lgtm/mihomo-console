import { LoaderCircle } from 'lucide-react';
import { delayColor } from '../utils/delay';
export function DelayBadge({
  delay,
  time,
  timedOut = false,
  loading = false,
  disabled = false,
  onClick,
  name,
}: {
  delay: number | null;
  time?: string | null;
  timedOut?: boolean;
  loading?: boolean;
  disabled?: boolean;
  onClick?: () => void;
  name?: string;
}) {
  const text = loading ? (
    <LoaderCircle size={14} className="animate-spin" />
  ) : timedOut ? (
    '超时'
  ) : delay ? (
    `${delay} ms`
  ) : (
    '暂无延迟'
  );
  const style = {
    color: delayColor(delay, timedOut),
    backgroundColor: `${delayColor(delay, timedOut)}12`,
  };
  const classes = 'shrink-0 rounded-lg px-2 py-1 font-mono text-[10px] tabular-nums';
  if (onClick)
    return (
      <button
        type="button"
        aria-label={`测速 ${name || ''}`}
        disabled={disabled || loading}
        style={style}
        className={`${classes} inline-flex min-h-12 min-w-12 items-center justify-center`}
        onClick={(event) => {
          event.stopPropagation();
          onClick();
        }}
      >
        {text}
      </button>
    );
  return (
    <span
      title={time ? `历史测量：${new Date(time).toLocaleString('zh-CN')}` : '没有可用延迟记录'}
      style={style}
      className={classes}
    >
      {text}
      {delay && time ? ' · 历史' : ''}
    </span>
  );
}
