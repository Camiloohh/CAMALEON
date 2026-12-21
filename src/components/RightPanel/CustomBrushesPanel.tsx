import React, { useEffect, useRef, useState } from 'react';
import { BrushCategory, BrushPreset } from '../../types/brushes';
import { generateProceduralTipMask } from '../../utils/brushEngine';
import { abrSampleToTipDataUrl, imageFileToBrushTipDataUrl, parseAbrBuffer } from '../../utils/abrParser';
import { Paintbrush, Plus, Trash2, Upload, Sparkles, Check } from 'lucide-react';
import { useI18n } from '../../i18n/useI18n';

interface CustomBrushesPanelProps {
  presets: BrushPreset[];
  activeBrushId: string;
  onSelectBrush: (preset: BrushPreset) => void;
  onAddCustomBrushes: (newBrushes: BrushPreset[]) => void;
  onDeleteCustomBrush: (brushId: string) => void;
}

const BrushTipThumbnail: React.FC<{ preset: BrushPreset; size?: number }> = ({ preset, size = 34 }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, size, size);

    if (preset.tipDataUrl) {
      const img = new Image();
      img.onload = () => {
        ctx.clearRect(0, 0, size, size);
        const pad = 3;
        ctx.drawImage(img, pad, pad, size - pad * 2, size - pad * 2);
      };
      img.src = preset.tipDataUrl;
      return;
    }

    const maskSize = Math.max(12, size - 8);
    const mask = generateProceduralTipMask(
      maskSize,
      preset.hardness,
      preset.tipType,
      preset.angle,
      preset.roundness,
      preset.grain
    );
    const imgData = ctx.createImageData(mask.width, mask.height);
    for (let i = 0; i < mask.alpha.length; i++) {
      const o = i * 4;
      imgData.data[o] = 240;
      imgData.data[o + 1] = 240;
      imgData.data[o + 2] = 240;
      imgData.data[o + 3] = mask.alpha[i];
    }
    const tmp = document.createElement('canvas');
    tmp.width = mask.width;
    tmp.height = mask.height;
    const tCtx = tmp.getContext('2d');
    if (tCtx) {
      tCtx.putImageData(imgData, 0, 0);
      ctx.drawImage(tmp, (size - mask.width) / 2, (size - mask.height) / 2);
    }
  }, [preset, size]);

  return (
    <canvas
      ref={canvasRef}
      width={size}
      height={size}
      className="w-8 h-8 rounded bg-neutral-950/90 border border-neutral-800 shrink-0"
    />
  );
};

export const CustomBrushesPanel: React.FC<CustomBrushesPanelProps> = React.memo(({
  presets,
  activeBrushId,
  onSelectBrush,
  onAddCustomBrushes,
  onDeleteCustomBrush,
}) => {
  const { tr } = useI18n();
  const [category, setCategory] = useState<'all' | BrushCategory>('all');
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const filteredPresets = presets.filter(p => (category === 'all' ? true : p.category === category));

  const processFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setUploadStatus(null);
    const added: BrushPreset[] = [];
    const errors: string[] = [];

    for (let i = 0; i < fileList.length; i++) {
      const file = fileList[i];
      const lower = file.name.toLowerCase();
      const baseName = file.name.replace(/\.[^.]+$/, '');

      try {
        if (lower.endsWith('.abr')) {
          const buf = await file.arrayBuffer();
          const parsed = parseAbrBuffer(buf, baseName);
          if (parsed.length === 0) {
            errors.push(`${file.name}: ${tr('sin puntas de pincel compatibles', 'no compatible brush tips found')}`);
          } else {
            for (let j = 0; j < Math.min(parsed.length, 24); j++) {
              const sample = parsed[j];
              const tipDataUrl = abrSampleToTipDataUrl(sample);
              if (!tipDataUrl) continue;
              added.push({
                id: `custom_abr_${Date.now()}_${i}_${j}`,
                name: sample.name || `${baseName} ${j + 1}`,
                category: 'custom',
                tipType: 'image',
                hardness: 100,
                spacing: sample.spacing || 0.12,
                angle: 0,
                roundness: 1,
                scatter: 0,
                sizeJitter: 0,
                angleJitter: 0,
                tipDataUrl,
                isCustom: true,
              });
            }
          }
        } else if (
          file.type.startsWith('image/') ||
          lower.endsWith('.png') ||
          lower.endsWith('.svg') ||
          lower.endsWith('.jpg') ||
          lower.endsWith('.jpeg') ||
          lower.endsWith('.webp')
        ) {
          const tipDataUrl = await imageFileToBrushTipDataUrl(file);
          if (tipDataUrl) {
            added.push({
              id: `custom_img_${Date.now()}_${i}`,
              name: baseName,
              category: 'custom',
              tipType: 'image',
              hardness: 100,
              spacing: 0.12,
              angle: 0,
              roundness: 1,
              scatter: 0,
              sizeJitter: 0,
              angleJitter: 0,
              tipDataUrl,
              isCustom: true,
            });
          }
        } else {
          errors.push(`${file.name}: ${tr('formato no soportado', 'unsupported format')}`);
        }
      } catch (err) {
        errors.push(`${file.name}: ${err instanceof Error ? err.message : tr('error al procesar', 'processing error')}`);
      }
    }

    if (added.length > 0) {
      onAddCustomBrushes(added);
      onSelectBrush(added[0]);
      setCategory('custom');
      setUploadStatus({
        type: 'ok',
        text: `${added.length} ${added.length === 1 ? tr('pincel agregado', 'brush added') : tr('pinceles agregados', 'brushes added')}`,
      });
    } else if (errors.length > 0) {
      setUploadStatus({ type: 'err', text: errors[0] });
    }
  };

  const categories: Array<{ id: 'all' | BrushCategory; label: string }> = [
    { id: 'all', label: tr('Todos', 'All') },
    { id: 'basic', label: tr('Básicos', 'Basic') },
    { id: 'artistic', label: tr('Artísticos', 'Artistic') },
    { id: 'texture', label: tr('Texturas', 'Textures') },
    { id: 'custom', label: tr('Míos', 'Custom') },
  ];

  return (
    <div className="p-2.5 space-y-2.5 text-xs text-neutral-200">
      {/* Header & Upload Button */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-neutral-300">
          <Paintbrush className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
          <span>{tr('Pinceles Personalizados', 'Custom Brushes')}</span>
        </div>

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          data-testid="upload-custom-brush-btn"
          className="flex items-center gap-1 px-2 py-1 rounded bg-[var(--camaleon-accent)] hover:brightness-110 text-[var(--camaleon-accent-contrast)] font-semibold text-[11px] transition cursor-pointer shrink-0"
          title={tr('Subir pincel (.png, .svg, .jpg, .webp, .abr)', 'Upload brush (.png, .svg, .jpg, .webp, .abr)')}
        >
          <Plus className="w-3 h-3" />
          <span>{tr('Subir', 'Upload')}</span>
        </button>

        <input
          ref={fileInputRef}
          type="file"
          accept=".png,.svg,.jpg,.jpeg,.webp,.abr,image/*"
          multiple
          className="hidden"
          data-testid="custom-brush-file-input"
          onChange={async e => {
            await processFiles(e.target.files);
            e.target.value = '';
          }}
        />
      </div>

      {/* Drag & drop compact import bar */}
      <div
        onDragOver={e => {
          e.preventDefault();
          setIsDraggingFile(true);
        }}
        onDragLeave={() => setIsDraggingFile(false)}
        onDrop={async e => {
          e.preventDefault();
          setIsDraggingFile(false);
          await processFiles(e.dataTransfer.files);
        }}
        onClick={() => fileInputRef.current?.click()}
        className={`rounded-md border border-dashed px-2.5 py-1.5 text-[11px] flex items-center justify-center gap-1.5 cursor-pointer transition ${
          isDraggingFile
            ? 'border-[var(--camaleon-accent)] bg-[var(--camaleon-accent)]/10 text-[var(--camaleon-accent)]'
            : 'border-neutral-700/80 bg-neutral-950/50 text-neutral-400 hover:border-neutral-500 hover:text-neutral-200'
        }`}
      >
        <Upload className="w-3 h-3 shrink-0" />
        <span className="truncate">{tr('Arrastra o sube PNG, SVG, JPG o .ABR', 'Drag or upload PNG, SVG, JPG, or .ABR')}</span>
      </div>

      {uploadStatus && (
        <div
          className={`px-2 py-1 rounded text-[11px] border ${
            uploadStatus.type === 'ok'
              ? 'bg-[var(--camaleon-accent)]/10 border-[var(--camaleon-accent)]/40 text-[var(--camaleon-accent)]'
              : 'bg-red-950/40 border-red-700/50 text-red-300'
          }`}
        >
          {uploadStatus.text}
        </div>
      )}

      {/* Category Filter Tabs */}
      <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
        {categories.map(cat => (
          <button
            key={cat.id}
            type="button"
            onClick={() => setCategory(cat.id)}
            className={`px-2 py-0.5 rounded text-[11px] font-medium transition shrink-0 ${
              category === cat.id
                ? 'bg-neutral-700 text-white border border-neutral-600'
                : 'bg-neutral-950/60 text-neutral-400 hover:text-neutral-200 border border-neutral-800'
            }`}
          >
            {cat.label}
          </button>
        ))}
      </div>

      {/* Brush Presets List */}
      <div className="space-y-1">
        {filteredPresets.length === 0 ? (
          <div className="py-6 text-center text-[11px] text-neutral-500 border border-neutral-800/70 rounded-lg bg-neutral-950/40">
            <Sparkles className="w-4 h-4 mx-auto mb-1 opacity-50" />
            <p>{tr('Sin pinceles en esta categoría.', 'No brushes in this category.')}</p>
            <p className="text-[11px] text-neutral-600 mt-0.5">{tr('Sube una imagen o archivo .ABR arriba.', 'Upload an image or .ABR file above.')}</p>
          </div>
        ) : (
          filteredPresets.map(preset => {
            const isSelected = preset.id === activeBrushId;
            return (
              <div
                key={preset.id}
                data-testid={`brush-preset-${preset.id}`}
                onClick={() => onSelectBrush(preset)}
                className={`group flex items-center gap-2 p-1.5 rounded-md border cursor-pointer transition ${
                  isSelected
                    ? 'bg-[var(--camaleon-accent)]/12 border-[var(--camaleon-accent)]/70 text-white'
                    : 'bg-neutral-950/60 border-neutral-800/80 hover:border-neutral-700 hover:bg-neutral-800/50 text-neutral-300'
                }`}
              >
                <BrushTipThumbnail preset={preset} size={32} />

                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1">
                    <span className="text-[11px] font-medium truncate">{preset.name}</span>
                    {isSelected && <Check className="w-3 h-3 text-[var(--camaleon-accent)] shrink-0" />}
                  </div>
                  <div className="flex items-center gap-2 text-[11px] text-neutral-500 font-mono">
                    <span>{tr('Dureza', 'Hard')} {preset.hardness}%</span>
                    <span>·</span>
                    <span>{tr('Esp', 'Spc')} {Math.round(preset.spacing * 100)}%</span>
                  </div>
                </div>

                {preset.isCustom && (
                  <button
                    type="button"
                    onClick={e => {
                      e.stopPropagation();
                      onDeleteCustomBrush(preset.id);
                    }}
                    aria-label={tr(`Eliminar pincel ${preset.name}`, `Delete brush ${preset.name}`)}
                    className="p-1 text-neutral-500 hover:text-red-400 rounded opacity-0 group-hover:opacity-100 transition"
                    title={tr('Eliminar pincel personalizado', 'Delete custom brush')}
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
});
