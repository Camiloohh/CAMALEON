import React, { useEffect, useRef, useState } from 'react';
import { Aperture, Check, CircleDashed, FolderHeart, Layers, Pipette, Redo2, RotateCcw, SlidersHorizontal, Sparkles, Trash2, Undo2, X } from 'lucide-react';
import { Modal } from '../../Common/Modal';
import { rawSettings, type CameraRawData } from '../../../filters/cameraRaw';
import { deleteUserFilterPreset, getPresetsForFilter, saveUserFilterPreset } from '../../../filters/registry';
import { MaskPanel, RawPanels } from './RawPanels';
import { autoLight, type Source, useRawPreview } from './useRawPreview';
import { Histogram, RawViewer } from './RawViewer';
import './raw.css';

type Props = Source & { onCancel: () => void; onApply: (d: CameraRawData) => void };
const tabs = [['Editar', SlidersHorizontal], ['Máscaras', CircleDashed], ['Ajustes preestablecidos', FolderHeart]] as const;

export default function CameraRawModal(props: Props) {
  const { doc, layers, layerId, filterId, onCancel, onApply } = props;
  const layer = layers.find(l => l.id === layerId);
  const existing = layer?.smartFilters?.find(f => f.id === filterId);
  const [initial] = useState(() => rawSettings(existing?.data));
  const [stack, setStack] = useState([initial]);
  const [index, setIndex] = useState(0);
  const last = useRef({ key: '', time: 0 });
  const [all, setAll] = useState(false);
  const [tab, setTab] = useState(0);
  const [pick, setPick] = useState(false);
  const [overlay, setOverlay] = useState(false);
  const [clip, setClip] = useState(0);
  const [maskIndex, setMaskIndex] = useState(0);
  const [name, setName] = useState('');
  const [presets, setPresets] = useState(() => getPresetsForFilter('camera-raw'));
  const d = stack[index];
  const preview = useRawPreview(props, d, all);
  const activeIndex = Math.max(0, Math.min(maskIndex, d.masks.length - 1));
  const mask = tab === 1 ? d.masks[activeIndex] : undefined;
  function patch(values: Partial<CameraRawData>) {
    const next = { ...d, ...values };
    if (JSON.stringify(next) === JSON.stringify(d)) return;
    const key = Object.keys(values).join(','), time = performance.now();
    const merge = Object.keys(values).length === 1 && index > 0 && index === stack.length - 1 && key === last.current.key && time - last.current.time < 450;
    const history = [...stack.slice(0, merge ? index : index + 1), next].slice(-60);
    setStack(history); setIndex(history.length - 1);
    last.current = { key, time };
  }
  function jump(n: number) { last.current.key = ''; setIndex(Math.max(0, Math.min(stack.length - 1, n))); }
  useEffect(() => {
    const keyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.target instanceof HTMLInputElement && e.target.type === 'text') return;
      if (['z', 'y'].includes(e.key.toLowerCase())) {
        e.preventDefault(); e.stopPropagation(); last.current.key = '';
        setIndex(i => Math.max(0, Math.min(stack.length - 1, i + (e.shiftKey || e.key.toLowerCase() === 'y' ? 1 : -1))));
      }
    };
    window.addEventListener('keydown', keyDown, true);
    return () => window.removeEventListener('keydown', keyDown, true);
  }, [stack.length]);
  const changed = JSON.stringify(d) !== JSON.stringify(initial);
  return <Modal isOpen testId="camera-raw-modal" onClose={onCancel} closeOnBackdropClick={false}
    ariaLabel="Camera Raw" dialogClassName="raw-dialog">
    <header>
      <div className="flex items-center gap-2 min-w-0"><Aperture className="raw-accent shrink-0" size={20} />
        <h2 className="text-sm font-semibold whitespace-nowrap">Camera Raw</h2>
        <span className="raw-muted truncate ml-2 hidden md:inline">{layer?.name}</span>
      </div>
      <div className="flex items-center gap-1">
        <button className="raw-btn" title="Deshacer" aria-label="Deshacer" disabled={!index} onClick={() => jump(index - 1)}><Undo2 size={15} /></button>
        <button className="raw-btn" title="Rehacer" aria-label="Rehacer" disabled={index === stack.length - 1} onClick={() => jump(index + 1)}><Redo2 size={15} /></button>
        <button className="raw-btn" title="Restablecer" aria-label="Restablecer" data-testid="raw-reset"
          onClick={() => { patch(rawSettings()); setClip(0); setPick(false); setOverlay(false); }}><RotateCcw size={15} /></button>
        <span className="raw-separator" />
        <button className="raw-btn" title="Cerrar" aria-label="Cerrar" onClick={onCancel}><X size={17} /></button>
      </div>
    </header>
    <div className="raw-content">
      <RawViewer {...preview} clip={clip} mask={mask} overlay={overlay} pick={pick}
        setWhite={(temperature, tint) => { patch(rawSettings({ ...d, temperature, tint })); setPick(false); }}
        moveMask={(x, y) => patch({ masks: d.masks.map((m, i) => i === activeIndex ? { ...m, x: Math.round(x * 100), y: Math.round(y * 100) } : m) })} />
      <aside>
        <Histogram frame={preview.result ?? preview.base} clip={clip} toggle={setClip} />
        <div className="raw-quick">
          <button className="raw-btn" disabled={!preview.base} data-testid="raw-auto" onClick={() => { if (preview.base) patch(autoLight(preview.base)); }}>
            <Sparkles size={14} />Auto</button>
          <button className="raw-btn" aria-pressed={pick} title="Muestrear un gris neutro" onClick={() => setPick(!pick)}><Pipette size={14} />Balance</button>
          <button className="raw-btn" aria-pressed={all} onClick={() => setAll(!all)} title="Mostrar el documento completo"><Layers size={14} />Todas las capas</button>
        </div>
        <div className="raw-tabs">
          {tabs.map(([title, Icon], i) => <button key={title} aria-pressed={tab === i} data-testid={'raw-tab-' + i} title={title} aria-label={title}
            onClick={() => { setTab(i); setPick(false); }}><Icon size={14} />{i === 2 ? 'Presets' : title}</button>)}
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain" key={tab}>
          {tab === 0 && <RawPanels d={d} patch={patch} />}
          {tab === 1 && <MaskPanel d={d} patch={patch} index={activeIndex} select={setMaskIndex} overlay={overlay} toggle={() => setOverlay(!overlay)} />}
          {tab === 2 && <div className="p-3">
            <form className="flex gap-2 pb-3" onSubmit={e => {
              e.preventDefault(); if (!name.trim()) return;
              saveUserFilterPreset('camera-raw', name, d); setPresets(getPresetsForFilter('camera-raw')); setName('');
            }}>
              <input className="min-w-0 flex-1" type="text" aria-label="Nombre del ajuste" value={name}
                onChange={e => setName(e.target.value)} maxLength={50} placeholder="Nuevo ajuste" />
              <button className="raw-btn" disabled={!name.trim()}>Guardar</button>
            </form>
            {presets.map(p => <div className="flex items-center gap-1 mb-1" key={p.id}>
              <button className="raw-preset" data-testid={'preset-' + p.id} onClick={() => patch(rawSettings(p.data))}
                aria-pressed={JSON.stringify(p.data) === JSON.stringify(d)}><span className="truncate">{p.name}</span>
                <span className="raw-muted">{p.builtIn ? '' : 'Personalizado'}</span></button>
              {!p.builtIn && <button aria-label={'Eliminar ' + p.name} className="raw-btn" onClick={() => {
                deleteUserFilterPreset('camera-raw', p.id); setPresets(getPresetsForFilter('camera-raw'));
              }}><Trash2 size={14} /></button>}
            </div>)}
          </div>}
        </div>
      </aside>
    </div>
    <footer>
      <span className="raw-muted min-w-0 truncate">{pick ? 'Selecciona un gris neutro' : existing?.enabled === false ? 'Filtro desactivado en la capa' :
        layer?.type === 'smart_object' ? 'Filtro inteligente' : 'Se convertirá en objeto inteligente'}
        <span className="hidden md:inline"> · {doc.width} × {doc.height} px</span></span>
      <div className="flex items-center shrink-0 gap-2">
        <button className="raw-btn" data-testid="raw-cancel" onClick={onCancel}>Cancelar</button>
        <button className="raw-apply" data-testid="raw-apply" disabled={!changed || !preview.result || preview.error || !!filterId && !existing}
          onClick={() => onApply(rawSettings(d))}><Check size={15} />Aplicar</button>
      </div>
    </footer>
  </Modal>;
}
