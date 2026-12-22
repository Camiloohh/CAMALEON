import React, { useState, useEffect, useRef } from 'react';
import { Box, GripHorizontal, ImagePlus, Layers, Sparkles, X } from 'lucide-react';
import { DraggableFloatingWindow } from './DraggableFloatingWindow';
import { Layer, VectorObject } from '../../types/editor';
import { NumberStepper } from '../Common/NumberStepper';
import { useI18n } from '../../i18n/useI18n';

interface SmartObjectContentModalProps {
  isOpen: boolean;
  layer: Layer | undefined;
  onClose: () => void;
  onSave: (
    layerId: string,
    updates: {
      name?: string;
      objects?: VectorObject[];
      newImageDataUrl?: string;
      newImageWidth?: number;
      newImageHeight?: number;
    }
  ) => Promise<void> | void;
}

export const SmartObjectContentModal: React.FC<SmartObjectContentModalProps> = ({
  isOpen,
  layer,
  onClose,
  onSave,
}) => {
  const { tr } = useI18n();
  const [name, setName] = useState('');
  const [objects, setObjects] = useState<VectorObject[]>([]);
  const [pendingImage, setPendingImage] = useState<{
    dataUrl: string;
    width: number;
    height: number;
    fileName: string;
  } | null>(null);
  const [flipX, setFlipX] = useState(false);
  const [flipY, setFlipY] = useState(false);
  const [error, setError] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const openedLayerIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isOpen || !layer) {
      openedLayerIdRef.current = null;
      return;
    }
    if (openedLayerIdRef.current !== layer.id) {
      openedLayerIdRef.current = layer.id;
      setName(layer.name);
      const sourceObjs = layer.objects || layer.smartObjectData?.originalObjects || [];
      setObjects(JSON.parse(JSON.stringify(sourceObjs)));
      setFlipX(false);
      setFlipY(false);
      setError(false);
      setPendingImage(null);
      setIsSaving(false);
    }
  }, [isOpen, layer]);

  if (!isOpen || !layer) return null;

  const originalType = layer.smartObjectData?.originalType || 'raster';
  const filterCount = layer.smartFilters?.length || 0;

  const handleImageFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) return;
      const img = new Image();
      img.onload = () => {
        setFlipX(false);
        setFlipY(false);
        setError(false);
        setPendingImage({
          dataUrl,
          width: Math.max(1, img.naturalWidth || img.width || 100),
          height: Math.max(1, img.naturalHeight || img.height || 100),
          fileName: file.name,
        });
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleUpdateVectorItem = (id: string, patch: Partial<VectorObject>) => {
    setObjects(prev => prev.map(obj => (obj.id === id ? { ...obj, ...patch } : obj)));
  };

  const source = pendingImage?.dataUrl || layer.smartObjectData?.originalImageDataUrl;
  const sx = flipX ? -1 : 1;
  const sy = flipY ? -1 : 1;
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setError(false);
    try {
      let image = pendingImage;
      if (source && (flipX || flipY)) {
        const img = new Image();
        img.src = source;
        await img.decode();
        const width = img.naturalWidth;
        const height = img.naturalHeight;
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Canvas unavailable');
        ctx.setTransform(sx, 0, 0, sy, flipX ? width : 0, flipY ? height : 0);
        ctx.drawImage(img, 0, 0);
        const dataUrl = canvas.toDataURL('image/png');
        if (dataUrl === 'data:,') throw new Error('Image too large');
        image = { dataUrl, width, height, fileName: layer.name };
      }
      await onSave(layer.id, {
        name: name.trim() || layer.name,
        ...(objects.length > 0 ? { objects } : {}),
        ...(image ? {
          newImageDataUrl: image.dataUrl, newImageWidth: image.width, newImageHeight: image.height,
        } : {}),
      });
      onClose();
    } catch {
      setError(true);
    } finally {
      setIsSaving(false);
    }
  };

  const previewImgUrl =
    pendingImage?.dataUrl ||
    layer.smartObjectData?.originalImageDataUrl ||
    layer.thumbnailUrl ||
    layer.imageDataUrl;

  return (
    <DraggableFloatingWindow
      isOpen={isOpen}
      zIndexClass="z-[135]"
      maxWidthClass="max-w-lg"
      testId="smart-object-content-modal"
      ariaModal
    >
      <div
        data-floating-drag-handle="true"
        className="flex items-center justify-between px-5 py-3.5 border-b border-neutral-800 bg-neutral-950/60 cursor-grab active:cursor-grabbing select-none"
      >
        <div className="flex items-center gap-2.5">
          <GripHorizontal className="w-4 h-4 text-neutral-500 shrink-0" />
          <div className="w-7 h-7 rounded-lg bg-purple-600/20 text-purple-300 flex items-center justify-center border border-purple-500/40">
            <Box className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-white">{tr('Contenido del Objeto Inteligente', 'Smart Object Content')}</h2>
            <p className="text-[11px] text-neutral-400">
              {tr('Tipo original:', 'Original type:')} <span className="font-mono text-purple-300">{originalType}</span>
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={tr('Cerrar editor de Objeto Inteligente', 'Close Smart Object editor')}
          className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-neutral-800 transition"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <form onSubmit={e => void handleSubmit(e)} className="p-5 space-y-4 text-xs max-h-[75vh] overflow-y-auto">
        {filterCount > 0 && (
          <div className="flex items-center gap-2 p-2.5 rounded-lg bg-purple-950/40 border border-purple-700/40 text-purple-200 text-[11px]">
            <Sparkles className="w-4 h-4 text-[var(--camaleon-accent)] shrink-0" />
            <span>
              {tr(
                `Este objeto tiene ${filterCount} ${filterCount === 1 ? 'filtro inteligente activo' : 'filtros inteligentes activos'}. Al guardar los cambios, la pila completa y su máscara se recalcularán automáticamente sin perderse.`,
                `This object has ${filterCount} active smart ${filterCount === 1 ? 'filter' : 'filters'}. When you save changes, the full stack and its mask will recalculate automatically without loss.`
              )}
            </span>
          </div>
        )}

        <div>
          <label htmlFor="so-content-name" className="block text-[11px] text-neutral-300 mb-1">
            {tr('Nombre de la capa', 'Layer name')}
          </label>
          <input
            id="so-content-name"
            type="text"
            value={name}
            onChange={e => setName(e.target.value)}
            className="w-full px-3 py-1.5 bg-neutral-800 border border-neutral-700 rounded-md text-white focus:outline-none focus:border-purple-400"
          />
        </div>

        {/* Editable Internal Vector / Text Objects */}
        {objects.length > 0 && (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-[11px] font-semibold text-neutral-300">
              <span className="flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
                <span>{tr('Elementos internos', 'Internal elements')} ({objects.length})</span>
              </span>
            </div>

            <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
              {objects.map((obj, idx) => (
                <div
                  key={obj.id}
                  className="p-3 rounded-lg bg-neutral-950/60 border border-neutral-800 space-y-2"
                >
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-medium text-neutral-200">
                      #{idx + 1} · {obj.type === 'text' ? tr('Texto', 'Text') : obj.shapeType || obj.type}
                    </span>
                    <span className="font-mono text-[11px] text-neutral-500">
                      {Math.round(obj.width)} × {Math.round(obj.height)} px
                    </span>
                  </div>

                  {obj.type === 'text' && (
                    <div className="grid grid-cols-1 gap-2">
                      <textarea
                        rows={2}
                        aria-label={tr(`Texto del objeto ${idx + 1}`, `Text for object ${idx + 1}`)}
                        value={obj.text || ''}
                        onChange={e => handleUpdateVectorItem(obj.id, { text: e.target.value })}
                        className="w-full px-2 py-1 bg-neutral-800 border border-neutral-700 rounded text-xs text-white focus:outline-none focus:border-purple-400"
                      />
                    </div>
                  )}

                  <div className="grid grid-cols-3 gap-2 items-center">
                    <div>
                      <label className="block text-[11px] text-neutral-400 mb-0.5">{tr('Relleno', 'Fill')}</label>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="color"
                          aria-label={tr(`Color de relleno del objeto ${idx + 1}`, `Fill color for object ${idx + 1}`)}
                          value={obj.fill && obj.fill !== 'none' ? obj.fill : '#ffffff'}
                          onChange={e => handleUpdateVectorItem(obj.id, { fill: e.target.value })}
                          className="w-6 h-6 rounded border border-neutral-700 bg-transparent cursor-pointer"
                        />
                        <span className="font-mono text-[11px] text-neutral-300 truncate">
                          {obj.fill || 'none'}
                        </span>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] text-neutral-400 mb-0.5">{tr('Contorno', 'Stroke')}</label>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="color"
                          aria-label={tr(`Color de contorno del objeto ${idx + 1}`, `Stroke color for object ${idx + 1}`)}
                          value={obj.stroke && obj.stroke !== 'none' ? obj.stroke : '#000000'}
                          onChange={e => handleUpdateVectorItem(obj.id, { stroke: e.target.value })}
                          className="w-6 h-6 rounded border border-neutral-700 bg-transparent cursor-pointer"
                        />
                        <span className="font-mono text-[11px] text-neutral-300 truncate">
                          {obj.stroke || 'none'}
                        </span>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] text-neutral-400 mb-0.5">
                        {obj.type === 'text' ? tr('Fuente (px)', 'Font (px)') : tr('Grosor (px)', 'Width (px)')}
                      </label>
                      {obj.type === 'text' ? (
                        <NumberStepper
                          size="sm"
                          ariaLabel={tr('Tamaño de fuente (px)', 'Font size (px)')}
                          min={6}
                          max={400}
                          value={Math.round(obj.fontSize || 32)}
                          onChange={e =>
                            handleUpdateVectorItem(obj.id, {
                              fontSize: Math.max(6, Number(e.target.value) || 32),
                            })
                          }
                          className="w-full"
                        />
                      ) : (
                        <NumberStepper
                          size="sm"
                          ariaLabel={tr('Grosor (px)', 'Stroke width (px)')}
                          min={0}
                          max={100}
                          value={obj.strokeWidth ?? 0}
                          onChange={e =>
                            handleUpdateVectorItem(obj.id, {
                              strokeWidth: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          className="w-full"
                        />
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Replace Raster Source Content */}
        <div className="p-3 rounded-lg bg-neutral-950/60 border border-neutral-800 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="font-medium text-neutral-200">{tr('Fuente de contenido rasterizado', 'Rasterized content source')}</span>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              onChange={handleImageFileSelected}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="px-2.5 py-1 rounded bg-neutral-800 hover:bg-neutral-700 text-neutral-200 border border-neutral-700 flex items-center gap-1.5 transition"
            >
              <ImagePlus className="w-3.5 h-3.5 text-indigo-400" />
              <span>{tr('Reemplazar imagen...', 'Replace image...')}</span>
            </button>
          </div>

          {source && originalType === 'raster' && (
            <div className="flex gap-2">
              <button type="button" disabled={isSaving} aria-pressed={flipX} onClick={() => setFlipX(v => !v)}
                className="rounded px-2 py-1 bg-neutral-800 aria-pressed:bg-purple-600">
                {tr('Voltear horizontal', 'Flip horizontal')}
              </button>
              <button type="button" disabled={isSaving} aria-pressed={flipY} onClick={() => setFlipY(v => !v)}
                className="rounded px-2 py-1 bg-neutral-800 aria-pressed:bg-purple-600">
                {tr('Voltear vertical', 'Flip vertical')}
              </button>
            </div>
          )}
          {layer.smartObjectData?.sourceId && (
            <p>{tr('Los cambios de imagen se aplican a las copias vinculadas.', 'Image edits apply to linked copies.')}</p>
          )}
          {error && <p role="alert">{tr('No se pudo guardar el contenido.', 'Could not save content.')}</p>}
          {previewImgUrl && (
            <div className="flex items-center gap-3 pt-1">
              <img
                src={previewImgUrl}
                alt={tr('Previsualización de contenido', 'Content preview')}
                style={{ transform: `scale(${sx}, ${sy})` }}
                className="w-36 h-28 object-contain rounded border border-neutral-700 bg-neutral-900 shrink-0"
              />
              <div className="text-[11px] text-neutral-400 space-y-0.5 min-w-0">
                <p className="text-neutral-200 truncate">
                  {pendingImage
                    ? tr(`Nueva imagen: ${pendingImage.fileName}`, `New image: ${pendingImage.fileName}`)
                    : source ? tr('Imagen original', 'Original image') : tr('Vista previa', 'Preview')}
                </p>
                <p className="font-mono text-[11px]">
                  {pendingImage
                    ? `${pendingImage.width} × ${pendingImage.height} px`
                    : `${Math.round(layer.smartObjectData?.originalWidth || layer.width || 0)} × ${Math.round(layer.smartObjectData?.originalHeight || layer.height || 0)} px`}
                </p>
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-neutral-800">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-neutral-300 transition"
          >
            {tr('Cancelar', 'Cancel')}
          </button>
          <button
            type="submit"
            disabled={isSaving}
            data-testid="save-smart-object-content-btn"
            className="px-4 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 text-white font-semibold transition disabled:opacity-50"
          >
            {isSaving ? tr('Actualizando...', 'Updating...') : tr('Guardar y recalcular', 'Save and recalculate')}
          </button>
        </div>
      </form>
    </DraggableFloatingWindow>
  );
};
