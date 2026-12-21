/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Circle,
  Download,
  FolderOpen,
  GripHorizontal,
  Play,
  Plus,
  Square,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import { DraggableFloatingWindow } from './DraggableFloatingWindow';
import { StyledSelect } from '../Common/StyledSelect';
import { NumberStepper } from '../Common/NumberStepper';
import {
  type ActionMacro,
  type MacroExportFormat,
  type MacroStep,
  describeMacroStep,
  loadSavedMacros,
  runMacroOnRgba,
  saveMacros,
} from '../../utils/macros/actionMacroEngine';
import { isAvifEncodeSupported } from '../../utils/codecs/modernExport';
import { sanitizeExportFilenamePart } from '../../utils/batchLayerExport';
import { useI18n } from '../../i18n/useI18n';

interface MacrosBatchModalProps {
  isOpen: boolean;
  onClose: () => void;
  onRunMacroOnActiveDocument?: (steps: MacroStep[], macroName: string) => void | Promise<void>;
}

function drawWatermarkOnCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  step: Extract<MacroStep, { kind: 'watermark-text' }>
) {
  const fontSize = Math.max(12, Math.round(Math.min(width, height) * 0.045));
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, step.opacityPercent / 100));
  ctx.font = `700 ${fontSize}px sans-serif`;
  ctx.fillStyle = step.colorHex || '#ffffff';
  ctx.shadowColor = 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = Math.max(2, Math.round(fontSize * 0.18));
  const pad = Math.round(fontSize * 0.8);
  let x = width - pad;
  let y = height - pad;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'bottom';
  if (step.position === 'bottom-left') {
    x = pad;
    ctx.textAlign = 'left';
  } else if (step.position === 'top-right') {
    y = pad;
    ctx.textBaseline = 'top';
  } else if (step.position === 'top-left') {
    x = pad;
    y = pad;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
  } else if (step.position === 'center') {
    x = Math.round(width / 2);
    y = Math.round(height / 2);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
  }
  ctx.fillText(step.text || 'Camaleon', x, y);
  ctx.restore();
}

export const MacrosBatchModal: React.FC<MacrosBatchModalProps> = ({
  isOpen,
  onClose,
  onRunMacroOnActiveDocument,
}) => {
  const { tr } = useI18n();
  const [macros, setMacros] = useState<ActionMacro[]>(() => loadSavedMacros());
  const [selectedId, setSelectedId] = useState<string>(() => loadSavedMacros()[0]?.id ?? '');
  const [newMacroName, setNewMacroName] = useState('');
  const [isRecording, setIsRecording] = useState(false);

  const [stepKind, setStepKind] = useState<MacroStep['kind']>('resize');
  const [maxWidth, setMaxWidth] = useState(1600);
  const [maxHeight, setMaxHeight] = useState(1600);
  const [amount, setAmount] = useState(10);
  const [opacityPct, setOpacityPct] = useState(80);
  const [watermarkText, setWatermarkText] = useState('© Camaleon');
  const [watermarkPos, setWatermarkPos] =
    useState<Extract<MacroStep, { kind: 'watermark-text' }>['position']>('bottom-right');

  const [batchFiles, setBatchFiles] = useState<File[]>([]);
  const [exportFormat, setExportFormat] = useState<MacroExportFormat>('webp');
  const [avifSupported, setAvifSupported] = useState<boolean | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const [progress, setProgress] = useState<{ current: number; total: number; file: string } | null>(
    null
  );
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    void isAvifEncodeSupported().then(ok => {
      if (!cancelled) setAvifSupported(ok);
    });
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  const activeMacro = useMemo(
    () => macros.find(m => m.id === selectedId) ?? macros[0] ?? null,
    [macros, selectedId]
  );

  const localizedStepKindOptions = useMemo(() => [
    { value: 'resize', label: tr('Redimensionar (máx. px)', 'Resize (max px)') },
    { value: 'brightness', label: tr('Ajustar brillo', 'Adjust brightness') },
    { value: 'contrast', label: tr('Ajustar contraste', 'Adjust contrast') },
    { value: 'grayscale', label: tr('Blanco y negro', 'Grayscale') },
    { value: 'invert', label: tr('Invertir colores', 'Invert colors') },
    { value: 'opacity', label: tr('Opacidad', 'Opacity') },
    { value: 'watermark-text', label: tr('Marca de agua de texto', 'Text watermark') },
  ], [tr]);

  const localizedWatermarkPosOptions = useMemo(() => [
    { value: 'bottom-right', label: tr('Abajo derecha', 'Bottom right') },
    { value: 'bottom-left', label: tr('Abajo izquierda', 'Bottom left') },
    { value: 'top-right', label: tr('Arriba derecha', 'Top right') },
    { value: 'top-left', label: tr('Arriba izquierda', 'Top left') },
    { value: 'center', label: tr('Centro', 'Center') },
  ], [tr]);

  const persistMacros = (next: ActionMacro[]) => {
    setMacros(next);
    saveMacros(next);
  };

  if (!isOpen) return null;

  const handleCreateMacro = () => {
    const clean = newMacroName.trim() || `Macro ${macros.length + 1}`;
    const now = new Date().toISOString();
    const created: ActionMacro = {
      id: `macro_${Date.now().toString(36)}`,
      name: clean,
      createdAt: now,
      updatedAt: now,
      defaultExportFormat: exportFormat,
      steps: [],
    };
    const next = [created, ...macros];
    persistMacros(next);
    setSelectedId(created.id);
    setNewMacroName('');
    setStatusMsg(`Macro "${clean}" creada.`);
  };

  const handleDeleteMacro = (id: string) => {
    const next = macros.filter(m => m.id !== id);
    persistMacros(next);
    if (selectedId === id) {
      setSelectedId(next[0]?.id ?? '');
    }
  };

  const buildDraftStep = (): MacroStep => {
    const id = `step_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
    switch (stepKind) {
      case 'resize':
        return { id, kind: 'resize', maxWidth, maxHeight, keepAspectRatio: true };
      case 'brightness':
        return { id, kind: 'brightness', amount };
      case 'contrast':
        return { id, kind: 'contrast', amount };
      case 'grayscale':
        return { id, kind: 'grayscale' };
      case 'invert':
        return { id, kind: 'invert' };
      case 'opacity':
        return { id, kind: 'opacity', percent: opacityPct };
      case 'watermark-text':
        return {
          id,
          kind: 'watermark-text',
          text: watermarkText.trim() || '© Camaleon',
          position: watermarkPos,
          opacityPercent: opacityPct,
          colorHex: '#ffffff',
        };
    }
  };

  const handleAddStep = () => {
    if (!activeMacro) return;
    const step = buildDraftStep();
    const next = macros.map(m =>
      m.id === activeMacro.id
        ? { ...m, updatedAt: new Date().toISOString(), steps: [...m.steps, step] }
        : m
    );
    persistMacros(next);
    setStatusMsg(`Paso añadido: ${describeMacroStep(step)}.`);
  };

  const handleRemoveStep = (stepId: string) => {
    if (!activeMacro) return;
    const next = macros.map(m =>
      m.id === activeMacro.id
        ? { ...m, updatedAt: new Date().toISOString(), steps: m.steps.filter(s => s.id !== stepId) }
        : m
    );
    persistMacros(next);
  };

  const handleRunBatch = async () => {
    if (!activeMacro || batchFiles.length === 0) return;
    if (exportFormat === 'avif' && avifSupported === false) {
      setStatusMsg('Este navegador no soporta codificación AVIF nativa.');
      return;
    }

    setIsRunning(true);
    setStatusMsg(null);
    setProgress({ current: 0, total: batchFiles.length, file: batchFiles[0].name });

    try {
      const { default: JSZip } = await import('jszip');
      const zip = new JSZip();
      const mime =
        exportFormat === 'avif'
          ? 'image/avif'
          : exportFormat === 'webp'
          ? 'image/webp'
          : exportFormat === 'jpeg'
          ? 'image/jpeg'
          : 'image/png';
      const ext = exportFormat === 'jpeg' ? 'jpg' : exportFormat;

      for (let i = 0; i < batchFiles.length; i++) {
        const file = batchFiles[i];
        setProgress({ current: i + 1, total: batchFiles.length, file: file.name });

        const bitmap = await createImageBitmap(file);
        const canvas = document.createElement('canvas');
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) throw new Error('No se pudo obtener contexto 2D para el lote.');
        ctx.drawImage(bitmap, 0, 0);
        bitmap.close?.();

        const rawImage = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const processed = runMacroOnRgba(
          { width: rawImage.width, height: rawImage.height, data: rawImage.data },
          activeMacro.steps
        );

        canvas.width = processed.width;
        canvas.height = processed.height;
        const outCtx = canvas.getContext('2d');
        if (!outCtx) throw new Error('No se pudo escribir el resultado procesado.');
        outCtx.putImageData(
          new ImageData(new Uint8ClampedArray(processed.data), processed.width, processed.height),
          0,
          0
        );

        for (const step of activeMacro.steps) {
          if (step.kind === 'watermark-text') {
            drawWatermarkOnCanvas(outCtx, processed.width, processed.height, step);
          }
        }

        const blob = await new Promise<Blob>((resolve, reject) => {
          canvas.toBlob(
            b => (b ? resolve(b) : reject(new Error(`No se pudo exportar ${file.name}`))),
            mime,
            0.9
          );
        });

        const base = sanitizeExportFilenamePart(file.name.replace(/\.[^.]+$/, ''), `item_${i + 1}`);
        zip.file(`${base}.${ext}`, blob);
      }

      const zipBlob = await zip.generateAsync({ type: 'blob' });
      const url = URL.createObjectURL(zipBlob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${sanitizeExportFilenamePart(activeMacro.name, 'lote')}.zip`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      setStatusMsg(`Lote completado: ${batchFiles.length} archivos exportados en ZIP.`);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Error procesando el lote.');
    } finally {
      setProgress(null);
      setIsRunning(false);
    }
  };

  return (
    <DraggableFloatingWindow
      isOpen={isOpen}
      zIndexClass="z-[150]"
      maxWidthClass="max-w-3xl"
      extraCardClass="max-h-[90vh] flex flex-col"
      testId="macros-batch-modal"
    >
      {/* Header */}
      <div
        data-floating-drag-handle="true"
        className="flex items-center justify-between px-6 py-4 border-b border-neutral-800 bg-neutral-950/50 cursor-grab active:cursor-grabbing select-none"
      >
        <div className="flex items-center gap-3">
          <GripHorizontal className="w-4 h-4 text-neutral-500 shrink-0" />
          <div className="w-8 h-8 rounded-lg bg-[var(--camaleon-accent)]/15 text-[var(--camaleon-accent)] flex items-center justify-center">
            <Wand2 className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-white">{tr('Macros y Procesamiento por Lotes', 'Macros & Batch Processing')}</h2>
            <p className="text-xs text-neutral-400">
              {tr(
                'Crea secuencias reproducibles y procésalas sobre múltiples archivos en el navegador',
                'Create reusable sequences and process multiple files right in the browser'
              )}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={tr('Cerrar ventana de macros', 'Close macros window')}
          className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-neutral-800 transition cursor-pointer focus-visible:outline-2"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-5 grid grid-cols-1 md:grid-cols-12 gap-4 text-xs text-neutral-200">
        {/* Left: Saved macros list */}
        <div className="md:col-span-4 space-y-3 bg-neutral-950/40 p-3 rounded-xl border border-neutral-800">
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              data-testid="macro-name-input"
              aria-label={tr('Nombre de nueva macro', 'New macro name')}
              placeholder={tr('Nueva macro...', 'New macro...')}
              value={newMacroName}
              onChange={e => setNewMacroName(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter') handleCreateMacro();
              }}
              className="flex-1 min-w-0 px-2.5 py-1.5 bg-neutral-900 border border-neutral-700 rounded-lg text-xs text-white focus:outline-none focus:border-[var(--camaleon-accent)]"
            />
            <button
              type="button"
              data-testid="macro-create-btn"
              onClick={handleCreateMacro}
              aria-label={tr('Crear macro', 'Create macro')}
              className="p-1.5 rounded-lg bg-[var(--camaleon-accent)] text-[var(--camaleon-accent-contrast)] hover:brightness-110 transition cursor-pointer shrink-0"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

          <button
            type="button"
            data-testid="macro-record-toggle"
            onClick={() => setIsRecording(prev => !prev)}
            className={`w-full flex items-center justify-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-medium transition cursor-pointer ${
              isRecording
                ? 'border-red-500/80 bg-red-500/15 text-red-300'
                : 'border-neutral-700 bg-neutral-900 text-neutral-300 hover:border-neutral-600'
            }`}
          >
            {isRecording ? (
              <>
                <Square className="w-3.5 h-3.5 fill-current" />
                <span>{tr('Detener grabación', 'Stop recording')}</span>
              </>
            ) : (
              <>
                <Circle className="w-3.5 h-3.5 text-red-400 fill-red-400" />
                <span>{tr('Grabar pasos', 'Record steps')}</span>
              </>
            )}
          </button>

          <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
            {macros.map(m => {
              const selected = activeMacro?.id === m.id;
              return (
                <div
                  key={m.id}
                  className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border transition ${
                    selected
                      ? 'border-[var(--camaleon-accent)]/70 bg-[var(--camaleon-accent)]/10 text-white'
                      : 'border-neutral-800 bg-neutral-900/60 text-neutral-300 hover:border-neutral-700'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedId(m.id)}
                    className="flex-1 text-left min-w-0 cursor-pointer"
                  >
                    <div className="font-medium truncate">{m.name}</div>
                    <div className="text-[11px] text-neutral-400">
                      {m.steps.length} {m.steps.length === 1 ? tr('paso', 'step') : tr('pasos', 'steps')}
                    </div>
                  </button>
                  <button
                    type="button"
                    aria-label={tr(`Eliminar macro ${m.name}`, `Delete macro ${m.name}`)}
                    onClick={() => handleDeleteMacro(m.id)}
                    className="p-1 text-neutral-500 hover:text-red-400 rounded cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right: Active macro steps + Batch Runner */}
        <div className="md:col-span-8 space-y-4">
          {/* Steps builder */}
          <div className="p-4 rounded-xl bg-neutral-950/40 border border-neutral-800 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-semibold text-white text-xs uppercase tracking-wider truncate">
                {activeMacro ? activeMacro.name : tr('Selecciona o crea una macro', 'Select or create a macro')}
              </h3>
              {activeMacro && onRunMacroOnActiveDocument && (
                <button
                  type="button"
                  disabled={activeMacro.steps.length === 0}
                  onClick={() => void onRunMacroOnActiveDocument(activeMacro.steps, activeMacro.name)}
                  className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-neutral-100 text-[11px] font-medium disabled:opacity-40 cursor-pointer shrink-0"
                >
                  <Play className="w-3 h-3" />
                  <span>{tr('Aplicar al documento', 'Apply to document')}</span>
                </button>
              )}
            </div>

            {activeMacro && (
              <>
                <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                  {activeMacro.steps.length === 0 ? (
                    <div className="text-[11px] text-neutral-500 italic py-2">
                      {tr('Esta macro aún no tiene pasos. Añade uno abajo.', 'This macro has no steps yet. Add one below.')}
                    </div>
                  ) : (
                    activeMacro.steps.map((step, idx) => (
                      <div
                        key={step.id}
                        className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-neutral-900 border border-neutral-800"
                      >
                        <span className="truncate">
                          <span className="text-neutral-500 font-mono mr-2">{idx + 1}.</span>
                          {describeMacroStep(step)}
                        </span>
                        <button
                          type="button"
                          aria-label={tr(`Quitar paso ${idx + 1}`, `Remove step ${idx + 1}`)}
                          onClick={() => handleRemoveStep(step.id)}
                          className="p-1 text-neutral-500 hover:text-red-400 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    ))
                  )}
                </div>

                {/* Add step controls */}
                <div className="pt-2.5 border-t border-neutral-800/80 space-y-2.5">
                  <div>
                    <label className="block text-[11px] text-neutral-400 mb-1">{tr('Acción', 'Action')}</label>
                    <StyledSelect
                      value={stepKind}
                      onChange={v => setStepKind(v as MacroStep['kind'])}
                      options={localizedStepKindOptions}
                    />
                  </div>

                  <div className="flex flex-wrap items-end justify-between gap-2.5">
                    <div className="flex-1 min-w-[220px]">
                      {stepKind === 'resize' && (
                        <div className="grid grid-cols-2 gap-2.5">
                          <div>
                            <label className="block text-[11px] text-neutral-400 mb-1">{tr('Máx W (px)', 'Max W (px)')}</label>
                            <NumberStepper
                              value={maxWidth}
                              min={16}
                              max={8192}
                              step={100}
                              onValueChange={v => setMaxWidth(v)}
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] text-neutral-400 mb-1">{tr('Máx H (px)', 'Max H (px)')}</label>
                            <NumberStepper
                              value={maxHeight}
                              min={16}
                              max={8192}
                              step={100}
                              onValueChange={v => setMaxHeight(v)}
                            />
                          </div>
                        </div>
                      )}

                      {(stepKind === 'brightness' || stepKind === 'contrast') && (
                        <div className="max-w-[200px]">
                          <label className="block text-[11px] text-neutral-400 mb-1">{tr('Intensidad', 'Intensity')}</label>
                          <NumberStepper
                            value={amount}
                            min={-100}
                            max={100}
                            step={5}
                            onValueChange={v => setAmount(v)}
                          />
                        </div>
                      )}

                      {stepKind === 'opacity' && (
                        <div className="max-w-[200px]">
                          <label className="block text-[11px] text-neutral-400 mb-1">{tr('Opacidad (%)', 'Opacity (%)')}</label>
                          <NumberStepper
                            value={opacityPct}
                            min={0}
                            max={100}
                            step={5}
                            onValueChange={v => setOpacityPct(v)}
                          />
                        </div>
                      )}

                      {stepKind === 'watermark-text' && (
                        <div className="grid grid-cols-2 gap-2.5">
                          <div>
                            <label className="block text-[11px] text-neutral-400 mb-1">{tr('Texto', 'Text')}</label>
                            <input
                              type="text"
                              value={watermarkText}
                              onChange={e => setWatermarkText(e.target.value)}
                              className="w-full px-2 py-1.5 bg-neutral-900 border border-neutral-700 rounded-lg text-xs text-white focus:outline-none focus:border-[var(--camaleon-accent)]"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] text-neutral-400 mb-1">{tr('Posición', 'Position')}</label>
                            <StyledSelect
                              value={watermarkPos}
                              onChange={v =>
                                setWatermarkPos(
                                  v as Extract<MacroStep, { kind: 'watermark-text' }>['position']
                                )
                              }
                              options={localizedWatermarkPosOptions}
                            />
                          </div>
                        </div>
                      )}

                      {(stepKind === 'grayscale' || stepKind === 'invert') && (
                        <div className="text-[11px] text-neutral-500 pb-2">
                          {tr('Sin parámetros adicionales.', 'No additional parameters.')}
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      data-testid="macro-add-step-btn"
                      onClick={handleAddStep}
                      className="flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[var(--camaleon-accent)] text-[var(--camaleon-accent-contrast)] font-semibold text-xs hover:brightness-110 transition cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{tr('Añadir paso', 'Add step')}</span>
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Batch processor */}
          <div className="p-4 rounded-xl bg-neutral-950/40 border border-neutral-800 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-white text-xs uppercase tracking-wider">
                {tr('Procesamiento por Lotes (Múltiples archivos)', 'Batch Processing (Multiple files)')}
              </h3>
              <span className="text-[11px] font-mono text-neutral-400">
                {batchFiles.length} {batchFiles.length === 1 ? tr('archivo', 'file') : tr('archivos', 'files')}
              </span>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="image/*"
              className="hidden"
              onChange={e => {
                setBatchFiles(e.target.files ? Array.from(e.target.files) : []);
                e.target.value = '';
              }}
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-neutral-700 bg-neutral-900 hover:bg-neutral-800 text-neutral-200 cursor-pointer whitespace-nowrap"
                >
                  <FolderOpen className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
                  <span>{tr('Elegir imágenes...', 'Choose images...')}</span>
                </button>

                <div className="flex items-center gap-1">
                  {(['webp', 'png', 'jpeg', 'avif'] as const).map(fmt => {
                    const disabled = fmt === 'avif' && avifSupported === false;
                    return (
                      <button
                        key={fmt}
                        type="button"
                        disabled={disabled}
                        onClick={() => setExportFormat(fmt)}
                        title={
                          disabled
                            ? tr('AVIF no soportado en este navegador', 'AVIF not supported in this browser')
                            : tr(`Exportar lote como ${fmt.toUpperCase()}`, `Export batch as ${fmt.toUpperCase()}`)
                        }
                        className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-mono uppercase transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                          exportFormat === fmt
                            ? 'border-[var(--camaleon-accent)] bg-[var(--camaleon-accent)]/15 text-white font-semibold'
                            : 'border-neutral-800 bg-neutral-900 text-neutral-400 hover:border-neutral-700'
                        }`}
                      >
                        {fmt === 'jpeg' ? 'JPG' : fmt}
                      </button>
                    );
                  })}
                </div>
              </div>

              <button
                type="button"
                disabled={!activeMacro || batchFiles.length === 0 || isRunning}
                onClick={() => void handleRunBatch()}
                className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[var(--camaleon-accent)] text-[var(--camaleon-accent-contrast)] font-bold text-xs hover:brightness-110 transition cursor-pointer disabled:opacity-40 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{isRunning ? tr('Procesando...', 'Processing...') : tr('Procesar ZIP', 'Process ZIP')}</span>
              </button>
            </div>

            {progress && (
              <div className="space-y-1">
                <div className="flex justify-between text-[11px] text-neutral-400">
                  <span className="truncate">{progress.file}</span>
                  <span className="font-mono">
                    {progress.current}/{progress.total}
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-neutral-800 overflow-hidden">
                  <div
                    className="h-full bg-[var(--camaleon-accent)] transition-all"
                    style={{ width: `${Math.round((progress.current / progress.total) * 100)}%` }}
                  />
                </div>
              </div>
            )}

            {statusMsg && (
              <div className="text-[11px] text-[var(--camaleon-accent)] bg-[var(--camaleon-accent)]/10 border border-[var(--camaleon-accent)]/30 rounded-lg px-2.5 py-1.5">
                {statusMsg}
              </div>
            )}
          </div>
        </div>
      </div>
    </DraggableFloatingWindow>
  );
};
