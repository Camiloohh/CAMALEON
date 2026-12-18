import React, { useRef, useState } from 'react';
import { Check, FlipHorizontal, FlipVertical, Link2, Link2Off, RotateCcw, RotateCw, X } from 'lucide-react';
import type { FreeTransformState } from '../../types/editor';
import { hasGeometryChange, originalGeometry, outlineAngle, resizeTransform, rotateTransform } from '../../utils/freeTransformGeometry';
import { PROJECT_IMPORT_LIMITS } from '../../utils/projectLimits';
import { NumberStepper } from '../Common/NumberStepper';

const modes = [
  ['free', 'Normal', 'Escalar y girar'],
  ['skew', 'Sesgar', 'Desplazar un lado en paralelo'],
  ['distort', 'Distorsionar', 'Mover una esquina o un lado'],
  ['perspective', 'Perspectiva', 'Acercar o separar dos esquinas'],
] as const;

interface Props {
  ft: FreeTransformState;
  update?: (patch: Partial<FreeTransformState>) => void;
  flip?: (axis: 'flip-h' | 'flip-v') => void;
  apply?: () => void;
  cancel?: () => void;
}

type Field = 'width' | 'height' | 'rotation';

function TransformInput({ ft, update, cancel, field, label }: Props & { field: Field; label: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  const initial = useRef<FreeTransformState | null>(null);
  const angle = field === 'rotation';
  const min = angle ? -360 : 1;
  const max = angle ? 360 : PROJECT_IMPORT_LIMITS.maxImageDimension;
  const value = angle ? Number(outlineAngle(ft).toFixed(2)) : Math.round(ft[field]);
  return <NumberStepper size="xs" className={angle ? 'w-[100px]' : 'w-[108px]'}
    ariaLabel={label} dataTestId={'ft-' + field} title={label} unit={angle ? '°' : 'px'}
    min={min} max={max} value={draft ?? value}
    onFocus={e => { initial.current = ft; e.currentTarget.select(); }}
    onBlur={() => { initial.current = null; setDraft(null); }}
    onChange={e => {
      const text = e.target.value;
      if (initial.current) setDraft(text);
      const n = Number(text);
      if (!text || !Number.isFinite(n) || n < min || n > max) {
        // Invalid drafts must not commit a valid prefix of a longer number.
        if (initial.current) update?.(initial.current);
        return;
      }
      // All keystrokes in a field share one pivot and ratio, including partial input.
      const base = initial.current ?? ft;
      update?.(angle ? rotateTransform(base, n) : resizeTransform(base, field, Math.round(n)));
    }}
    onKeyDown={e => {
      if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); }
      if (e.key === 'Escape') { e.preventDefault(); cancel?.(); }
    }}/>
}

export function FreeTransformBar(props: Props) {
  const { ft, update, apply, cancel, flip } = props;
  const mode = ft.transformMode ?? 'free';
  const locked = !!ft.lockAspectRatio;
  const button = 'p-1.5 rounded hover:bg-neutral-700 disabled:opacity-40 aria-pressed:text-[var(--camaleon-accent)]';
  return <div data-testid="free-transform-hud" role="group" aria-label="Transformación libre"
    onPointerDown={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()}
    onMouseDown={e => {
      if (e.target instanceof Element && e.target.closest('button')) {
        if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
        e.preventDefault();
      }
    }}
    className="min-h-9 py-1 z-10 shrink-0 flex flex-wrap items-center gap-x-3 gap-y-1 bg-neutral-900/95 border-b border-neutral-800 px-3 text-xs text-neutral-200 select-none">
    <div className="flex flex-wrap justify-center gap-0.5">
      {modes.map(([id,label,title]) => <button key={id} type="button" data-testid={'ft-mode-' + id}
        aria-pressed={mode === id} title={title} onClick={() => update?.({ transformMode: id })}
        className="px-2 py-1 rounded text-[11px] font-semibold hover:bg-neutral-700 aria-pressed:bg-[var(--camaleon-accent)] aria-pressed:text-[var(--camaleon-accent-contrast)]">
        {label}
      </button>)}
    </div>
    <div className="flex gap-1 items-center flex-wrap justify-center">
      <span className="text-neutral-400">Ancho</span>
      <TransformInput {...props} field="width" label="Ancho"/>
      <button type="button" className={button} data-testid="ft-ratio" aria-label="Mantener proporciones"
        title="Mantener proporciones" aria-pressed={locked} onClick={() => update?.({ lockAspectRatio: !locked })}>
        {locked ? <Link2 size={14}/> : <Link2Off size={14}/>}
      </button>
      <span className="text-neutral-400">Alto</span>
      <TransformInput {...props} field="height" label="Alto"/>
      <RotateCw size={13} className="ml-1 text-neutral-400"/>
      <TransformInput {...props} field="rotation" label="Ángulo"/>
    </div>
    <div className="flex ml-auto items-center gap-1">
      {flip && <>
        <button type="button" className={button} data-testid="ft-flip-h" title="Voltear horizontal"
          aria-label="Voltear horizontal" aria-pressed={!!ft.flip?.horizontal}
          onClick={() => flip('flip-h')}><FlipHorizontal size={14}/></button>
        <button type="button" className={button} data-testid="ft-flip-v" title="Voltear vertical"
          aria-label="Voltear vertical" aria-pressed={!!ft.flip?.vertical}
          onClick={() => flip('flip-v')}><FlipVertical size={14}/></button>
      </>}
      <button type="button" data-testid="ft-reset" className={button} title="Restablecer transformación"
        aria-label="Restablecer transformación" disabled={!hasGeometryChange(ft)}
        onClick={() => update?.({ ...originalGeometry(ft), flip: undefined })}><RotateCcw size={14}/></button>
      <button type="button" data-testid="ft-apply-btn" title="Aplicar (Enter)" onClick={apply}
        className="flex items-center gap-1 px-2 py-1 rounded bg-[var(--camaleon-accent)] text-[var(--camaleon-accent-contrast)] font-semibold hover:brightness-110">
        <Check size={14}/>Aplicar
      </button>
      <button type="button" data-testid="ft-cancel-btn" title="Cancelar (Esc)" onClick={cancel}
        className="flex items-center gap-1 px-2 py-1 rounded bg-neutral-800 hover:bg-neutral-700">
        <X size={14}/>Cancelar
      </button>
    </div>
  </div>;
}
