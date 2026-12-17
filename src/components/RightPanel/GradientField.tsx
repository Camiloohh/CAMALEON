import { useRef, useState } from 'react';
import type { GradientLayerData } from '../../types/gradient';
import { gradientHex } from '../../utils/gradientEditing';

type Props = {
  label: string;
  action: string;
  data: GradientLayerData;
  onChange: (data: GradientLayerData, action: string | null) => void;
  className?: string;
} & ({
  type?: 'number';
  value: number;
  min?: number;
  max?: number;
  step?: number;
  update: (base: GradientLayerData, value: number) => GradientLayerData;
} | {
  type: 'hex';
  value: string;
  update: (base: GradientLayerData, value: string) => GradientLayerData;
});

// Keep partial input (minus signs, decimals and incomplete hex) out of the document.
export function GradientField(props: Props) {
  const { data, label, action, onChange, value } = props;
  const [draft, setDraft] = useState<string | null>(null);
  const original = useRef(data);
  const cancelled = useRef(false);
  const hex = props.type === 'hex';

  function parse(input: string, commit: boolean) {
    if (props.type === 'hex') {
      const color = gradientHex(input);
      if (!color || (!commit && input.trim().replace(/^#/, '').length !== 6)) return null;
      return props.update(original.current, color);
    }
    if (!input.trim() || !Number.isFinite(Number(input))) return null;
    const n = Number(input);
    const bounded = Math.max(props.min ?? -Infinity, Math.min(props.max ?? Infinity, n));
    if (!commit && n !== bounded) return null;
    return props.update(original.current, bounded);
  }

  return (
    <input
      aria-label={label}
      type={hex ? 'text' : 'number'}
      {...(!hex && { min: props.min, max: props.max, step: props.step ?? 1 })}
      value={draft ?? value}
      onFocus={() => { original.current = data; cancelled.current = false; }}
      onChange={e => {
        const input = e.currentTarget.value;
        setDraft(input);
        const next = parse(input, false);
        if (next) onChange(next, null);
      }}
      onKeyDown={e => {
        if (e.key !== 'Enter' && e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        cancelled.current = e.key === 'Escape';
        e.currentTarget.blur();
      }}
      onBlur={() => {
        if (draft === null) return;
        const next = cancelled.current ? null : parse(draft, true);
        setDraft(null);
        onChange(next ?? original.current, action);
      }}
      className={props.className ?? 'w-full min-w-0 px-1 py-1 bg-neutral-900 border border-neutral-700 rounded text-[11px] font-mono tabular-nums text-white focus:outline-none focus:border-[var(--camaleon-accent)]'}
    />
  );
}
