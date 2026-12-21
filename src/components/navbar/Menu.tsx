import React, { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { useI18n } from '../../i18n/useI18n';

type MenuState = {
  active: string | null;
  setActive: React.Dispatch<React.SetStateAction<string | null>>;
};
const Bar = createContext<MenuState | null>(null);
export const Branch = createContext<MenuState | null>(null);
export const useCloseMenu = () => {
  const { setActive } = useContext(Bar)!;
  return () => setActive(null);
};

function moveFocus(event: React.KeyboardEvent, panel: Element) {
  const buttons = Array.from(panel.querySelectorAll<HTMLButtonElement>('button:enabled'))
    .filter(button => button.closest('[data-menu-panel]') === panel);
  const index = buttons.indexOf(event.target as HTMLButtonElement);
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 :
    event.key === 'ArrowDown' ? index + 1 : index - 1;
  buttons[(next + buttons.length) % buttons.length]?.focus();
}

export function MenuBar({ active, setActive, children }: React.PropsWithChildren<MenuState>) {
  const { tr } = useI18n();
  const nav = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!active) return;
    const outside = (e: Event) => {
      if (e.target instanceof Node && !nav.current?.contains(e.target)) setActive(null);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setActive(null);
    };
    window.addEventListener('pointerdown', outside, true);
    window.addEventListener('focusin', outside);
    window.addEventListener('keydown', escape);
    return () => {
      window.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('focusin', outside);
      window.removeEventListener('keydown', escape);
    };
  }, [active, setActive]);

  function navigate(event: React.KeyboardEvent<HTMLElement>) {
    const target = event.target as HTMLElement;
    const trigger = target.closest('[data-menu-root]')?.querySelector<HTMLButtonElement>('[data-trigger]');
    if (!trigger || event.ctrlKey || event.metaKey || event.altKey) return;
    const panel = target.closest('[data-menu-panel]');
    const key = event.key;
    if (key === 'Escape' && active) {
      setActive(null);
      trigger.focus();
    } else if (key === 'ArrowRight' || key === 'ArrowLeft') {
      const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[data-trigger]'));
      const index = buttons.indexOf(trigger);
      const next = buttons[(index + (key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length];
      next.focus();
      if (active) setActive(next.dataset.trigger!);
    } else if (panel && ['Home','End','ArrowUp','ArrowDown'].includes(key)) {
      moveFocus(event, panel);
    } else if (target === trigger && ['ArrowUp','ArrowDown'].includes(key)) {
      setActive(trigger.dataset.trigger!);
      requestAnimationFrame(() => {
        const buttons = trigger.nextElementSibling?.querySelectorAll<HTMLButtonElement>('button:enabled');
        buttons?.[key === 'ArrowDown' ? 0 : buttons.length - 1]?.focus();
      });
    } else {
      if (key === 'Enter' || key === ' ') event.stopPropagation();
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  }

  return <Bar.Provider value={{ active, setActive }}>
    <nav aria-label={tr('Menú principal', 'Main menu')} data-editor-menu={active ? 'open' : 'closed'} ref={nav} onKeyDown={navigate}
      className="flex items-center gap-0.5 text-xs overflow-x-auto custom-scrollbar">
      {children}
    </nav>
  </Bar.Provider>;
}

type PanelProps = {
  id: string;
  anchor: React.RefObject<HTMLButtonElement | null>;
  panel: React.RefObject<HTMLDivElement | null>;
  side?: boolean;
  size?: string;
};

// Fixed positioning keeps a flyout outside its parent's scrolling area.
export function MenuPanel({ id, anchor, panel, side, size = 'w-72', children }: React.PropsWithChildren<PanelProps>) {
  useLayoutEffect(() => {
    const node = panel.current!;
    const button = anchor.current!;
    const place = () => {
      const rect = button.getBoundingClientRect();
      const top = side ? 6 : rect.bottom + 4;
      node.style.maxHeight = Math.max(0, window.innerHeight - top - 6) + 'px';
      const width = node.offsetWidth;
      let x = rect.left;
      if (side) x = rect.right + width > window.innerWidth - 6 ? rect.left - width + 1 : rect.right - 1;
      node.style.left = Math.max(6, Math.min(x, window.innerWidth - width - 6)) + 'px';
      node.style.top = (side ? Math.max(6, Math.min(rect.top - 5, window.innerHeight - node.offsetHeight - 6)) : top) + 'px';
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(node);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [anchor, panel, side]);
  return <div id={id} ref={panel} data-menu-panel="" data-testid={id}
    className={size + ' fixed max-w-[calc(100vw-12px)] overflow-y-auto overscroll-contain custom-scrollbar bg-neutral-900 border border-neutral-700/80 rounded-lg shadow-2xl py-1 z-[120] text-neutral-200'}>
    {children}
  </div>;
}

export function Menu({ id, label, children }: React.PropsWithChildren<{ id: string; label: string }>) {
  const { active, setActive } = useContext(Bar)!;
  const [branch, setBranch] = useState<string | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const expanded = active === id;
  useEffect(() => { if (!expanded) setBranch(null); }, [expanded]);
  const panelId = 'menu-' + id + '-dropdown';
  return <div data-menu-root="">
    <button type="button" ref={trigger} data-trigger={id}
      data-testid={'menu-' + id + (id === 'filtro' ? '' : '-btn')}
      aria-expanded={expanded} aria-controls={expanded ? panelId : undefined}
      onClick={() => setActive(expanded ? null : id)}
      className="px-2.5 py-1 rounded hover:bg-neutral-800 aria-expanded:bg-neutral-800 transition flex items-center gap-1 text-neutral-300">
      {label}<ChevronDown className="w-3 h-3 opacity-60"/>
    </button>
    {expanded && <MenuPanel id={panelId} anchor={trigger} panel={panel}>
      <Branch.Provider value={{ active: branch, setActive: setBranch }}>{children}</Branch.Provider>
    </MenuPanel>}
  </div>;
}

type ItemProps = {
  label: string;
  icon?: React.ReactNode;
  shortcut?: string;
  testId?: string;
  title?: string;
  disabled?: boolean;
  checked?: boolean;
  onSelect?: () => void;
};

export function Item({ label, icon, shortcut, testId, title, disabled, checked, onSelect }: ItemProps) {
  const close = useCloseMenu();
  return <button type="button" data-testid={testId} title={title} disabled={disabled || !onSelect}
    aria-pressed={checked}
    onClick={() => { close(); onSelect?.(); }}
    className="w-full flex items-center gap-2 px-3 py-1.5 enabled:hover:bg-neutral-800 disabled:opacity-45 text-left">
    <span className="w-3.5 shrink-0 text-neutral-400 [&_svg]:size-3.5">
      {checked ? <Check className="text-[var(--camaleon-accent)]"/> : icon}
    </span>
    <span className="flex-1 break-words min-w-0">{label}</span>
    {shortcut && <span className="text-[11px] font-mono text-neutral-400">{shortcut}</span>}
  </button>;
}

export function Divider() {
  return <div className="my-1 border-t border-neutral-800"/>;
}
