import React, { useEffect, useRef, useState } from 'react';
import { Aperture, Check, CircleDashed, FolderHeart, Layers, Pipette, Redo2, RotateCcw, SlidersHorizontal, Sparkles, Trash2, Undo2, X } from 'lucide-react';
import { Modal } from '../../Common/Modal';
import { useSubject, type Consent } from './useSubject';
import type { ColorManagementSettings } from '../../../utils/colorManagement/types';
import { rawMask, rawSettings, type CameraRawData } from '../../../filters/cameraRaw';
import { deleteUserFilterPreset, getPresetsForFilter, saveUserFilterPreset } from '../../../filters/registry';
import { MaskPanel, RawPanels } from './RawPanels';
import { autoLight, type Source, useRawPreview } from './useRawPreview';
import { Histogram, RawViewer } from './RawViewer';
import { useI18n } from '../../../i18n/useI18n';
import './raw.css';

const Profiles = React.lazy(() => import('./Profiles'));

type Props = Source & { consent: Consent; colorSettings: ColorManagementSettings; onCancel: () => void; onApply: (d: CameraRawData) => void };
const tabs = [['Editar', 'Edit', SlidersHorizontal], ['Máscaras', 'Masks', CircleDashed], ['Ajustes preestablecidos', 'Presets', FolderHeart], ['Perfiles', 'Profiles', Aperture]] as const;

export default function CameraRawModal(props: Props) {
  const { tr, locale } = useI18n();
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
  const ai = useSubject(props.consent, layerId, preview.isolated, (subject, invert) => {
    patch({ masks: [...d.masks, rawMask({ kind: 'ai', subject, invert })] });
    setMaskIndex(d.masks.length);
    setOverlay(true);
  });
  const activeIndex = Math.max(0, Math.min(maskIndex, d.masks.length - 1));
  const mask = tab === 1 ? d.masks[activeIndex] : undefined;
  function patch(values: Partial<CameraRawData>) {
    const next = { ...d, ...values };
    if (Object.entries(values).every(([k, v]) => Object.is(d[k as keyof CameraRawData], v))) return;
    const key = Object.keys(values).join(','), time = performance.now();
    const merge = (!values.masks || values.masks.length === d.masks.length) && Object.keys(values).length === 1 && index > 0 && index === stack.length - 1 && key === last.current.key && time - last.current.time < 450;
    const history = [...stack.slice(0, merge ? index : index + 1), next].slice(-60);
    setStack(history); setIndex(history.length - 1);
    last.current = { key, time };
  }
  function jump(n: number) { last.current.key = ''; setIndex(Math.max(0, Math.min(stack.length - 1, n))); }
  useEffect(() => {
    const keyDown = (e: KeyboardEvent) => {
      if (ai.status) return;
      if (!(e.ctrlKey || e.metaKey) || e.target instanceof HTMLInputElement && e.target.type === 'text') return;
      if (['z', 'y'].includes(e.key.toLowerCase())) {
        e.preventDefault(); e.stopPropagation(); last.current.key = '';
        setIndex(i => Math.max(0, Math.min(stack.length - 1, i + (e.shiftKey || e.key.toLowerCase() === 'y' ? 1 : -1))));
      }
    };
    window.addEventListener('keydown', keyDown, true);
    return () => window.removeEventListener('keydown', keyDown, true);
  }, [stack.length, ai.status]);
  const changed = JSON.stringify(d) !== JSON.stringify(initial);
  return <Modal isOpen testId="camera-raw-modal" onClose={onCancel} closeOnBackdropClick={false}
    ariaLabel="Camera Raw" dialogClassName="raw-dialog">
    <header inert={!!ai.status}>
      <div className="flex items-center gap-2 min-w-0"><Aperture className="raw-accent shrink-0" size={20} />
        <h2 className="text-sm font-semibold whitespace-nowrap">Camera Raw</h2>
        <span className="raw-muted truncate ml-2 hidden md:inline">{layer?.name}</span>
      </div>
      <div className="flex items-center gap-1">
        <button className="raw-btn" title={tr('Deshacer', 'Undo')} aria-label={tr('Deshacer', 'Undo')} disabled={!index} onClick={() => jump(index - 1)}><Undo2 size={15} /></button>
        <button className="raw-btn" title={tr('Rehacer', 'Redo')} aria-label={tr('Rehacer', 'Redo')} disabled={index === stack.length - 1} onClick={() => jump(index + 1)}><Redo2 size={15} /></button>
        <button className="raw-btn" title={tr('Restablecer', 'Reset')} aria-label={tr('Restablecer', 'Reset')} data-testid="raw-reset"
          onClick={() => { patch(rawSettings()); setClip(0); setPick(false); setOverlay(false); }}><RotateCcw size={15} /></button>
        <span className="raw-separator" />
        <button className="raw-btn" title={tr('Cerrar', 'Close')} aria-label={tr('Cerrar', 'Close')} onClick={onCancel}><X size={17} /></button>
      </div>
    </header>
    {ai.status && <div className="raw-task" role="status"><span>{ai.status}</span>
      <button className="raw-btn" onClick={ai.cancel}>{tr('Cancelar', 'Cancel')}</button></div>}
    <div className="raw-content" inert={!!ai.status}>
      <RawViewer {...preview} lens={d.lensProfile} clip={clip} mask={mask} overlay={overlay} pick={pick}
        setWhite={(temperature, tint) => { patch(rawSettings({ ...d, temperature, tint })); setPick(false); }}
        moveMask={(x, y) => patch({ masks: d.masks.map((m, i) => i === activeIndex ? { ...m, x: Math.round(x * 100), y: Math.round(y * 100) } : m) })} />
      <aside>
        <Histogram frame={preview.result ?? preview.base} clip={clip} toggle={setClip} />
        <div className="raw-quick">
          <button className="raw-btn" disabled={!preview.base} data-testid="raw-auto" onClick={() => { if (preview.base) patch(autoLight(preview.base)); }}>
            <Sparkles size={14} />Auto</button>
          <button className="raw-btn" aria-pressed={pick} title={tr('Muestrear un gris neutro', 'Sample neutral gray')} onClick={() => setPick(!pick)}><Pipette size={14} />{tr('Balance', 'WB Pick')}</button>
          <button className="raw-btn" aria-pressed={all} onClick={() => setAll(!all)} title={tr('Mostrar el documento completo', 'Show full document')}><Layers size={14} />{tr('Todas las capas', 'All layers')}</button>
        </div>
        <div className="raw-tabs">
          {tabs.map(([titleEs, titleEn, Icon], i) => {
            const title = locale === 'en' ? titleEn : titleEs;
            return <button key={titleEs} aria-pressed={tab === i} data-testid={'raw-tab-' + i} title={title} aria-label={title}
              onClick={() => { setTab(i); setPick(false); }}><Icon size={14} />{i === 2 ? 'Presets' : title}</button>;
          })}
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain" key={tab}>
          {tab === 0 && <RawPanels d={d} patch={patch} />}
          {tab === 1 && <MaskPanel ai={ai} d={d} patch={patch} index={activeIndex} select={setMaskIndex} overlay={overlay} toggle={() => setOverlay(!overlay)} />}
          {tab === 3 && <React.Suspense fallback={<span className="raw-muted p-4">{tr('Cargando perfiles…', 'Loading profiles…')}</span>}>
            <Profiles surfaceId={layer?.surfaceId} workingIcc={doc.workingCustomIccBase64} d={d} patch={patch} info={layer?.colorProfileInfo} settings={props.colorSettings}
              working={doc.workingProfile || doc.colorSpace || 'srgb'} />
          </React.Suspense>}
          {tab === 2 && <div className="p-3">
            <form className="flex gap-2 pb-3" onSubmit={e => {
              e.preventDefault(); if (!name.trim()) return;
              // Native camera matrices depend on the capture white point, just as subject maps depend on the layer.
              saveUserFilterPreset('camera-raw', name, {
                ...d, masks: d.masks.filter(m => !m.subject),
                cameraProfile: d.cameraProfile?.dcp === 'sensor' ? undefined : d.cameraProfile,
              });
              setPresets(getPresetsForFilter('camera-raw')); setName('');
            }}>
              <input className="min-w-0 flex-1" type="text" aria-label={tr('Nombre del ajuste', 'Preset name')} value={name}
                onChange={e => setName(e.target.value)} maxLength={50} placeholder={tr('Nuevo ajuste', 'New preset')} />
              <button className="raw-btn" disabled={!name.trim()}>{tr('Guardar', 'Save')}</button>
            </form>
            {presets.map(p => <div className="flex items-center gap-1 mb-1" key={p.id}>
              <button className="raw-preset" data-testid={'preset-' + p.id} onClick={() => {
                const preset = rawSettings(p.data);
                if (d.cameraProfile?.dcp === 'sensor' && !preset.cameraProfile) preset.cameraProfile = d.cameraProfile;
                const subjects = d.masks.filter(m => m.subject);
                patch({ ...preset, masks: [...subjects, ...preset.masks].slice(0, 4) });
              }}
                aria-pressed={JSON.stringify(p.data) === JSON.stringify(d)}><span className="truncate">{p.name}</span>
                <span className="raw-muted">{p.builtIn ? '' : tr('Personalizado', 'Custom')}</span></button>
              {!p.builtIn && <button aria-label={tr('Eliminar ', 'Delete ') + p.name} className="raw-btn" onClick={() => {
                deleteUserFilterPreset('camera-raw', p.id); setPresets(getPresetsForFilter('camera-raw'));
              }}><Trash2 size={14} /></button>}
            </div>)}
          </div>}
        </div>
      </aside>
    </div>
    <footer inert={!!ai.status}>
      <span className="raw-muted min-w-0 truncate">{pick
        ? tr('Selecciona un gris neutro', 'Pick a neutral gray')
        : existing?.enabled === false
        ? tr('Filtro desactivado en la capa', 'Filter disabled on layer')
        : layer?.type === 'smart_object'
        ? tr('Filtro inteligente', 'Smart filter')
        : tr('Se convertirá en objeto inteligente', 'Will convert to smart object')}
        <span className="hidden md:inline"> · {doc.width} × {doc.height} px</span></span>
      <div className="flex items-center shrink-0 gap-2">
        <button className="raw-btn" data-testid="raw-cancel" onClick={onCancel}>{tr('Cancelar', 'Cancel')}</button>
        <button className="raw-apply" data-testid="raw-apply" disabled={!changed || !preview.result || preview.error || !!filterId && !existing}
          onClick={() => onApply(rawSettings(d))}><Check size={15} />{tr('Aplicar', 'Apply')}</button>
      </div>
    </footer>
  </Modal>;
}
