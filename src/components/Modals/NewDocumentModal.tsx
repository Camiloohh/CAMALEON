import React, { useMemo, useRef, useState } from 'react';
import { DOCUMENT_PRESETS } from '../../constants/presets';
import { DocumentMode, DocumentPreset, DocumentSettings, LengthUnit } from '../../types/editor';
import { BUILTIN_PROFILE_OPTIONS, isBuiltinProfileId, toCanvasWorkingColorSpace } from '../../utils/colorManagement/iccProfiles';
import { loadColorManagementSettings, resolveCustomProfileBytes } from '../../utils/colorManagement/colorSettingsStore';
import { formatDetectedColorProfileLabel } from '../../utils/imageColorManagement';
import { unitToPixels } from '../../utils/units';
import {
  applyOrientationToDimensions,
  DocumentOrientation,
  evaluateDimensionInput,
  resolveDocumentOrientation,
} from '../../utils/mathExpression';
import {
  DecodedColorManagedResult,
  decodeImageBlobWithColorAudit,
  applyColorManagementPolicyToRawRgba,
} from '../../utils/decodeColorManagedRgba';
import {
  deriveNewDocumentConfigFromImage,
  NewDocumentImagePayload,
} from '../../utils/newDocumentFromImage';
import {
  Sparkles,
  X,
  RectangleHorizontal,
  RectangleVertical,
  GripHorizontal,
  ImagePlus,
  Trash2,
  RefreshCw,
} from 'lucide-react';
import { DraggableFloatingWindow } from './DraggableFloatingWindow';
import { StyledSelect, StyledSelectOption } from '../Common/StyledSelect';
import { useI18n } from '../../i18n/useI18n';
import { getLocalizedDocumentPreset } from '../../i18n/domainLabels';

interface NewDocumentModalProps {
  isOpen: boolean;
  preset?: DocumentPreset;
  initialImage?: File;
  onClose: () => void;
  onCreate: (settings: DocumentSettings, initialImage?: NewDocumentImagePayload | null) => void;
}

interface SelectedImageWorkspaceState {
  fileName: string;
  dataUrl: string;
  decoded: DecodedColorManagedResult;
  detectedProfileLabel: string;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string' && reader.result) {
        resolve(reader.result);
      } else {
        reject(new Error('No se pudo leer el archivo de imagen.'));
      }
    };
    reader.onerror = () => reject(new Error('No se pudo cargar la imagen seleccionada.'));
    reader.readAsDataURL(file);
  });
}

export const NewDocumentModal: React.FC<NewDocumentModalProps> = ({ isOpen, onClose, onCreate, preset: initialPreset, initialImage }) => {
  const { tr, locale } = useI18n();
  const [name, setName] = useState(tr('Sin Título-1', 'Untitled-1'));
  const [mode, setMode] = useState<DocumentMode>('hybrid');
  const [selectedCategory, setSelectedCategory] = useState<'all' | 'social' | 'web' | 'print' | 'photo'>(initialPreset?.category ?? 'all');
  const [unit, setUnit] = useState<LengthUnit>(initialPreset?.unit ?? 'px');
  const [dpi, setDpi] = useState<number>(initialPreset?.dpi ?? 72);
  const [width, setWidth] = useState<number>(initialPreset?.width ?? 1440);
  const [height, setHeight] = useState<number>(initialPreset?.height ?? 900);
  const [widthInput, setWidthInput] = useState<string>(String(width));
  const [heightInput, setHeightInput] = useState<string>(String(height));
  const [backgroundColor, setBackgroundColor] = useState<string>('#ffffff');
  const [bgType, setBgType] = useState<'white' | 'transparent' | 'custom'>('white');
  const [preferences] = useState(loadColorManagementSettings);
  const profiles = preferences.customProfiles.filter(p => p.colorSpace === 'RGB');
  const colorOptions = [...BUILTIN_PROFILE_OPTIONS, ...profiles].map(p => ({value:p.id, label:p.name}));
  const [depth,setDepth] = useState<8|16|32>(8);
  const [colorSpace, setColorSpace] = useState<string>(() =>
    colorOptions.some(p => p.value === preferences.workingRgbProfile) ? preferences.workingRgbProfile : 'srgb'
  );

  const [selectedImage, setSelectedImage] = useState<SelectedImageWorkspaceState | null>(null);
  const [isLoadingImage, setIsLoadingImage] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [imageError, setImageError] = useState<string | null>(null);
  const [isImageDropHover, setIsImageDropHover] = useState(false);

  const imageInputRef = useRef<HTMLInputElement>(null);

  const unitOptions = useMemo<ReadonlyArray<StyledSelectOption<LengthUnit>>>(() => [
    { value: 'px', label: tr('Píxeles (px)', 'Pixels (px)') },
    { value: 'mm', label: tr('Milímetros (mm)', 'Millimeters (mm)') },
    { value: 'cm', label: tr('Centímetros (cm)', 'Centimeters (cm)') },
    { value: 'in', label: tr('Pulgadas (in)', 'Inches (in)') },
  ], [tr]);

  const dpiOptions = useMemo<ReadonlyArray<StyledSelectOption<string>>>(() => {
    const base: StyledSelectOption<string>[] = [
      { value: '72', label: tr('72 DPI (Pantalla / Web)', '72 DPI (Screen / Web)') },
      { value: '150', label: tr('150 DPI (Borrador)', '150 DPI (Draft)') },
      { value: '300', label: tr('300 DPI (Impresión Profesional)', '300 DPI (Professional Print)') },
    ];
    const strDpi = String(dpi);
    if (base.some(o => o.value === strDpi)) {
      return base;
    }
    return [
      ...base,
      { value: strDpi, label: tr(`${strDpi} DPI (Personalizado)`, `${strDpi} DPI (Custom)`) },
    ];
  }, [dpi, tr]);


  const commitDimensionExpression = (axis: 'width' | 'height', rawText?: string): number => {
    const text = rawText !== undefined ? rawText : axis === 'width' ? widthInput : heightInput;
    const evaluated = evaluateDimensionInput(text, unit);
    if (evaluated !== null) {
      if (axis === 'width') {
        setWidth(evaluated);
        setWidthInput(String(evaluated));
      } else {
        setHeight(evaluated);
        setHeightInput(String(evaluated));
      }
      return evaluated;
    }
    const fallback = axis === 'width' ? width : height;
    if (axis === 'width') setWidthInput(String(fallback));
    else setHeightInput(String(fallback));
    return fallback;
  };

  const handleDimensionKeyDown = (axis: 'width' | 'height', e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commitDimensionExpression(axis);
    }
  };

  const clearSelectedImage = () => {
    setSelectedImage(null);
    setImageError(null);
    if (imageInputRef.current) {
      imageInputRef.current.value = '';
    }
  };

  const handleImageFilePicked = async (file: File | null | undefined) => {
    if (!file) return;
    if (!file.type.startsWith('image/') && !/\.(png|jpe?g|webp|gif|avif|bmp|ico|exr|tiff?)$/i.test(file.name)) {
      setImageError('Selecciona un archivo de imagen válido (PNG, JPG, WebP, etc.).');
      return;
    }

    setIsLoadingImage(true);
    setImageError(null);
    try {
      const binary = /\.(tiff?|exr)$/i.test(file.name) || file.type === 'image/tiff';
      const inspected = await decodeImageBlobWithColorAudit(file, 0, 0, {
        skipColorConversion: true,
        missingProfilePolicy: 'treat-as-srgb',
      });

      const dataUrl = binary
        ? (await import('../../engine/SurfaceStore')).encodeRgbaToUncompressedPngDataUrl(
            inspected.rgba, inspected.width, inspected.height)
        : await readFileAsDataUrl(file);
      const derived = deriveNewDocumentConfigFromImage({
        fileName: file.name,
        width: inspected.width,
        height: inspected.height,
        metadata: inspected.metadata,
        detectedSourceProfileId: inspected.detectedSourceProfileId,
      });

      setDepth(inspected.samples instanceof Float32Array?32:inspected.samples?16:8);
      setName(derived.name);
      setUnit(derived.unit);
      setDpi(72);
      setWidth(derived.width);
      setHeight(derived.height);
      setWidthInput(String(derived.width));
      setHeightInput(String(derived.height));
      setColorSpace(isBuiltinProfileId(inspected.detectedSourceProfileId)
        ? inspected.detectedSourceProfileId : derived.colorSpace);
      setBgType('transparent');
      setBackgroundColor('transparent');

      setSelectedImage({
        fileName: file.name,
        dataUrl,
        decoded: inspected,
        detectedProfileLabel:
          inspected.layerColorInfo.embeddedProfileName ||
          formatDetectedColorProfileLabel(inspected.metadata),
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'No se pudo procesar la imagen seleccionada.';
      setImageError(msg);
    } finally {
      setIsLoadingImage(false);
    }
  };

  const loadedImage = useRef<File | undefined>(undefined);
  React.useEffect(() => {
    if (initialImage && initialImage !== loadedImage.current) {
      loadedImage.current = initialImage;
      void handleImageFilePicked(initialImage);
    }
  }, [initialImage]);

  if (!isOpen) return null;

  const handleApplyPreset = (preset: DocumentPreset) => {
    clearSelectedImage();
    setUnit(preset.unit);
    setDpi(preset.dpi);
    setWidth(preset.width);
    setHeight(preset.height);
    setWidthInput(String(preset.width));
    setHeightInput(String(preset.height));
  };

  const handleSelectOrientation = (target: DocumentOrientation) => {
    const curW = commitDimensionExpression('width');
    const curH = commitDimensionExpression('height');
    const swapped = applyOrientationToDimensions(curW, curH, target);
    setWidth(swapped.width);
    setHeight(swapped.height);
    setWidthInput(String(swapped.width));
    setHeightInput(String(swapped.height));
  };

  const handleBgTypeChange = (type: 'white' | 'transparent' | 'custom') => {
    setBgType(type);
    if (type === 'white') setBackgroundColor('#ffffff');
    if (type === 'transparent') setBackgroundColor('transparent');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoadingImage || isSubmitting) return;

    const committedW = commitDimensionExpression('width');
    const committedH = commitDimensionExpression('height');
    const finalWidthPx = unit === 'px' ? committedW : unitToPixels(committedW, unit, dpi);
    const finalHeightPx = unit === 'px' ? committedH : unitToPixels(committedH, unit, dpi);

    const custom = profiles.find(p => p.id === colorSpace);
    const docSettings: DocumentSettings = {
      id: `doc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: name.trim() || 'Sin Título-1',
      mode,
      width: Math.max(10, Math.min(10000, finalWidthPx)),
      height: Math.max(10, Math.min(10000, finalHeightPx)),
      unit,
      dpi,
      backgroundColor: selectedImage ? 'transparent' : backgroundColor,
      colorSpace: toCanvasWorkingColorSpace(colorSpace),
      bitDepth:depth,
      workingProfile: colorSpace,
      workingProfileName: custom?.name,
      workingCustomIccBase64: custom?.base64,
    };

    if (!selectedImage) {
      onCreate(docSettings, null);
      onClose();
      return;
    }

    setIsSubmitting(true);
    try {
      const { rgba, width: w, height: h, metadata } = selectedImage.decoded;
      const finalDecoded = await applyColorManagementPolicyToRawRgba(rgba, w, h, metadata, {
        workingProfile: colorSpace,
        workingProfileName: custom?.name,
        targetIccBytes: resolveCustomProfileBytes(colorSpace, profiles),
        rgbImportPolicy: 'convert-to-working',
        missingProfilePolicy: 'treat-as-srgb',
        cicpBt709Treatment: preferences.cicpBt709Treatment,
        intent: preferences.renderingIntent,
        blackPointCompensation: preferences.blackPointCompensation,
      }, depth > 8 ? selectedImage.decoded.samples : undefined);
      onCreate(docSettings, {
        fileName: selectedImage.fileName,
        dataUrl: selectedImage.dataUrl,
        decoded: finalDecoded,
      });
      onClose();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error al preparar la imagen del proyecto.';
      setImageError(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const previewWidth = evaluateDimensionInput(widthInput, unit) ?? width;
  const previewHeight = evaluateDimensionInput(heightInput, unit) ?? height;
  const currentOrientation = resolveDocumentOrientation(previewWidth, previewHeight);

  const filteredPresets =
    selectedCategory === 'all'
      ? DOCUMENT_PRESETS
      : DOCUMENT_PRESETS.filter(p => p.category === selectedCategory);

  return (
    <DraggableFloatingWindow
      isOpen={isOpen}
      zIndexClass="z-[150]"
      maxWidthClass="max-w-4xl"
      extraCardClass="max-h-[90vh] flex flex-col"
      testId="new-document-modal"
      onClose={onClose}
    >
      {/* Header */}
      <div
        data-floating-drag-handle="true"
        className="flex items-center justify-between px-6 py-4 border-b border-neutral-800 bg-neutral-950/50 cursor-grab active:cursor-grabbing select-none shrink-0"
        title={tr('Arrastrar para mover ventana', 'Drag to move window')}
      >
        <div className="flex items-center gap-3">
          <GripHorizontal className="w-4 h-4 text-neutral-500 shrink-0" />
          <div className="w-8 h-8 rounded-lg bg-[var(--camaleon-accent)]/20 text-[var(--camaleon-accent)] flex items-center justify-center font-bold">
            <Sparkles className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-semibold text-white">{tr('Nuevo Documento', 'New Document')}</h2>
            <p className="text-xs text-neutral-400">{tr('Configura el lienzo de trabajo para tu proyecto', 'Configure the working canvas for your project')}</p>
          </div>
        </div>
        <button
          onClick={onClose}
          aria-label={tr('Cerrar ventana', 'Close window')}
          className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-neutral-800 transition cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Content */}
      <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar p-6 grid grid-cols-1 md:grid-cols-12 gap-6 items-stretch">
        {/* Left column: Presets */}
        <div className="md:col-span-7 md:relative flex flex-col min-h-[280px]">
          <div className="md:absolute md:inset-0 flex flex-col gap-3.5 min-h-0">
            <div className="flex items-center justify-between gap-2 shrink-0">
              <span className="text-xs font-semibold text-neutral-300 uppercase tracking-wider">
                {tr('Plantillas y Formatos', 'Templates & Formats')}
              </span>
              <div className="flex gap-1 bg-neutral-800/80 p-0.5 rounded-lg text-xs">
                {(['all', 'social', 'web', 'print', 'photo'] as const).map(cat => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedCategory(cat)}
                    className={`px-2 py-1 rounded capitalize transition cursor-pointer ${
                      selectedCategory === cat
                        ? 'bg-[var(--camaleon-accent)] text-[var(--camaleon-accent-contrast)] font-bold'
                        : 'text-neutral-400 hover:text-neutral-200'
                    }`}
                  >
                    {cat === 'all'
                      ? tr('Todos', 'All')
                      : cat === 'print'
                      ? tr('Impresión', 'Print')
                      : cat === 'photo'
                      ? tr('Foto', 'Photo')
                      : cat}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar pr-1.5">
              <div className="grid grid-cols-2 gap-2.5 content-start pb-0.5">
                {selectedCategory === 'all' && (
                  <div
                    className={`col-span-2 rounded-lg border transition p-3 ${
                      selectedImage
                        ? 'border-[var(--camaleon-accent)] bg-[var(--camaleon-accent)]/10'
                        : isImageDropHover
                        ? 'border-[var(--camaleon-accent)] bg-[var(--camaleon-accent)]/15 border-dashed'
                        : 'border-dashed border-neutral-700 bg-neutral-800/35 hover:bg-neutral-800/70 hover:border-[var(--camaleon-accent)]/60'
                    }`}
                    onDragOver={e => {
                      e.preventDefault();
                      e.stopPropagation();
                      setIsImageDropHover(true);
                    }}
                    onDragLeave={e => {
                      e.preventDefault();
                      e.stopPropagation();
                      setIsImageDropHover(false);
                    }}
                    onDrop={e => {
                      e.preventDefault();
                      e.stopPropagation();
                      setIsImageDropHover(false);
                      const droppedFile = e.dataTransfer?.files?.[0];
                      void handleImageFilePicked(droppedFile);
                    }}
                  >
                    <input
                      ref={imageInputRef}
                      type="file"
                      accept="image/*,.exr,.tif,.tiff"
                      data-testid="new-doc-from-image-input"
                      onChange={e => {
                        void handleImageFilePicked(e.target.files?.[0]);
                      }}
                      className="hidden"
                    />

                    {!selectedImage ? (
                      <button
                        type="button"
                        data-testid="new-doc-from-image-btn"
                        disabled={isLoadingImage}
                        onClick={() => imageInputRef.current?.click()}
                        className="w-full flex items-center gap-3 text-left cursor-pointer disabled:opacity-60"
                      >
                        <div className="w-9 h-9 rounded-lg bg-[var(--camaleon-accent)]/15 border border-[var(--camaleon-accent)]/35 text-[var(--camaleon-accent)] flex items-center justify-center shrink-0">
                          <ImagePlus className="w-4 h-4" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-white">
                              {isLoadingImage
                                ? tr('Analizando imagen y perfil de color...', 'Analyzing image and color profile...')
                                : tr('Mesa de trabajo desde imagen', 'Artboard from image')}
                            </span>
                            <span className="text-[11px] px-1.5 py-0.5 rounded bg-neutral-700/70 text-neutral-200 shrink-0">
                              {tr('1 capa', '1 layer')}
                            </span>
                          </div>
                          <p className="text-[11px] text-neutral-400 mt-0.5 truncate">
                            {tr(
                              'Configura automáticamente píxeles, nombre, orientación y perfil de color',
                              'Automatically sets pixels, name, orientation, and color profile'
                            )}
                          </p>
                        </div>
                      </button>
                    ) : (
                      <div className="flex items-center gap-3" data-testid="new-doc-from-image-selected">
                        <img
                          src={selectedImage.dataUrl}
                          alt={selectedImage.fileName}
                          className="w-10 h-10 rounded-md object-cover border border-neutral-700 bg-neutral-900 shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold text-[var(--camaleon-accent)] truncate">
                              {selectedImage.fileName}
                            </span>
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--camaleon-accent)]/20 text-[var(--camaleon-accent)] font-semibold shrink-0">
                              {tr('1 capa', '1 layer')}
                            </span>
                          </div>
                          <p className="text-[11px] text-neutral-300 font-mono mt-0.5 truncate">
                            {selectedImage.decoded.width} × {selectedImage.decoded.height} px ·{' '}
                            {selectedImage.detectedProfileLabel}
                          </p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => imageInputRef.current?.click()}
                            title={tr('Cambiar imagen', 'Change image')}
                            className="p-1.5 rounded-md text-neutral-300 hover:text-white hover:bg-neutral-700/70 transition cursor-pointer"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={clearSelectedImage}
                            title={tr('Quitar imagen', 'Remove image')}
                            className="p-1.5 rounded-md text-neutral-400 hover:text-red-400 hover:bg-neutral-700/70 transition cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    )}

                    {imageError && (
                      <p className="text-[11px] text-red-400 mt-2">{imageError}</p>
                    )}
                  </div>
                )}

                {filteredPresets.map(preset => {
                  const localizedPreset = getLocalizedDocumentPreset(preset, locale);
                  return (
                    <button
                      key={preset.name}
                      type="button"
                      onClick={() => handleApplyPreset(preset)}
                      className="flex flex-col text-left p-3 rounded-lg border border-neutral-800 bg-neutral-800/40 hover:bg-neutral-800 hover:border-[var(--camaleon-accent)]/50 transition group cursor-pointer"
                    >
                      <div className="flex items-center justify-between w-full mb-1">
                        <span className="text-xs font-semibold text-neutral-200 group-hover:text-[var(--camaleon-accent)] transition truncate">
                          {localizedPreset.name}
                        </span>
                        <span className="text-[11px] px-1.5 py-0.5 bg-neutral-700/60 rounded text-neutral-300 shrink-0">
                          {preset.dpi} DPI
                        </span>
                      </div>
                      <span className="text-xs text-neutral-400 font-mono">
                        {preset.width} × {preset.height} {preset.unit}
                      </span>
                      <span className="text-[11px] text-neutral-400 mt-1 line-clamp-1">
                        {localizedPreset.description}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* Right column: Document details */}
        <form
          onSubmit={handleSubmit}
          className="md:col-span-5 flex flex-col space-y-4 bg-neutral-950/40 p-4 rounded-xl border border-neutral-800/80"
        >
          <div>
            <label className="block text-xs font-medium text-neutral-300 mb-1">{tr('Nombre del Proyecto', 'Project Name')}</label>
            <input
              type="text"
              value={name}
              onChange={e => setName(e.target.value)}
              className="w-full px-3 py-1.5 bg-neutral-800 border border-neutral-700 rounded-lg text-sm text-white focus:outline-none focus:border-[var(--camaleon-accent)] transition"
              required
            />
          </div>

          {/* Mode selection */}
          <div>
            <label className="block text-xs font-medium text-neutral-300 mb-1.5">{tr('Modalidad de Proyecto', 'Project Mode')}</label>
            <div className="grid grid-cols-3 gap-1.5">
              {[
                { id: 'hybrid', label: tr('Híbrido', 'Hybrid'), desc: tr('Vector + Raster', 'Vector + Raster') },
                { id: 'raster', label: tr('Rasterizado', 'Raster'), desc: tr('Píxeles/Foto', 'Pixels/Photo') },
                { id: 'vector', label: tr('Vectorial', 'Vector'), desc: tr('Ilustración', 'Illustration') },
              ].map(m => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setMode(m.id as DocumentMode)}
                  className={`p-2 rounded-lg border text-left flex flex-col transition cursor-pointer ${
                    mode === m.id
                      ? 'border-[var(--camaleon-accent)] bg-[var(--camaleon-accent)]/20 text-[var(--camaleon-accent)] font-semibold'
                      : 'border-neutral-800 bg-neutral-900 text-neutral-400 hover:border-neutral-700'
                  }`}
                >
                  <span className="text-xs font-semibold">{m.label}</span>
                  <span className="text-[11px] opacity-70">{m.desc}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Dimensions & Orientation */}
          <div className="space-y-2.5">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="new-doc-width" className="block text-xs font-medium text-neutral-300 mb-1">
                  {tr('Anchura', 'Width')}
                </label>
                <input
                  id="new-doc-width"
                  type="text"
                  inputMode="decimal"
                  value={widthInput}
                  onChange={e => setWidthInput(e.target.value)}
                  onBlur={() => commitDimensionExpression('width')}
                  onKeyDown={e => handleDimensionKeyDown('width', e)}
                  placeholder={tr('Ej. 1080*2', 'e.g. 1080*2')}
                  title={tr('Acepta operaciones matemáticas (+, -, *, /) y Enter o clic para calcular', 'Supports math expressions (+, -, *, /). Press Enter or click away to calculate')}
                  className="w-full px-3 py-1.5 bg-neutral-800 border border-neutral-700 rounded-lg text-sm text-white font-mono focus:outline-none focus:border-[var(--camaleon-accent)]"
                />
              </div>
              <div>
                <label htmlFor="new-doc-height" className="block text-xs font-medium text-neutral-300 mb-1">
                  {tr('Altura', 'Height')}
                </label>
                <input
                  id="new-doc-height"
                  type="text"
                  inputMode="decimal"
                  value={heightInput}
                  onChange={e => setHeightInput(e.target.value)}
                  onBlur={() => commitDimensionExpression('height')}
                  onKeyDown={e => handleDimensionKeyDown('height', e)}
                  placeholder={tr('Ej. 1920/2', 'e.g. 1920/2')}
                  title={tr('Acepta operaciones matemáticas (+, -, *, /) y Enter o clic para calcular', 'Supports math expressions (+, -, *, /). Press Enter or click away to calculate')}
                  className="w-full px-3 py-1.5 bg-neutral-800 border border-neutral-700 rounded-lg text-sm text-white font-mono focus:outline-none focus:border-[var(--camaleon-accent)]"
                />
              </div>
            </div>

            <div>
              <span className="block text-xs font-medium text-neutral-300 mb-1">{tr('Orientación', 'Orientation')}</span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  aria-label={tr('Orientación Vertical', 'Portrait Orientation')}
                  aria-pressed={currentOrientation === 'portrait'}
                  onClick={() => handleSelectOrientation('portrait')}
                  className={`flex items-center justify-center gap-2 py-1.5 px-3 rounded-lg border text-xs transition cursor-pointer ${
                    currentOrientation === 'portrait'
                      ? 'border-[var(--camaleon-accent)] bg-[var(--camaleon-accent)]/20 text-[var(--camaleon-accent)] font-semibold'
                      : 'border-neutral-800 bg-neutral-900 text-neutral-400 hover:border-neutral-700 hover:text-neutral-200'
                  }`}
                >
                  <RectangleVertical className="w-4 h-4" />
                  <span>{tr('Vertical', 'Portrait')}</span>
                </button>
                <button
                  type="button"
                  aria-label={tr('Orientación Horizontal', 'Landscape Orientation')}
                  aria-pressed={currentOrientation === 'landscape'}
                  onClick={() => handleSelectOrientation('landscape')}
                  className={`flex items-center justify-center gap-2 py-1.5 px-3 rounded-lg border text-xs transition cursor-pointer ${
                    currentOrientation === 'landscape'
                      ? 'border-[var(--camaleon-accent)] bg-[var(--camaleon-accent)]/20 text-[var(--camaleon-accent)] font-semibold'
                      : 'border-neutral-800 bg-neutral-900 text-neutral-400 hover:border-neutral-700 hover:text-neutral-200'
                  }`}
                >
                  <RectangleHorizontal className="w-4 h-4" />
                  <span>{tr('Horizontal', 'Landscape')}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Units & DPI */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="new-doc-unit" className="block text-xs font-medium text-neutral-300 mb-1">
                {tr('Unidades', 'Units')}
              </label>
              <StyledSelect<LengthUnit>
                id="new-doc-unit"
                testId="new-doc-unit"
                ariaLabel={tr('Unidades', 'Units')}
                size="md"
                value={unit}
                options={unitOptions}
                onChange={v => setUnit(v)}
                className="w-full"
                minMenuWidth={180}
              />
            </div>
            <div>
              <label htmlFor="new-doc-dpi" className="block text-xs font-medium text-neutral-300 mb-1">
                {tr('Resolución (PPP/DPI)', 'Resolution (PPI/DPI)')}
              </label>
              <StyledSelect<string>
                id="new-doc-dpi"
                testId="new-doc-dpi"
                ariaLabel={tr('Resolución (PPP/DPI)', 'Resolution (PPI/DPI)')}
                size="md"
                value={String(dpi)}
                options={dpiOptions}
                onChange={v => setDpi(Number(v))}
                className="w-full"
                minMenuWidth={220}
              />
            </div>
          </div>

          {/* Color Profile */}
          <div>
            <label
              htmlFor="new-doc-colorspace"
              className="block text-xs font-medium text-neutral-300 mb-1"
            >
              {tr('Perfil de color', 'Color Profile')}
            </label>
            <StyledSelect<string>
              id="new-doc-colorspace"
              testId="new-doc-colorspace"
              ariaLabel={tr('Perfil de color', 'Color Profile')}
              size="md"
              value={colorSpace}
              options={colorOptions}
              onChange={v => setColorSpace(v)}
              className="w-full"
              minMenuWidth={260}
            />
          </div>

          <div>
            <label className="block text-xs text-neutral-300 mb-1">{tr('Bits por canal', 'Bits per channel')}</label>
            <StyledSelect value={String(depth)} ariaLabel={tr('Bits por canal', 'Bits per channel')} testId="new-doc-depth"
              options={['8','16','32'].map(v=>({value:v,label:v==='32'?tr('32 bits · HDR','32-bit · HDR'):tr(v+' bits',v+'-bit')}))}
              onChange={v=>setDepth(Number(v) as 8|16|32)} className="w-full" />
          </div>
          {/* Background Color */}
          <div>
            <label className="block text-xs font-medium text-neutral-300 mb-1.5">{tr('Fondo del Lienzo', 'Canvas Background')}</label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleBgTypeChange('white')}
                className={`flex-1 py-1.5 text-xs rounded border transition cursor-pointer ${
                  bgType === 'white'
                    ? 'border-[var(--camaleon-accent)] bg-neutral-800 text-white font-medium'
                    : 'border-neutral-800 bg-neutral-900 text-neutral-400'
                }`}
              >
                {tr('Blanco', 'White')}
              </button>
              <button
                type="button"
                onClick={() => handleBgTypeChange('transparent')}
                className={`flex-1 py-1.5 text-xs rounded border transition cursor-pointer ${
                  bgType === 'transparent'
                    ? 'border-[var(--camaleon-accent)] bg-neutral-800 text-white font-medium'
                    : 'border-neutral-800 bg-neutral-900 text-neutral-400'
                }`}
              >
                {tr('Transparente', 'Transparent')}
              </button>
              <button
                type="button"
                onClick={() => handleBgTypeChange('custom')}
                className={`flex-1 py-1.5 text-xs rounded border transition cursor-pointer ${
                  bgType === 'custom'
                    ? 'border-[var(--camaleon-accent)] bg-neutral-800 text-white font-medium'
                    : 'border-neutral-800 bg-neutral-900 text-neutral-400'
                }`}
              >
                {tr('Personalizado', 'Custom')}
              </button>
            </div>

            {bgType === 'custom' && (
              <div className="flex items-center gap-2 mt-2">
                <input
                  type="color"
                  value={backgroundColor === 'transparent' ? '#ffffff' : backgroundColor}
                  onChange={e => setBackgroundColor(e.target.value)}
                  className="w-8 h-8 rounded cursor-pointer border border-neutral-700 bg-transparent"
                />
                <input
                  type="text"
                  value={backgroundColor}
                  onChange={e => setBackgroundColor(e.target.value)}
                  className="flex-1 px-3 py-1 bg-neutral-800 border border-neutral-700 rounded text-xs text-white font-mono"
                />
              </div>
            )}
          </div>

          {/* Actions */}
          <div className="flex items-center justify-end gap-2 pt-3 border-t border-neutral-800 mt-auto">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-neutral-400 hover:text-white rounded-lg transition cursor-pointer"
            >
              {tr('Cancelar', 'Cancel')}
            </button>
            <button
              type="submit"
              disabled={isLoadingImage || isSubmitting}
              className="px-5 py-2 text-xs font-bold bg-[var(--camaleon-accent)] hover:brightness-110 text-[var(--camaleon-accent-contrast)] rounded-lg shadow-md transition flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              {isSubmitting ? tr('Creando...', 'Creating...') : tr('Crear Proyecto', 'Create Project')}
            </button>
          </div>
        </form>
      </div>
    </DraggableFloatingWindow>
  );
};
