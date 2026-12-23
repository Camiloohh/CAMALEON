/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Eye, GripHorizontal, Puzzle, RotateCcw, Sparkles, X } from 'lucide-react';
import { surfaceStore } from '../../engine/SurfaceStore';
import { renderDocumentToSurfaceSmart } from '../../engine/gpuExporter';
import { resolveFilterParams } from '../../plugins/manifest';
import type {
  InstalledPluginRecord,
  PluginFilterContribution,
  PluginParamValue,
} from '../../plugins/types';
import type { DocumentSettings, Layer } from '../../types/editor';
import { RangeSlider } from '../Common/RangeSlider';
import { StyledSelect } from '../Common/StyledSelect';
import { DraggableFloatingWindow } from './DraggableFloatingWindow';
import { useI18n } from '../../i18n/useI18n';

interface PluginFilterModalProps {
  isOpen: boolean;
  plugin?: InstalledPluginRecord;
  filter?: PluginFilterContribution;
  doc: DocumentSettings;
  activeLayer?: Layer;
  onPreviewFilterBuffer: (
    pluginId: string,
    filterId: string,
    rgba: Uint8ClampedArray,
    width: number,
    height: number,
    params: Record<string, PluginParamValue>
  ) => Promise<Uint8ClampedArray>;
  onApply: (
    pluginId: string,
    filterId: string,
    params: Record<string, PluginParamValue>
  ) => Promise<void>;
  onClose: () => void;
}

export const PluginFilterModal: React.FC<PluginFilterModalProps> = ({
  isOpen,
  plugin,
  filter,
  doc,
  activeLayer,
  onPreviewFilterBuffer,
  onApply,
  onClose,
}) => {
  const { tr } = useI18n();
  const [params, setParams] = useState<Record<string, PluginParamValue>>(() =>
    filter ? resolveFilterParams(filter.paramsSchema) : {}
  );
  const [compareOriginal, setCompareOriginal] = useState(false);
  const [isApplying, setIsApplying] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const basePreviewRef = useRef<{
    rgba: Uint8ClampedArray;
    width: number;
    height: number;
  } | null>(null);
  const previewSeqRef = useRef(0);

  const schemaKey = useMemo(
    () => (plugin && filter ? `${plugin.id}:${filter.id}:${activeLayer?.id ?? ''}` : ''),
    [plugin, filter, activeLayer?.id]
  );

  useEffect(() => {
    if (!isOpen || !filter) return;
    setParams(resolveFilterParams(filter.paramsSchema));
    setCompareOriginal(false);
    setPreviewError(null);
    setIsApplying(false);
  }, [isOpen, schemaKey, filter]);

  // Capture a scaled down preview buffer of the active layer for live feedback
  useEffect(() => {
    if (!isOpen || !activeLayer) {
      basePreviewRef.current = null;
      return;
    }

    let cancelled = false;
    const capturePreview = async () => {
      try {
        const maxW = 360;
        const maxH = 210;
        let srcCanvas: HTMLCanvasElement | null = null;

        const sourceId = activeLayer.transformSource?.surfaceId ?? activeLayer.surfaceId;
        if ((activeLayer.type === 'raster' || activeLayer.type === 'smart_object') && sourceId && surfaceStore.has(sourceId)) {
          const surf = surfaceStore.get(sourceId)!;
          const full = surf.readFullRgba();
          const tmp = document.createElement('canvas');
          tmp.width = surf.width;
          tmp.height = surf.height;
          const tctx = tmp.getContext('2d');
          if (tctx) {
            tctx.putImageData(new ImageData(new Uint8ClampedArray(full), surf.width, surf.height), 0, 0);
            srcCanvas = tmp;
          }
        } else {
          const tempSid = `surf_plg_prev_${Date.now()}`;
          const rast = await renderDocumentToSurfaceSmart(
            tempSid,
            doc,
            [
              {
                ...activeLayer,
                visible: true,
                opacity: 1,
                parentId: null,
                blendMode: 'normal',
                mask: undefined,
              },
            ],
            surfaceStore,
            { includeBackground: false }
          );
          const full = rast.readFullRgba();
          surfaceStore.delete(tempSid);
          const tmp = document.createElement('canvas');
          tmp.width = rast.width;
          tmp.height = rast.height;
          const tctx = tmp.getContext('2d');
          if (tctx) {
            tctx.putImageData(new ImageData(new Uint8ClampedArray(full), rast.width, rast.height), 0, 0);
            srcCanvas = tmp;
          }
        }

        if (!srcCanvas || cancelled) return;
        const scale = Math.min(1, maxW / Math.max(1, srcCanvas.width), maxH / Math.max(1, srcCanvas.height));
        const pw = Math.max(1, Math.round(srcCanvas.width * scale));
        const ph = Math.max(1, Math.round(srcCanvas.height * scale));
        const scaled = document.createElement('canvas');
        scaled.width = pw;
        scaled.height = ph;
        const sctx = scaled.getContext('2d');
        if (!sctx) return;
        sctx.drawImage(srcCanvas, 0, 0, pw, ph);
        const imgData = sctx.getImageData(0, 0, pw, ph);
        basePreviewRef.current = {
          rgba: new Uint8ClampedArray(imgData.data),
          width: pw,
          height: ph,
        };

        // Trigger initial draw
        const canvas = previewCanvasRef.current;
        if (canvas) {
          canvas.width = pw;
          canvas.height = ph;
          const cctx = canvas.getContext('2d');
          cctx?.putImageData(imgData, 0, 0);
        }
      } catch {
        basePreviewRef.current = null;
      }
    };

    void capturePreview();
    return () => {
      cancelled = true;
    };
  }, [isOpen, activeLayer, doc]);

  // Run Worker preview when parameters or compare mode change
  useEffect(() => {
    if (!isOpen || !plugin || !filter) return;
    let cancelled = false;
    const seq = ++previewSeqRef.current;

    const timer = window.setTimeout(async () => {
      const base = basePreviewRef.current;
      const canvas = previewCanvasRef.current;
      if (!base || !canvas || cancelled) return;

      canvas.width = base.width;
      canvas.height = base.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      if (compareOriginal) {
        ctx.putImageData(
          new ImageData(new Uint8ClampedArray(base.rgba), base.width, base.height),
          0,
          0
        );
        return;
      }

      try {
        const out = await onPreviewFilterBuffer(
          plugin.id,
          filter.id,
          base.rgba,
          base.width,
          base.height,
          params
        );
        if (cancelled || seq !== previewSeqRef.current) return;
        setPreviewError(null);
        ctx.putImageData(
          new ImageData(new Uint8ClampedArray(out), base.width, base.height),
          0,
          0
        );
      } catch (err) {
        if (!cancelled) {
          setPreviewError(
            err instanceof Error
              ? err.message
              : tr('Error generando vista previa del filtro.', 'Error generating filter preview.')
          );
        }
      }
    }, 55);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [isOpen, plugin, filter, params, compareOriginal, onPreviewFilterBuffer, tr]);

  if (!isOpen || !plugin || !filter) return null;

  const updateParam = (key: string, value: PluginParamValue) => {
    setParams(prev => ({ ...prev, [key]: value }));
  };

  const handleConfirm = async () => {
    setIsApplying(true);
    try {
      await onApply(plugin.id, filter.id, params);
      onClose();
    } finally {
      setIsApplying(false);
    }
  };

  return (
    <DraggableFloatingWindow
      isOpen={isOpen}
      zIndexClass="z-[145]"
      maxWidthClass="max-w-lg"
      testId="plugin-filter-modal"
      ariaModal
    >
      {/* Header */}
      <div
        data-floating-drag-handle="true"
        className="flex items-center justify-between px-5 py-3.5 border-b border-neutral-800 bg-neutral-950/70 cursor-grab active:cursor-grabbing select-none"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <GripHorizontal className="w-4 h-4 text-neutral-500 shrink-0" />
          <div className="w-7 h-7 rounded-lg bg-neutral-900 border border-neutral-700 flex items-center justify-center shrink-0">
            <Puzzle className="w-4 h-4 text-[var(--camaleon-accent)]" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-white truncate">{filter.name}</h2>
            <p className="text-[11px] text-neutral-400 truncate font-mono tabular-nums">
              {plugin.manifest.name} · v{plugin.manifest.version}
              {activeLayer ? ` · ${tr('Capa', 'Layer')}: ${activeLayer.name}` : ''}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={tr('Cerrar diálogo de filtro de plugin', 'Close plugin filter dialog')}
          className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-neutral-800 transition cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Body */}
      <div className="p-4 space-y-3.5 text-xs max-h-[68vh] overflow-y-auto">
        {/* Live Preview Canvas */}
        <div className="rounded-lg border border-neutral-800 bg-neutral-950 p-2.5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-neutral-400">
              {tr('Vista previa en Worker aislado', 'Preview in isolated Worker')}
            </span>
            <button
              type="button"
              onClick={() => setCompareOriginal(v => !v)}
              data-testid="plugin-filter-compare-btn"
              className={`px-2 py-0.5 rounded text-[11px] border inline-flex items-center gap-1 transition cursor-pointer ${
                compareOriginal
                  ? 'bg-[var(--camaleon-accent)]/15 border-[var(--camaleon-accent)] text-[var(--camaleon-accent)] font-medium'
                  : 'bg-neutral-900 border-neutral-800 text-neutral-300 hover:text-white'
              }`}
            >
              <Eye className="w-3 h-3" />
              <span>{compareOriginal ? tr('Viendo original', 'Viewing original') : tr('Comparar original', 'Compare original')}</span>
            </button>
          </div>

          <div
            className="w-full min-h-[140px] max-h-[220px] rounded border border-neutral-800/80 flex items-center justify-center overflow-hidden"
            style={{
              backgroundImage:
                'linear-gradient(45deg, #1b1b1f 25%, transparent 25%), linear-gradient(-45deg, #1b1b1f 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #1b1b1f 75%), linear-gradient(-45deg, transparent 75%, #1b1b1f 75%)',
              backgroundSize: '14px 14px',
              backgroundPosition: '0 0, 0 7px, 7px -7px, -7px 0',
              backgroundColor: '#121215',
            }}
          >
            <canvas
              ref={previewCanvasRef}
              data-testid="plugin-filter-preview-canvas"
              className="max-w-full max-h-[210px] object-contain"
            />
          </div>

          {previewError && (
            <p className="text-[11px] text-red-400">{previewError}</p>
          )}
        </div>

        {/* Declarative Schema Controls */}
        <div className="rounded-lg border border-neutral-800 bg-neutral-950/60 p-3.5 space-y-3">
          <div className="flex items-center justify-between pb-1 border-b border-neutral-800/80">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
              {tr('Parámetros del filtro', 'Filter parameters')}
            </span>
            <button
              type="button"
              onClick={() => setParams(resolveFilterParams(filter.paramsSchema))}
              className="text-[11px] text-neutral-400 hover:text-white inline-flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>{tr('Restablecer', 'Reset')}</span>
            </button>
          </div>

          {filter.paramsSchema.map(field => {
            const val = params[field.key] ?? field.default;

            if (field.type === 'range') {
              const numVal = typeof val === 'number' ? val : field.default;
              return (
                <div key={field.key} className="space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <label
                      htmlFor={`plg-param-${field.key}`}
                      className="text-neutral-200 font-medium"
                    >
                      {field.label}
                    </label>
                    <span className="font-mono tabular-nums text-neutral-300">
                      {numVal}
                      {field.unit ?? ''}
                    </span>
                  </div>
                  <RangeSlider
                    id={`plg-param-${field.key}`}
                    data-testid={`plugin-param-${field.key}`}
                    value={numVal}
                    min={field.min}
                    max={field.max}
                    step={field.step ?? 1}
                    unit={field.unit}
                    aria-label={field.label}
                    onValueChange={v => updateParam(field.key, v)}
                  />
                </div>
              );
            }

            if (field.type === 'select') {
              const strVal = typeof val === 'string' ? val : field.default;
              return (
                <div key={field.key} className="flex items-center justify-between gap-3">
                  <label className="text-[11px] text-neutral-200 font-medium shrink-0">
                    {field.label}
                  </label>
                  <StyledSelect
                    testId={`plugin-param-${field.key}`}
                    ariaLabel={field.label}
                    value={strVal}
                    options={field.options}
                    onChange={next => updateParam(field.key, next)}
                    className="w-48"
                  />
                </div>
              );
            }

            if (field.type === 'color') {
              const hexVal = typeof val === 'string' ? val : field.default;
              return (
                <div key={field.key} className="flex items-center justify-between gap-3">
                  <label
                    htmlFor={`plg-param-${field.key}`}
                    className="text-[11px] text-neutral-200 font-medium"
                  >
                    {field.label}
                  </label>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-mono tabular-nums text-neutral-400 uppercase">
                      {hexVal}
                    </span>
                    <input
                      id={`plg-param-${field.key}`}
                      data-testid={`plugin-param-${field.key}`}
                      type="color"
                      value={hexVal}
                      aria-label={field.label}
                      onChange={e => updateParam(field.key, e.target.value)}
                      className="w-7 h-7 rounded border border-neutral-700 bg-neutral-900 cursor-pointer p-0.5"
                    />
                  </div>
                </div>
              );
            }

            const boolVal = typeof val === 'boolean' ? val : field.default;
            return (
              <label
                key={field.key}
                className="flex items-center justify-between gap-3 py-0.5 cursor-pointer"
              >
                <span className="text-[11px] text-neutral-200 font-medium">{field.label}</span>
                <input
                  type="checkbox"
                  checked={boolVal}
                  data-testid={`plugin-param-${field.key}`}
                  onChange={e => updateParam(field.key, e.target.checked)}
                  className="w-4 h-4 accent-[var(--camaleon-accent)] cursor-pointer"
                />
              </label>
            );
          })}
        </div>
      </div>

      {activeLayer?.type === 'smart_object' && activeLayer.surfaceId && (
        <p className="px-4 py-2 text-xs text-neutral-300">
          {tr('El plugin modifica la imagen fuente y sus copias vinculadas.', 'This plugin edits the source image and its linked copies.')}
        </p>
      )}
      {/* Footer */}
      <div className="flex items-center justify-end gap-2 px-4 py-3 border-t border-neutral-800 bg-neutral-950/80">
        <button
          type="button"
          disabled={isApplying}
          onClick={onClose}
          className="px-3 py-1.5 rounded-md bg-neutral-800 hover:bg-neutral-700 text-neutral-300 text-xs transition cursor-pointer"
        >
          {tr('Cancelar', 'Cancel')}
        </button>
        <button
          type="button"
          disabled={isApplying}
          data-testid="plugin-filter-apply-btn"
          onClick={() => void handleConfirm()}
          className="px-4 py-1.5 rounded-md bg-[var(--camaleon-accent)] hover:brightness-110 text-[var(--camaleon-accent-contrast)] font-semibold text-xs inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>{isApplying ? tr('Aplicando...', 'Applying...') : tr('Aplicar', 'Apply')}</span>
        </button>
      </div>
    </DraggableFloatingWindow>
  );
};
