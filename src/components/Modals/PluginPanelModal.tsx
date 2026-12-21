/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import { Check, Copy, GripHorizontal, LayoutPanelLeft, Play, X } from 'lucide-react';
import { resolveFilterParams } from '../../plugins/manifest';
import type {
  InstalledPluginRecord,
  PluginPanelContribution,
  PluginPanelUiBlock,
  PluginParamValue,
} from '../../plugins/types';
import { RangeSlider } from '../Common/RangeSlider';
import { StyledSelect } from '../Common/StyledSelect';
import { DraggableFloatingWindow } from './DraggableFloatingWindow';
import { useI18n } from '../../i18n/useI18n';

interface PluginPanelModalProps {
  isOpen: boolean;
  plugin?: InstalledPluginRecord;
  panel?: PluginPanelContribution;
  activeLayerName?: string;
  onExecuteAction: (
    pluginId: string,
    panelId: string,
    actionId: string,
    params: Record<string, PluginParamValue>
  ) => Promise<PluginPanelUiBlock[]>;
  onClose: () => void;
}

export const PluginPanelModal: React.FC<PluginPanelModalProps> = ({
  isOpen,
  plugin,
  panel,
  activeLayerName,
  onExecuteAction,
  onClose,
}) => {
  const { tr } = useI18n();
  const [params, setParams] = useState<Record<string, PluginParamValue>>(() =>
    panel ? resolveFilterParams(panel.paramsSchema) : {}
  );
  const [blocks, setBlocks] = useState<PluginPanelUiBlock[]>([]);
  const [isRunning, setIsRunning] = useState(false);
  const [runningActionId, setRunningActionId] = useState<string | null>(null);
  const [runError, setRunError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const schemaKey = useMemo(
    () => (plugin && panel ? `${plugin.id}:${panel.id}` : ''),
    [plugin, panel]
  );

  useEffect(() => {
    if (!isOpen || !panel) return;
    setParams(resolveFilterParams(panel.paramsSchema));
    setBlocks([]);
    setRunError(null);
    setIsRunning(false);
    setRunningActionId(null);
    setCopiedKey(null);
  }, [isOpen, schemaKey, panel]);

  if (!isOpen || !plugin || !panel) return null;

  const metricBlocks = blocks.filter(
    (b): b is Extract<PluginPanelUiBlock, { type: 'metric' }> => b.type === 'metric'
  );
  const otherBlocks = blocks.filter(b => b.type !== 'metric');

  const handleCopyText = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey(curr => (curr === key ? null : curr));
      }, 1500);
    } catch {
      // Clipboard unavailable in restricted context
    }
  };

  const handleRunAction = async (actionId: string) => {
    setIsRunning(true);
    setRunningActionId(actionId);
    setRunError(null);
    try {
      const nextBlocks = await onExecuteAction(plugin.id, panel.id, actionId, params);
      setBlocks(nextBlocks);
    } catch (err) {
      setRunError(
        err instanceof Error
          ? err.message
          : tr('Error ejecutando la acción del panel.', 'Error running panel action.')
      );
    } finally {
      setIsRunning(false);
      setRunningActionId(null);
    }
  };

  return (
    <DraggableFloatingWindow
      isOpen={isOpen}
      zIndexClass="z-[145]"
      maxWidthClass="max-w-lg"
      testId="plugin-panel-modal"
      ariaModal
    >
      {/* Header */}
      <div
        data-floating-drag-handle="true"
        className="flex items-center justify-between px-5 py-3.5 border-b border-neutral-800 bg-neutral-950/70 cursor-grab active:cursor-grabbing select-none"
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-neutral-900 border border-neutral-700 flex items-center justify-center shrink-0">
            <LayoutPanelLeft className="w-4 h-4 text-[var(--camaleon-accent)]" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <GripHorizontal className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
              <h2 className="text-sm font-semibold text-white truncate">{panel.name}</h2>
            </div>
            <p className="text-[11px] text-neutral-400 truncate font-mono tabular-nums">
              {plugin.manifest.name} · v{plugin.manifest.version}
              {activeLayerName ? ` · ${tr('Capa', 'Layer')}: ${activeLayerName}` : ''}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          data-testid="plugin-panel-close-btn"
          aria-label={tr('Cerrar panel de plugin', 'Close plugin panel')}
          className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-neutral-800 transition cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Body */}
      <div className="p-5 space-y-4 max-h-[68vh] overflow-y-auto text-xs">
        {panel.description && (
          <p className="text-[11px] text-neutral-400 leading-relaxed">{panel.description}</p>
        )}

        {/* Controls declared in paramsSchema */}
        {panel.paramsSchema.length > 0 && (
          <div className="space-y-3 rounded-lg border border-neutral-800 bg-neutral-950/60 p-3.5">
            {panel.paramsSchema.map(field => {
              const val = params[field.key];
              if (field.type === 'range') {
                const numVal = typeof val === 'number' ? val : field.default;
                return (
                  <div key={field.key} className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <label
                        htmlFor={`plg-panel-param-${field.key}`}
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
                      id={`plg-panel-param-${field.key}`}
                      data-testid={`plugin-panel-param-${field.key}`}
                      value={numVal}
                      min={field.min}
                      max={field.max}
                      step={field.step ?? 1}
                      unit={field.unit}
                      aria-label={field.label}
                      onValueChange={next => setParams(prev => ({ ...prev, [field.key]: next }))}
                    />
                  </div>
                );
              }
              if (field.type === 'select') {
                const strVal = typeof val === 'string' ? val : field.default;
                return (
                  <div key={field.key} className="space-y-1">
                    <label className="block text-[11px] font-medium text-neutral-300">
                      {field.label}
                    </label>
                    <StyledSelect
                      testId={`plugin-panel-param-${field.key}`}
                      ariaLabel={field.label}
                      value={strVal}
                      options={field.options}
                      onChange={next => setParams(prev => ({ ...prev, [field.key]: next }))}
                      className="w-full"
                    />
                  </div>
                );
              }
              if (field.type === 'color') {
                const hexVal = typeof val === 'string' ? val : field.default;
                return (
                  <div key={field.key} className="flex items-center justify-between gap-3">
                    <span className="text-[11px] font-medium text-neutral-300">{field.label}</span>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={hexVal}
                        onChange={e => setParams(prev => ({ ...prev, [field.key]: e.target.value }))}
                        className="w-7 h-7 rounded border border-neutral-700 bg-neutral-900 cursor-pointer"
                      />
                      <span className="text-[11px] font-mono text-neutral-400 uppercase tabular-nums">
                        {hexVal}
                      </span>
                    </div>
                  </div>
                );
              }
              if (field.type === 'toggle') {
                const boolVal = typeof val === 'boolean' ? val : field.default;
                return (
                  <label
                    key={field.key}
                    className="flex items-center justify-between gap-2 cursor-pointer py-0.5"
                  >
                    <span className="text-[11px] font-medium text-neutral-300">{field.label}</span>
                    <input
                      type="checkbox"
                      checked={boolVal}
                      onChange={e =>
                        setParams(prev => ({ ...prev, [field.key]: e.target.checked }))
                      }
                      className="accent-[var(--camaleon-accent)] cursor-pointer"
                    />
                  </label>
                );
              }
              return null;
            })}
          </div>
        )}

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center gap-2">
          {panel.actions.map((action, idx) => {
            const isPrimary = action.variant === 'primary' || (!action.variant && idx === 0);
            const activeThis = isRunning && runningActionId === action.id;
            return (
              <button
                key={action.id}
                type="button"
                disabled={isRunning}
                data-testid={`plugin-panel-action-${action.id}`}
                onClick={() => void handleRunAction(action.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50 ${
                  isPrimary
                    ? 'bg-[var(--camaleon-accent)] hover:brightness-110 text-[var(--camaleon-accent-contrast)] font-semibold'
                    : 'bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-neutral-100'
                }`}
              >
                <Play className="w-3.5 h-3.5" />
                <span>{activeThis ? tr('Ejecutando...', 'Running...') : action.label}</span>
              </button>
            );
          })}
        </div>

        {runError && (
          <div
            role="alert"
            data-testid="plugin-panel-error"
            className="rounded-md bg-red-950/40 border border-red-700/50 p-2.5 text-[11px] text-red-200"
          >
            {runError}
          </div>
        )}

        {/* Output Blocks */}
        {blocks.length === 0 ? (
          <div className="rounded-lg border border-neutral-800/80 bg-neutral-950/40 p-4 text-center text-[11px] text-neutral-400">
            {tr(
              'Ejecuta una acción arriba para inspeccionar resultados o aplicar cambios en el lienzo.',
              'Run an action above to inspect results or apply changes to the canvas.'
            )}
          </div>
        ) : (
          <div className="space-y-3" data-testid="plugin-panel-output">
            {metricBlocks.length > 0 && (
              <div className="grid grid-cols-2 gap-2">
                {metricBlocks.map((m, idx) => (
                  <div
                    key={`metric-${idx}`}
                    className="rounded-md border border-neutral-800 bg-neutral-950/80 px-3 py-2"
                  >
                    <p className="text-[11px] text-neutral-400 truncate">{m.label}</p>
                    <p className="text-sm font-semibold text-white font-mono tabular-nums mt-0.5 truncate">
                      {m.value}
                    </p>
                  </div>
                ))}
              </div>
            )}

            {otherBlocks.map((block, idx) => {
              if (block.type === 'text') {
                return (
                  <div
                    key={`text-${idx}`}
                    className="rounded-md border border-neutral-800 bg-neutral-950/70 p-3 space-y-1"
                  >
                    {block.title && (
                      <h3 className="text-[11px] font-semibold text-neutral-200">{block.title}</h3>
                    )}
                    <p className="text-[11px] text-neutral-300 whitespace-pre-wrap leading-relaxed">
                      {block.body}
                    </p>
                  </div>
                );
              }

              if (block.type === 'swatches') {
                return (
                  <div
                    key={`swatches-${idx}`}
                    data-testid="plugin-panel-swatches"
                    className="rounded-md border border-neutral-800 bg-neutral-950/70 p-3 space-y-2"
                  >
                    {block.title && (
                      <h3 className="text-[11px] font-semibold text-neutral-200">{block.title}</h3>
                    )}
                    <div className="grid grid-cols-4 sm:grid-cols-5 gap-2">
                      {block.colors.map((c, cIdx) => {
                        const copyId = `sw-${idx}-${cIdx}`;
                        return (
                          <button
                            key={copyId}
                            type="button"
                            onClick={() => void handleCopyText(c.hex.toUpperCase(), copyId)}
                            title={tr(`Copiar ${c.hex.toUpperCase()}`, `Copy ${c.hex.toUpperCase()}`)}
                            className="group rounded border border-neutral-800 hover:border-neutral-600 bg-neutral-900 p-1.5 text-left transition cursor-pointer"
                          >
                            <div
                              className="w-full h-8 rounded-sm border border-white/10"
                              style={{ backgroundColor: c.hex }}
                            />
                            <div className="mt-1 flex items-center justify-between gap-1">
                              <span className="text-[10px] font-mono text-neutral-200 uppercase tabular-nums">
                                {copiedKey === copyId ? tr('Copiado', 'Copied') : c.hex}
                              </span>
                            </div>
                            {c.label && (
                              <span className="block text-[10px] text-neutral-500 tabular-nums truncate">
                                {c.label}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              }

              if (block.type === 'code') {
                const copyId = `code-${idx}`;
                return (
                  <div
                    key={copyId}
                    className="rounded-md border border-neutral-800 bg-neutral-950/80 overflow-hidden"
                  >
                    <div className="flex items-center justify-between px-3 py-1.5 border-b border-neutral-800 bg-neutral-900/60">
                      <span className="text-[11px] font-medium text-neutral-300">
                        {block.title || tr('Salida', 'Output')}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleCopyText(block.content, copyId)}
                        className="text-[11px] text-neutral-400 hover:text-white inline-flex items-center gap-1 cursor-pointer"
                      >
                        {copiedKey === copyId ? (
                          <>
                            <Check className="w-3 h-3 text-[var(--camaleon-accent)]" />
                            <span>{tr('Copiado', 'Copied')}</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            <span>{tr('Copiar', 'Copy')}</span>
                          </>
                        )}
                      </button>
                    </div>
                    <pre className="p-3 text-[11px] font-mono text-neutral-200 overflow-x-auto leading-relaxed">
                      {block.content}
                    </pre>
                  </div>
                );
              }

              return null;
            })}
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="flex items-center justify-end px-5 py-3 border-t border-neutral-800 bg-neutral-950/80">
        <button
          type="button"
          onClick={onClose}
          className="px-3 py-1.5 rounded-md bg-neutral-800 hover:bg-neutral-700 text-neutral-200 text-xs font-medium transition cursor-pointer"
        >
          {tr('Cerrar', 'Close')}
        </button>
      </div>
    </DraggableFloatingWindow>
  );
};
