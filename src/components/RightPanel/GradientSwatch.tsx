import type React from 'react';

export const CHECKERBOARD_STYLE: React.CSSProperties = {
  backgroundColor: '#18181b',
  backgroundImage:
    'linear-gradient(45deg, #2c2c32 25%, transparent 25%), linear-gradient(-45deg, #2c2c32 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #2c2c32 75%), linear-gradient(-45deg, transparent 75%, #2c2c32 75%)',
  backgroundSize: '10px 10px',
  backgroundPosition: '0 0, 0 5px, 5px -5px, -5px 0',
};

export function GradientSwatch({ active, preview, custom, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  active: boolean;
  preview: string;
  custom?: boolean;
}) {
  return (
    <button
      {...props}
      type="button"
      aria-pressed={active}
      className={`group relative h-7 rounded border overflow-hidden transition ${
        active
          ? 'border-[var(--camaleon-accent)] ring-1 ring-[var(--camaleon-accent)]/50'
          : 'border-neutral-700 hover:border-neutral-400'
      }`}
      style={CHECKERBOARD_STYLE}
    >
      <span className="block w-full h-full" style={{ background: preview }} />
      {custom && (
        <span className="absolute top-0.5 right-0.5 w-1.5 h-1.5 rounded-full bg-[var(--camaleon-accent)] shadow" />
      )}
    </button>
  );
}
