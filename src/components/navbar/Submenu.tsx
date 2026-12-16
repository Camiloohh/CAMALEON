import React, { useRef } from 'react';
import { ChevronRight } from 'lucide-react';

interface SubmenuProps {
  id: string;
  active: string | null;
  setActive: React.Dispatch<React.SetStateAction<string | null>>;
  icon: React.ReactNode;
  label: string;
  count?: number;
  detail?: React.ReactNode;
  panelId?: string;
  panelSize?: string;
  children: React.ReactNode;
}

export function Submenu({
  id, active, setActive, icon, label, count = 0, detail, children,
  panelId = id + '-submenu', panelSize = 'w-72 max-h-80 overflow-y-auto',
}: SubmenuProps) {
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const expanded = active === id;
  const open = () => setActive(id);
  const close = () => setActive(current => (current === id ? null : current));

  return (
    <div
      className="relative"
      onPointerEnter={event => {
        if (event.pointerType === 'mouse') open();
      }}
      onPointerLeave={event => {
        // Touch releases the pointer on tap, before the synthetic click.
        if (event.pointerType === 'mouse') close();
      }}
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) close();
      }}
      onKeyDown={event => {
        if (expanded && (event.key === 'Escape' || event.key === 'ArrowLeft')) {
          event.preventDefault();
          event.stopPropagation();
          close();
          trigger.current?.focus();
        } else if (event.key === 'ArrowRight' && event.target === trigger.current) {
          event.preventDefault();
          event.stopPropagation();
          open();
          requestAnimationFrame(() => panel.current?.querySelector('button')?.focus());
        }
      }}
    >
      <button
        ref={trigger}
        type="button"
        data-testid={`menu-${id}-btn`}
        aria-expanded={expanded}
        aria-controls={expanded ? panelId : undefined}
        onClick={open}
        className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-neutral-800 text-left"
      >
        <span className="flex items-center gap-2">
          {icon}
          <span>{label}</span>
        </span>
        <span className="flex items-center gap-1 text-[11px] text-neutral-500">
          {detail}
          {count > 0 && (
            <span className={id === 'recovery-files' ? 'text-emerald-400 font-medium' : undefined}>
              {count}
            </span>
          )}
          <ChevronRight className="w-3 h-3" />
        </span>
      </button>
      {expanded && (
        <div
          ref={panel}
          id={panelId}
          data-testid={panelId}
          className={`absolute left-full top-0 ${panelSize} bg-neutral-900 border border-neutral-700/80 rounded-lg shadow-2xl py-1.5 z-[120] text-neutral-200`}
        >
          {children}
        </div>
      )}
    </div>
  );
}
