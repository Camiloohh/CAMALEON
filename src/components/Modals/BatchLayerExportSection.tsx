import React, { useMemo } from 'react';
import { Check, EyeOff, Folder, Layers, Archive, FileDown } from 'lucide-react';
import type { Layer } from '../../types/editor';
import { StyledSelect, type StyledSelectOption } from '../Common/StyledSelect';
import { NumberStepper } from '../Common/NumberStepper';
import { LayerTypeIcon } from '../RightPanel/LayerThumbnail';
import { DEFAULT_FOLDER_COLOR, normalizeFolderColor } from '../../constants/folderColors';
import {
  type BatchDeliveryMode,
  type BatchExportEntry,
  type BatchNamingMode,
  type BatchSelectionSource,
  type BatchVersionStyle,
  type FlattenedLayerNode,
  type FolderHierarchyOption,
} from '../../utils/batchLayerExport';
import { useI18n } from '../../i18n/useI18n';

interface BatchLayerExportSectionProps {
  flattenedNodes: FlattenedLayerNode[];
  folderOptions: FolderHierarchyOption[];
  selectionSource: BatchSelectionSource;
  onChangeSelectionSource: (source: BatchSelectionSource) => void;
  selectedLayerIds: string[];
  onToggleLayerId: (layerId: string) => void;
  onSelectAllLayers: () => void;
  onSelectVisibleLayers: () => void;
  onSelectNoLayers: () => void;
  selectedFolderId: string | null;
  onChangeSelectedFolderId: (folderId: string) => void;
  includeSubfolders: boolean;
  onChangeIncludeSubfolders: (val: boolean) => void;
  onlyVisibleInFolder: boolean;
  onChangeOnlyVisibleInFolder: (val: boolean) => void;
  resolvedLayers: Layer[];
  namingMode: BatchNamingMode;
  onChangeNamingMode: (mode: BatchNamingMode) => void;
  customBaseName: string;
  onChangeCustomBaseName: (val: string) => void;
  versionStyle: BatchVersionStyle;
  onChangeVersionStyle: (style: BatchVersionStyle) => void;
  versionStartNumber: number;
  onChangeVersionStartNumber: (val: number) => void;
  deliveryMode: BatchDeliveryMode;
  onChangeDeliveryMode: (mode: BatchDeliveryMode) => void;
  previewEntries: BatchExportEntry[];
}

export const BatchLayerExportSection: React.FC<BatchLayerExportSectionProps> = ({
  flattenedNodes,
  folderOptions,
  selectionSource,
  onChangeSelectionSource,
  selectedLayerIds,
  onToggleLayerId,
  onSelectAllLayers,
  onSelectVisibleLayers,
  onSelectNoLayers,
  selectedFolderId,
  onChangeSelectedFolderId,
  includeSubfolders,
  onChangeIncludeSubfolders,
  onlyVisibleInFolder,
  onChangeOnlyVisibleInFolder,
  resolvedLayers,
  namingMode,
  onChangeNamingMode,
  customBaseName,
  onChangeCustomBaseName,
  versionStyle,
  onChangeVersionStyle,
  versionStartNumber,
  onChangeVersionStartNumber,
  deliveryMode,
  onChangeDeliveryMode,
  previewEntries,
}) => {
  const { tr } = useI18n();
  const versionStyleOptions = useMemo<StyledSelectOption<BatchVersionStyle>[]>(
    () => [
      { value: 'numeric-2', label: tr('Numérico (_01, _02)', 'Numeric (_01, _02)'), hint: '01' },
      { value: 'numeric-3', label: tr('Numérico 3 dígitos (_001)', 'Numeric 3 digits (_001)'), hint: '001' },
      { value: 'v-1', label: tr('Versión (_v1, _v2)', 'Version (_v1, _v2)'), hint: 'v1' },
      { value: 'v-01', label: tr('Versión 2 dígitos (_v01)', 'Version 2 digits (_v01)'), hint: 'v01' },
    ],
    [tr]
  );
  const selectedIdSet = useMemo(() => new Set(selectedLayerIds), [selectedLayerIds]);
  const exportableCount = useMemo(
    () => flattenedNodes.filter(n => n.exportable).length,
    [flattenedNodes]
  );

  const folderSelectOptions = useMemo<StyledSelectOption<string>[]>(
    () =>
      folderOptions.map(folder => {
        const prefix = folder.depth > 0 ? `${'  '.repeat(folder.depth)}↳ ` : '';
        const count = includeSubfolders
          ? folder.recursiveExportableCount
          : folder.directExportableCount;
        return {
          value: folder.id,
          label: `${prefix}${folder.name}`,
          dotColor: normalizeFolderColor(folder.folderColor) || DEFAULT_FOLDER_COLOR,
          hint: `${count} ${count === 1 ? tr('capa', 'layer') : tr('capas', 'layers')}`,
        };
      }),
    [folderOptions, includeSubfolders, tr]
  );

  const hasSubfoldersInsideSelected = useMemo(() => {
    if (!selectedFolderId) return false;
    return flattenedNodes.some(
      n => n.layer.type === 'group' && n.parentFolderId === selectedFolderId
    );
  }, [flattenedNodes, selectedFolderId]);

  const resolvedPreviewRows = useMemo(() => {
    return resolvedLayers.map(layer => {
      const node = flattenedNodes.find(n => n.layer.id === layer.id);
      return {
        layer,
        folderLabel: node && node.folderPath.length > 0 ? node.folderPath.join(' / ') : null,
      };
    });
  }, [resolvedLayers, flattenedNodes]);

  return (
    <div
      data-testid="batch-layer-export-section"
      className="bg-neutral-950/45 p-3.5 rounded-lg border border-neutral-800 space-y-3"
    >
      {/* Origen de capas: Selección manual vs Carpeta única */}
      <div>
        <div className="flex items-center justify-between mb-1.5">
          <span className="text-xs font-semibold text-neutral-200 flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
            <span>{tr('Origen de Capas', 'Layer Source')}</span>
          </span>
          <span className="text-[11px] text-neutral-400 tabular-nums">
            {resolvedLayers.length}{' '}
            {resolvedLayers.length === 1
              ? tr('capa seleccionada', 'layer selected')
              : tr('capas seleccionadas', 'layers selected')}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            data-testid="batch-source-layers"
            onClick={() => onChangeSelectionSource('selected-layers')}
            className={`flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md border text-[11px] transition cursor-pointer ${
              selectionSource === 'selected-layers'
                ? 'border-[var(--camaleon-accent)] bg-[var(--camaleon-accent)]/12 text-white font-semibold'
                : 'border-neutral-800 bg-neutral-900/90 text-neutral-400 hover:border-neutral-700 hover:text-neutral-200'
            }`}
          >
            <Layers className="w-3.5 h-3.5 shrink-0" />
            <span>{tr('Seleccionar capas', 'Select layers')}</span>
          </button>

          <button
            type="button"
            data-testid="batch-source-folder"
            onClick={() => onChangeSelectionSource('folder')}
            className={`flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md border text-[11px] transition cursor-pointer ${
              selectionSource === 'folder'
                ? 'border-[var(--camaleon-accent)] bg-[var(--camaleon-accent)]/12 text-white font-semibold'
                : 'border-neutral-800 bg-neutral-900/90 text-neutral-400 hover:border-neutral-700 hover:text-neutral-200'
            }`}
          >
            <Folder className="w-3.5 h-3.5 shrink-0" />
            <span>{tr('Solo una carpeta', 'Single folder')}</span>
          </button>
        </div>
      </div>

      {/* Checklist de capas individuales */}
      {selectionSource === 'selected-layers' && (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-neutral-400">
              {tr('Elige qué capas exportar como archivos separados', 'Choose which layers to export as separate files')}
            </span>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                data-testid="batch-select-all"
                onClick={onSelectAllLayers}
                disabled={exportableCount === 0}
                className="px-2 py-0.5 rounded border border-neutral-800 bg-neutral-900 text-[11px] text-neutral-300 hover:text-white hover:border-neutral-600 transition cursor-pointer disabled:opacity-40"
              >
                {tr('Todas', 'All')}
              </button>
              <button
                type="button"
                data-testid="batch-select-visible"
                onClick={onSelectVisibleLayers}
                disabled={exportableCount === 0}
                className="px-2 py-0.5 rounded border border-neutral-800 bg-neutral-900 text-[11px] text-neutral-300 hover:text-white hover:border-neutral-600 transition cursor-pointer disabled:opacity-40"
              >
                {tr('Visibles', 'Visible')}
              </button>
              <button
                type="button"
                data-testid="batch-select-none"
                onClick={onSelectNoLayers}
                disabled={selectedLayerIds.length === 0}
                className="px-2 py-0.5 rounded border border-neutral-800 bg-neutral-900 text-[11px] text-neutral-300 hover:text-white hover:border-neutral-600 transition cursor-pointer disabled:opacity-40"
              >
                {tr('Ninguna', 'None')}
              </button>
            </div>
          </div>

          <div
            role="group"
            aria-label={tr('Lista de capas para exportar', 'List of layers to export')}
            className="max-h-[188px] overflow-y-auto rounded-md border border-neutral-800/90 bg-neutral-900/65 p-1.5 space-y-0.5"
          >
            {exportableCount === 0 ? (
              <p className="py-5 text-center text-[11px] text-neutral-500">
                {tr('No hay capas con contenido visual exportable en este documento.', 'No layers with exportable visual content in this document.')}
              </p>
            ) : (
              flattenedNodes.map(node => {
                const { layer, depth, exportable } = node;
                if (layer.type === 'group') {
                  return (
                    <div
                      key={layer.id}
                      style={{ paddingLeft: `${8 + depth * 14}px` }}
                      className="flex items-center gap-1.5 py-1 pr-2 text-[11px] font-medium text-neutral-400 select-none"
                    >
                      <LayerTypeIcon layer={layer} />
                      <span className="truncate">{layer.name}</span>
                    </div>
                  );
                }
                if (!exportable) return null;

                const isChecked = selectedIdSet.has(layer.id);
                return (
                  <button
                    key={layer.id}
                    type="button"
                    role="checkbox"
                    aria-checked={isChecked}
                    aria-label={tr(`Incluir capa ${layer.name}`, `Include layer ${layer.name}`)}
                    data-testid={`batch-layer-item-${layer.id}`}
                    onClick={() => onToggleLayerId(layer.id)}
                    style={{ paddingLeft: `${8 + depth * 14}px` }}
                    className={`w-full flex items-center justify-between gap-2 py-1.5 pr-2.5 rounded-md border text-left transition cursor-pointer ${
                      isChecked
                        ? 'bg-[var(--camaleon-accent)]/10 border-[var(--camaleon-accent)]/35 text-white'
                        : 'bg-transparent border-transparent text-neutral-300 hover:bg-neutral-800/70'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span
                        className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 transition ${
                          isChecked
                            ? 'bg-[var(--camaleon-accent)] border-[var(--camaleon-accent)] text-[var(--camaleon-accent-contrast)]'
                            : 'bg-neutral-950 border-neutral-700'
                        }`}
                      >
                        {isChecked && <Check className="w-3 h-3 stroke-[2.5]" />}
                      </span>

                      <span className="w-5 h-5 rounded-sm border border-neutral-700/80 bg-neutral-950 overflow-hidden flex items-center justify-center shrink-0">
                        {layer.thumbnailUrl ? (
                          <img
                            src={layer.thumbnailUrl}
                            alt=""
                            className="w-full h-full object-contain"
                          />
                        ) : (
                          <LayerTypeIcon layer={layer} />
                        )}
                      </span>

                      <span className="text-[11px] font-medium truncate">{layer.name}</span>
                    </span>

                    <span className="flex items-center gap-1.5 shrink-0">
                      {!layer.visible && (
                        <span title={tr('Capa oculta en el lienzo', 'Layer hidden on canvas')} className="text-neutral-500">
                          <EyeOff className="w-3 h-3" />
                        </span>
                      )}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* Selector de carpeta única */}
      {selectionSource === 'folder' && (
        <div className="space-y-2">
          {folderOptions.length === 0 ? (
            <div className="rounded-md border border-neutral-800/90 bg-neutral-900/50 p-3 text-center text-[11px] text-neutral-400">
              {tr('No hay carpetas en este documento. Crea una carpeta en el panel de Capas o usa ', 'No folders in this document. Create a folder in the Layers panel or use ')}
              <span className="text-neutral-200 font-medium">{tr('Seleccionar capas', 'Select layers')}</span>.
            </div>
          ) : (
            <>
              <div>
                <label className="block text-[11px] text-neutral-400 mb-1">
                  {tr('Carpeta a exportar', 'Folder to export')}
                </label>
                <StyledSelect
                  value={selectedFolderId || ''}
                  options={folderSelectOptions}
                  onChange={onChangeSelectedFolderId}
                  ariaLabel={tr('Carpeta a exportar', 'Folder to export')}
                  testId="export-batch-folder-select"
                  className="w-full"
                  placeholder={tr('Seleccionar carpeta...', 'Select folder...')}
                />
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
                <label className="flex items-center gap-2 cursor-pointer text-[11px] text-neutral-300">
                  <input
                    type="checkbox"
                    checked={onlyVisibleInFolder}
                    onChange={e => onChangeOnlyVisibleInFolder(e.target.checked)}
                    data-testid="batch-folder-only-visible"
                    className="rounded accent-[var(--camaleon-accent)]"
                  />
                  <span>{tr('Solo capas visibles', 'Visible layers only')}</span>
                </label>

                {hasSubfoldersInsideSelected && (
                  <label className="flex items-center gap-2 cursor-pointer text-[11px] text-neutral-300">
                    <input
                      type="checkbox"
                      checked={includeSubfolders}
                      onChange={e => onChangeIncludeSubfolders(e.target.checked)}
                      data-testid="batch-folder-include-subfolders"
                      className="rounded accent-[var(--camaleon-accent)]"
                    />
                    <span>{tr('Incluir subcarpetas', 'Include subfolders')}</span>
                  </label>
                )}
              </div>

              <div className="max-h-[132px] overflow-y-auto rounded-md border border-neutral-800/90 bg-neutral-900/65 p-1.5 space-y-0.5">
                {resolvedPreviewRows.length === 0 ? (
                  <p className="py-3 text-center text-[11px] text-neutral-500">
                    {tr('Esta carpeta no contiene capas exportables con los filtros actuales.', 'This folder has no exportable layers matching the current filters.')}
                  </p>
                ) : (
                  resolvedPreviewRows.map(({ layer, folderLabel }) => (
                    <div
                      key={layer.id}
                      className="flex items-center justify-between gap-2 px-2 py-1 rounded text-[11px] text-neutral-200 bg-neutral-950/50"
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <span className="w-4 h-4 rounded-sm border border-neutral-700/80 bg-neutral-950 overflow-hidden flex items-center justify-center shrink-0">
                          {layer.thumbnailUrl ? (
                            <img
                              src={layer.thumbnailUrl}
                              alt=""
                              className="w-full h-full object-contain"
                            />
                          ) : (
                            <LayerTypeIcon layer={layer} />
                          )}
                        </span>
                        <span className="truncate font-medium">{layer.name}</span>
                      </span>
                      <span className="flex items-center gap-1.5 shrink-0 text-neutral-500">
                        {folderLabel && includeSubfolders && (
                          <span className="truncate max-w-[120px]">{folderLabel}</span>
                        )}
                        {!layer.visible && <EyeOff className="w-3 h-3" />}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* Nomenclatura y versionado */}
      <div className="pt-2.5 border-t border-neutral-800/80 space-y-2.5">
        <div>
          <label className="block text-[11px] font-medium text-neutral-300 mb-1.5">
            {tr('Nombre de los Archivos', 'File Naming')}
          </label>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              data-testid="batch-naming-layer"
              onClick={() => onChangeNamingMode('layer-name')}
              className={`px-2.5 py-1.5 rounded-md border text-[11px] transition cursor-pointer ${
                namingMode === 'layer-name'
                  ? 'border-[var(--camaleon-accent)] bg-[var(--camaleon-accent)]/12 text-white font-semibold'
                  : 'border-neutral-800 bg-neutral-900/90 text-neutral-400 hover:border-neutral-700 hover:text-neutral-200'
              }`}
            >
              {tr('Nombre de cada capa', 'Layer name')}
            </button>
            <button
              type="button"
              data-testid="batch-naming-custom"
              onClick={() => onChangeNamingMode('custom-versioned')}
              className={`px-2.5 py-1.5 rounded-md border text-[11px] transition cursor-pointer ${
                namingMode === 'custom-versioned'
                  ? 'border-[var(--camaleon-accent)] bg-[var(--camaleon-accent)]/12 text-white font-semibold'
                  : 'border-neutral-800 bg-neutral-900/90 text-neutral-400 hover:border-neutral-700 hover:text-neutral-200'
              }`}
            >
              {tr('Personalizado (versionado)', 'Custom (versioned)')}
            </button>
          </div>
        </div>

        {namingMode === 'custom-versioned' && (
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
            <div className="sm:col-span-5">
              <label className="block text-[11px] text-neutral-400 mb-1">{tr('Nombre base', 'Base name')}</label>
              <input
                type="text"
                value={customBaseName}
                onChange={e => onChangeCustomBaseName(e.target.value)}
                placeholder={tr('Ej. sprite_personaje', 'e.g. character_sprite')}
                data-testid="batch-custom-base-name"
                className="w-full h-7 px-2.5 bg-neutral-900 border border-neutral-700 rounded-md text-xs text-white focus:outline-none focus:border-[var(--camaleon-accent)]"
              />
            </div>

            <div className="sm:col-span-5">
              <label className="block text-[11px] text-neutral-400 mb-1">{tr('Versionado', 'Versioning')}</label>
              <StyledSelect
                value={versionStyle}
                options={versionStyleOptions}
                onChange={onChangeVersionStyle}
                ariaLabel={tr('Formato de versionado', 'Versioning format')}
                testId="export-batch-version-style"
                className="w-full"
              />
            </div>

            <div className="sm:col-span-3">
              <label className="block text-[11px] text-neutral-400 mb-1">{tr('Inicio', 'Start')}</label>
              <NumberStepper
                size="sm"
                min={0}
                max={9999}
                value={versionStartNumber}
                onChange={e => {
                  const val = parseInt(e.target.value, 10);
                  onChangeVersionStartNumber(Number.isFinite(val) ? Math.max(0, Math.min(9999, val)) : 1);
                }}
                ariaLabel={tr('Número inicial de versión', 'Starting version number')}
                dataTestId="batch-version-start"
                className="w-full"
              />
            </div>
          </div>
        )}

        {/* Entrega: archivos individuales o paquete ZIP */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
          <span className="text-[11px] text-neutral-400">{tr('Entrega', 'Delivery')}</span>
          <div className="inline-flex items-center gap-1 p-0.5 rounded-md bg-neutral-900 border border-neutral-800">
            <button
              type="button"
              data-testid="batch-delivery-individual"
              onClick={() => onChangeDeliveryMode('individual-files')}
              className={`flex items-center gap-1 px-2 py-1 rounded text-[11px] transition cursor-pointer ${
                deliveryMode === 'individual-files'
                  ? 'bg-neutral-800 text-white font-medium'
                  : 'text-neutral-400 hover:text-neutral-200'
              }`}
            >
              <FileDown className="w-3 h-3" />
              <span>{tr('Archivos individuales', 'Individual files')}</span>
            </button>
            <button
              type="button"
              data-testid="batch-delivery-zip"
              onClick={() => onChangeDeliveryMode('zip')}
              className={`flex items-center gap-1 px-2 py-1 rounded text-[11px] transition cursor-pointer ${
                deliveryMode === 'zip'
                  ? 'bg-neutral-800 text-white font-medium'
                  : 'text-neutral-400 hover:text-neutral-200'
              }`}
            >
              <Archive className="w-3 h-3" />
              <span>{tr('Paquete .zip', '.zip package')}</span>
            </button>
          </div>
        </div>

        {/* Vista previa de nombres resultantes */}
        {previewEntries.length > 0 && (
          <div
            data-testid="batch-filename-preview"
            className="rounded-md bg-neutral-900/70 border border-neutral-800/80 px-2.5 py-2 space-y-1"
          >
            <div className="flex items-center justify-between text-[11px] text-neutral-400">
              <span>{tr('Vista previa de salida', 'Output preview')}</span>
              <span className="font-mono tabular-nums">{previewEntries.length} {tr('archivos', 'files')}</span>
            </div>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono text-neutral-200">
              {previewEntries.slice(0, 3).map((entry, i) => (
                <span key={entry.layer.id} className="truncate max-w-[180px]">
                  {entry.filename}
                  {i < Math.min(3, previewEntries.length) - 1 && (
                    <span className="text-neutral-600 ml-1">·</span>
                  )}
                </span>
              ))}
              {previewEntries.length > 3 && (
                <span className="text-neutral-500">+{previewEntries.length - 3} {tr('más', 'more')}</span>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
