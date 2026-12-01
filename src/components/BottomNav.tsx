import { House, Network, Settings2 } from 'lucide-react';
import { NavLink } from 'react-router-dom';
import { useRef } from 'react';
const tabs = [
  { to: '/', label: '概览', icon: House },
  { to: '/connections', label: '连接', icon: Network },
  { to: '/settings', label: '设置', icon: Settings2 },
];
export function BottomNav() {
  const lastTap = useRef({ path: '', time: 0 });
  return (
    <nav aria-label="主导航" className="bottom-nav">
      <div className="mx-auto grid max-w-[480px] grid-cols-3 gap-2 px-5 pt-2">
        {tabs.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            end={to === '/'}
            onClick={(event) => {
              const active = event.currentTarget.getAttribute('aria-current') === 'page';
              const now = Date.now();
              if (active && lastTap.current.path === to && now - lastTap.current.time < 350) {
                window.scrollTo({
                  top: 0,
                  behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
                    ? 'instant'
                    : 'smooth',
                });
                lastTap.current = { path: '', time: 0 };
              } else lastTap.current = { path: active ? to : '', time: now };
            }}
            className={({ isActive }) =>
              `flex min-h-14 flex-col items-center justify-center gap-1 rounded-2xl text-xs transition-colors ${isActive ? 'bg-accent/10 text-accent' : 'text-muted'}`
            }
          >
            <Icon size={21} strokeWidth={1.8} aria-hidden="true" />
            <span>{label}</span>
          </NavLink>
        ))}
      </div>
    </nav>
  );
}
