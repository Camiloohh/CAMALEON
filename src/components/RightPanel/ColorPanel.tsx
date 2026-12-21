import { hsvToRgbUnit, rgbToHsvUnit } from '../../utils/colorManagement/hsv';
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Pipette, Copy, Check, SlidersHorizontal, ArrowLeftRight, RotateCcw } from 'lucide-react';
import { hexToRgb } from '../../utils/adjustmentEngine';
import { Layer, VectorObject } from '../../types/editor';
import { ColorPaletteConfig, DEFAULT_PALETTES } from '../../constants/palettes';
import { grayValueToHex, hexToGrayscaleHex, rgbToGrayscaleValue } from '../../utils/maskEngine';
import { RangeSlider } from '../Common/RangeSlider';
import {
  loadRecentColors,
  recordRecentColorToStorage,
  subscribeRecentColors,
} from '../../utils/recentColors';
import { useI18n } from '../../i18n/useI18n';

interface ColorPanelProps {
  currentColor: string;
  onColorChange: (newColor: string, commit?: boolean) => void;
  activeLayer?: Layer | null;
  selectedObject?: VectorObject | null;
  palettes?: ColorPaletteConfig[];
  onOpenPaletteCustomizer?: () => void;
  isMaskMode?: boolean;
  maskBackgroundColor?: string;
  onMaskBackgroundColorChange?: (newColor: string) => void;
  onSwapMaskColors?: () => void;
  onResetMaskColors?: () => void;
}

const MASK_GRAYSCALE_SWATCHES = [
  { hex: '#000000', label: '0% (Negro · Oculta todo)' },
  { hex: '#1a1a1a', label: '10%' },
  { hex: '#333333', label: '20%' },
  { hex: '#4d4d4d', label: '30%' },
  { hex: '#666666', label: '40%' },
  { hex: '#808080', label: '50% (Gris medio)' },
  { hex: '#999999', label: '60%' },
  { hex: '#b3b3b3', label: '70%' },
  { hex: '#cccccc', label: '80%' },
  { hex: '#e6e6e6', label: '90%' },
  { hex: '#f2f2f2', label: '95%' },
  { hex: '#ffffff', label: '100% (Blanco · Revela todo)' },
];

// HSV to RGB conversion for accurate 1:1 color gradient interaction
function hsvToRgb(h: number, s: number, v: number): [number, number, number] {
  const [r, g, b] = hsvToRgbUnit(h, s, v);
  return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)];
}

function rgbToHex(r: number, g: number, b: number): string {
  return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`;
}

function rgbToHsv(r: number, g: number, b: number): [number, number, number] {
  const [h, s, v] = rgbToHsvUnit(r / 255, g / 255, b / 255);
  return [Math.round(h), s, v];
}

export const ColorPanel: React.FC<ColorPanelProps> = React.memo(({
  currentColor,
  onColorChange,
  activeLayer,
  selectedObject,
  palettes = DEFAULT_PALETTES,
  onOpenPaletteCustomizer,
  isMaskMode = false,
  maskBackgroundColor = '#ffffff',
  onSwapMaskColors,
  onResetMaskColors,
}) => {
  const { tr } = useI18n();
  const effectiveColor = isMaskMode ? hexToGrayscaleHex(currentColor || '#000000') : (currentColor || '#90de4d');
  const effectiveBgGray = hexToGrayscaleHex(maskBackgroundColor || '#ffffff');
  const [initialColor] = useState(effectiveColor);
  const [copied, setCopied] = useState(false);
  const [recentColors, setRecentColors] = useState<string[]>(() => loadRecentColors());

  // Current RGB breakdown
  const [rgbR, rgbG, rgbB] = hexToRgb(effectiveColor);
  const grayLum = rgbToGrayscaleValue(rgbR, rgbG, rgbB);
  const grayPct = Math.round((grayLum / 255) * 100);

  // Exact HSV state for 1:1 cursor and color coordinates
  const [hsv, setHsv] = useState<{ h: number; s: number; v: number }>(() => {
    const [r, g, b] = hexToRgb(effectiveColor);
    const [initH, initS, initV] = rgbToHsv(r, g, b);
    return { h: initH, s: initS, v: initV };
  });
  const hsvRef = useRef(hsv);
  hsvRef.current = hsv;

  const satValRef = useRef<HTMLDivElement>(null);
  const grayBoxRef = useRef<HTMLDivElement>(null);
  const [isDraggingSatVal, setIsDraggingSatVal] = useState(false);
  const [isDraggingGrayBox, setIsDraggingGrayBox] = useState(false);
  const isDraggingHueRef = useRef(false);
  const pendingHueCommitRef = useRef(false);
  const nativePickerTimerRef = useRef<number | null>(null);
  const pendingNativeColorRef = useRef<string | null>(null);

  const [hexDraft, setHexDraft] = useState(() =>
    effectiveColor.replace('#', '').toUpperCase()
  );
  const [isEditingHex, setIsEditingHex] = useState(false);

  // Sync internal HSV state if currentColor changes externally
  useEffect(() => {
    if (!isEditingHex) {
      setHexDraft(effectiveColor.replace('#', '').toUpperCase());
    }
    if (isDraggingSatVal || isDraggingHueRef.current || isDraggingGrayBox) return;
    const [cR, cG, cB] = hexToRgb(effectiveColor);
    const [cH, cS, cV] = rgbToHsv(cR, cG, cB);
    setHsv(prev => {
      const next = {
        h: cS === 0 || cV === 0 ? prev.h : cH,
        s: cS,
        v: cV,
      };
      hsvRef.current = next;
      return next;
    });
  }, [effectiveColor, isDraggingSatVal, isDraggingGrayBox, isEditingHex]);

  useEffect(() => {
    return () => {
      if (nativePickerTimerRef.current !== null) {
        window.clearTimeout(nativePickerTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    setRecentColors(loadRecentColors());
    return subscribeRecentColors(setRecentColors);
  }, []);

  const recordRecentColor = useCallback((hex: string) => {
    if (isMaskMode) return;
    setRecentColors(recordRecentColorToStorage(hex));
  }, [isMaskMode]);

  // Discrete color application (commits to recent colors AND document history)
  const applyNewColor = useCallback(
    (newHex: string) => {
      const finalHex = isMaskMode ? hexToGrayscaleHex(newHex) : newHex;
      recordRecentColor(finalHex);
      onColorChange(finalHex, true);
    },
    [isMaskMode, onColorChange, recordRecentColor]
  );

  // Grayscale 2D box interaction (X = luminance 0..255: left black -> right white)
  const handleGrayBoxMove = useCallback(
    (clientX: number) => {
      if (!grayBoxRef.current) return;
      const rect = grayBoxRef.current.getBoundingClientRect();
      const x = Math.max(0, Math.min(rect.width, clientX - rect.left));
      const lum = Math.round((x / Math.max(1, rect.width)) * 255);
      onColorChange(grayValueToHex(lum), false);
    },
    [onColorChange]
  );

  useEffect(() => {
    if (!isDraggingGrayBox) return;
    const onMove = (e: MouseEvent) => handleGrayBoxMove(e.clientX);
    const onUp = (e: MouseEvent) => {
      setIsDraggingGrayBox(false);
      if (grayBoxRef.current) {
        const rect = grayBoxRef.current.getBoundingClientRect();
        const x = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
        const lum = Math.round((x / Math.max(1, rect.width)) * 255);
        applyNewColor(grayValueToHex(lum));
      }
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [isDraggingGrayBox, handleGrayBoxMove, applyNewColor]);

  // 2D Saturation / Value interactive picker with 1:1 mouse tracking
  const handleSatValMove = useCallback(
    (clientX: number, clientY: number) => {
      if (!satValRef.current) return;
      const rect = satValRef.current.getBoundingClientRect();
      const x = Math.max(0, Math.min(rect.width, clientX - rect.left));
      const y = Math.max(0, Math.min(rect.height, clientY - rect.top));

      const newS = x / rect.width;
      const newV = 1 - y / rect.height;

      const next = { h: hsvRef.current.h, s: newS, v: newV };
      hsvRef.current = next;
      setHsv(next);

      const [r, g, b] = hsvToRgb(next.h, next.s, next.v);
      const hex = rgbToHex(r, g, b);
      onColorChange(hex, false);
    },
    [onColorChange]
  );

  // Commit final color from SV box on release
  useEffect(() => {
    if (!isDraggingSatVal) return;
    const handlePointerMove = (e: MouseEvent) => {
      handleSatValMove(e.clientX, e.clientY);
    };
    const handlePointerUp = () => {
      setIsDraggingSatVal(false);
      const cur = hsvRef.current;
      const [r, g, b] = hsvToRgb(cur.h, cur.s, cur.v);
      const hex = rgbToHex(r, g, b);
      applyNewColor(hex);
    };
    window.addEventListener('mousemove', handlePointerMove);
    window.addEventListener('mouseup', handlePointerUp);
    return () => {
      window.removeEventListener('mousemove', handlePointerMove);
      window.removeEventListener('mouseup', handlePointerUp);
    };
  }, [isDraggingSatVal, handleSatValMove, applyNewColor]);

  // Rainbow Hue Slider: live preview only while sliding; commit to recent & history ONCE on release!
  const handleHueInput = (newHue: number) => {
    const clampedH = Math.max(0, Math.min(360, newHue));
    const next = { ...hsvRef.current, h: clampedH };
    hsvRef.current = next;
    setHsv(next);
    pendingHueCommitRef.current = true;

    const [r, g, b] = hsvToRgb(next.h, next.s, next.v);
    const hex = rgbToHex(r, g, b);
    onColorChange(hex, false);
  };

  const commitHueChange = useCallback(() => {
    isDraggingHueRef.current = false;
    if (!pendingHueCommitRef.current) return;
    pendingHueCommitRef.current = false;
    const cur = hsvRef.current;
    const [r, g, b] = hsvToRgb(cur.h, cur.s, cur.v);
    const hex = rgbToHex(r, g, b);
    applyNewColor(hex);
  }, [applyNewColor]);

  // Ensure releasing Hue slider even outside the input element commits reliably
  useEffect(() => {
    const handleWindowUp = () => {
      if (isDraggingHueRef.current || pendingHueCommitRef.current) {
        commitHueChange();
      }
    };
    window.addEventListener('pointerup', handleWindowUp);
    window.addEventListener('mouseup', handleWindowUp);
    return () => {
      window.removeEventListener('pointerup', handleWindowUp);
      window.removeEventListener('mouseup', handleWindowUp);
    };
  }, [commitHueChange]);

  // Eyedropper API
  const handleEyedropper = async () => {
    if (window.EyeDropper) {
      try {
        const eyeDropper = new window.EyeDropper();
        const result = await eyeDropper.open();
        if (result?.sRGBHex) {
          applyNewColor(result.sRGBHex);
        }
      } catch {}
    }
  };

  const handleCopyHex = () => {
    navigator.clipboard?.writeText(effectiveColor.toUpperCase());
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  // Native OS color picker: live preview while scrubbing, single recent/history commit on settle/blur
  const handleNativeColorChange = (hex: string) => {
    const nextHex = isMaskMode ? hexToGrayscaleHex(hex) : hex;
    pendingNativeColorRef.current = nextHex;
    onColorChange(nextHex, false);
    if (nativePickerTimerRef.current !== null) {
      window.clearTimeout(nativePickerTimerRef.current);
    }
    nativePickerTimerRef.current = window.setTimeout(() => {
      if (pendingNativeColorRef.current) {
        const finalHex = pendingNativeColorRef.current;
        pendingNativeColorRef.current = null;
        applyNewColor(finalHex);
      }
    }, 350);
  };

  const flushNativeColorPicker = () => {
    if (nativePickerTimerRef.current !== null) {
      window.clearTimeout(nativePickerTimerRef.current);
      nativePickerTimerRef.current = null;
    }
    if (pendingNativeColorRef.current) {
      const finalHex = pendingNativeColorRef.current;
      pendingNativeColorRef.current = null;
      applyNewColor(finalHex);
    }
  };

  // Exclusive Grayscale Mode when a Layer Mask thumbnail is active
  if (isMaskMode) {
    return (
      <div data-testid="color-panel-grayscale-mode" className="p-3 space-y-4 text-xs select-none">
        {/* Mask Mode Header */}
        <div className="bg-neutral-950/75 px-2.5 py-2 rounded-lg border border-neutral-800 flex items-center justify-between gap-2">
          <div>
            <div className="text-[11px] font-semibold text-white">{tr('Escala de Grises (Máscara)', 'Grayscale (Mask)')}</div>
            <div className="text-[11px] text-neutral-400">
              {tr('Negro oculta · Blanco revela · Grises atenúan', 'Black hides · White reveals · Grays fade')}
            </div>
          </div>
          <span className="text-[11px] font-mono tabular-nums text-neutral-300 bg-neutral-900 border border-neutral-700 px-1.5 py-0.5 rounded">
            {grayPct}%
          </span>
        </div>

        {/* 1. Grayscale Luminance Gradient Box + 1D Slider */}
        <div className="space-y-2.5">
          <div
            ref={grayBoxRef}
            data-testid="mask-grayscale-picker"
            aria-label={tr('Selector de luminosidad en escala de grises', 'Grayscale luminance picker')}
            onMouseDown={e => {
              setIsDraggingGrayBox(true);
              handleGrayBoxMove(e.clientX);
            }}
            style={{
              background: 'linear-gradient(to right, #000000 0%, #808080 50%, #ffffff 100%)',
            }}
            className="relative w-full h-28 rounded-lg overflow-hidden cursor-crosshair shadow-inner border border-neutral-700/80"
          >
            {/* Subtle checkered guide markers at 0%, 50%, 100% */}
            <div className="absolute inset-x-0 bottom-1.5 px-2 flex justify-between text-[11px] font-mono pointer-events-none">
              <span className="text-neutral-300/80 bg-black/50 px-1 rounded">{tr('0% Ocultar', '0% Hide')}</span>
              <span className="text-neutral-200/80 bg-black/40 px-1 rounded">50%</span>
              <span className="text-neutral-900/90 bg-white/75 px-1 rounded">{tr('100% Revelar', '100% Reveal')}</span>
            </div>

            {/* Interactive thumb */}
            <div
              style={{
                left: `${Math.max(0, Math.min(100, (grayLum / 255) * 100))}%`,
                top: '45%',
                backgroundColor: effectiveColor,
              }}
              className="absolute -translate-x-1/2 -translate-y-1/2 w-4 h-4 rounded-full border-2 border-white shadow-md pointer-events-none ring-1 ring-black/60"
            />
          </div>

          <div className="flex items-center gap-2">
            <RangeSlider
              aria-label={tr('Luminosidad en escala de grises (%)', 'Grayscale luminance (%)')}
              min={0}
              max={100}
              value={grayPct}
              unit="%"
              hideFill
              trackBackground="linear-gradient(to right, #000000 0%, #ffffff 100%)"
              onChange={e => {
                const pct = Math.max(0, Math.min(100, Number(e.target.value)));
                const lum = Math.round((pct / 100) * 255);
                applyNewColor(grayValueToHex(lum));
              }}
              className="w-full"
            />
          </div>
        </div>

        {/* 2. Photoshop-style FG / BG Grayscale Swatches + Hex + Numeric Breakdown */}
        <div className="bg-neutral-950/70 p-2.5 rounded-lg border border-neutral-800 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            {/* Overlapping Foreground / Background Swatches */}
            <div className="flex items-center gap-2">
              <div className="relative w-10 h-10 shrink-0">
                <button
                  type="button"
                  onClick={() => onSwapMaskColors?.()}
                  style={{ backgroundColor: effectiveBgGray }}
                  className="w-6 h-6 rounded border border-neutral-500 absolute bottom-0 right-0 shadow transition hover:scale-105"
                  title={tr(`Color de fondo de máscara: ${effectiveBgGray.toUpperCase()} (clic para intercambiar)`, `Mask background color: ${effectiveBgGray.toUpperCase()} (click to swap)`)}
                  aria-label={tr('Color de fondo de máscara', 'Mask background color')}
                />
                <div
                  style={{ backgroundColor: effectiveColor }}
                  className="w-7 h-7 rounded border-2 border-white absolute top-0 left-0 shadow-md ring-1 ring-black/50"
                  title={tr(`Color frontal de máscara: ${effectiveColor.toUpperCase()}`, `Mask foreground color: ${effectiveColor.toUpperCase()}`)}
                />
              </div>

              <div className="flex flex-col gap-1">
                {onSwapMaskColors && (
                  <button
                    type="button"
                    data-testid="swap-mask-fg-bg-btn"
                    onClick={onSwapMaskColors}
                    className="p-1 rounded bg-neutral-800 hover:bg-neutral-700 text-neutral-300 hover:text-white border border-neutral-700 transition"
                    title={tr('Intercambiar frontal y fondo (X)', 'Swap foreground and background (X)')}
                    aria-label={tr('Intercambiar frontal y fondo', 'Swap foreground and background')}
                  >
                    <ArrowLeftRight className="w-3 h-3" />
                  </button>
                )}
                {onResetMaskColors && (
                  <button
                    type="button"
                    data-testid="reset-mask-fg-bg-btn"
                    onClick={onResetMaskColors}
                    className="p-1 rounded bg-neutral-800 hover:bg-neutral-700 text-neutral-300 hover:text-white border border-neutral-700 transition"
                    title={tr('Restablecer frontal/fondo (Negro / Blanco · D)', 'Reset foreground/background (Black / White · D)')}
                    aria-label={tr('Restablecer colores de máscara por defecto', 'Reset default mask colors')}
                  >
                    <RotateCcw className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>

            {/* Grayscale HEX Input */}
            <div className="flex items-center gap-1 flex-1 max-w-[130px]">
              <span className="text-neutral-500 font-mono text-xs">#</span>
              <input
                type="text"
                aria-label={tr('Código HEX en escala de grises', 'Grayscale HEX code')}
                value={hexDraft}
                onFocus={e => {
                  setIsEditingHex(true);
                  e.currentTarget.select();
                }}
                onChange={e => {
                  const val = e.target.value.replace(/[^0-9a-fA-F]/g, '').slice(0, 6).toUpperCase();
                  setHexDraft(val);
                  if (val.length === 6) {
                    applyNewColor(`#${val}`);
                  }
                }}
                onBlur={() => {
                  setIsEditingHex(false);
                  if (hexDraft.length === 6) {
                    applyNewColor(`#${hexDraft}`);
                  } else {
                    setHexDraft(effectiveColor.replace('#', '').toUpperCase());
                  }
                }}
                onKeyDown={e => {
                  if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                }}
                className="bg-neutral-900 border border-neutral-700 text-white font-mono rounded px-2 py-1 text-xs w-full focus:outline-none focus:border-[var(--camaleon-accent)] uppercase"
              />
              <button
                type="button"
                onClick={handleCopyHex}
                className="p-1 text-neutral-400 hover:text-white hover:bg-neutral-800 rounded transition shrink-0"
                title={tr('Copiar código HEX', 'Copy HEX code')}
                aria-label={tr('Copiar código HEX', 'Copy HEX code')}
              >
                {copied ? <Check className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>

          {/* Equal Grayscale Channel Readout */}
          <div className="grid grid-cols-3 gap-1.5 text-[11px] text-neutral-400">
            <div className="flex items-center gap-1 bg-neutral-900 px-1.5 py-1 rounded border border-neutral-800">
              <span className="font-bold text-neutral-300">R:</span>
              <span className="text-white font-mono tabular-nums">{grayLum}</span>
            </div>
            <div className="flex items-center gap-1 bg-neutral-900 px-1.5 py-1 rounded border border-neutral-800">
              <span className="font-bold text-neutral-300">G:</span>
              <span className="text-white font-mono tabular-nums">{grayLum}</span>
            </div>
            <div className="flex items-center gap-1 bg-neutral-900 px-1.5 py-1 rounded border border-neutral-800">
              <span className="font-bold text-neutral-300">B:</span>
              <span className="text-white font-mono tabular-nums">{grayLum}</span>
            </div>
          </div>
        </div>

        {/* 3. Grayscale Swatches ONLY */}
        <div data-testid="mask-grayscale-swatches">
          <div className="text-[11px] uppercase font-bold tracking-wider text-neutral-400 mb-1.5 flex items-center justify-between">
            <span>{tr('Tonos de Máscara', 'Mask Tones')}</span>
            <span className="text-[11px] text-neutral-500 font-normal">{tr('Solo grises', 'Grays only')}</span>
          </div>
          <div className="grid grid-cols-6 gap-1.5">
            {MASK_GRAYSCALE_SWATCHES.map(swatch => {
              const isSelected = swatch.hex.toLowerCase() === effectiveColor.toLowerCase();
              const labelText =
                swatch.hex === '#000000'
                  ? tr('0% (Negro · Oculta todo)', '0% (Black · Hide all)')
                  : swatch.hex === '#808080'
                  ? tr('50% (Gris medio)', '50% (Mid gray)')
                  : swatch.hex === '#ffffff'
                  ? tr('100% (Blanco · Revela todo)', '100% (White · Reveal all)')
                  : swatch.label;
              return (
                <button
                  key={swatch.hex}
                  type="button"
                  onClick={() => applyNewColor(swatch.hex)}
                  style={{ backgroundColor: swatch.hex }}
                  className={`h-6 rounded transition transform active:scale-90 border ${
                    isSelected
                      ? 'ring-2 ring-[var(--camaleon-accent)] border-white scale-105'
                      : 'border-neutral-700 hover:scale-105'
                  }`}
                  title={labelText}
                  aria-label={tr(`Tono gris ${labelText}`, `Gray tone ${labelText}`)}
                />
              );
            })}
          </div>
        </div>

        {/* Mask Mode Notice */}
        <div className="p-2 bg-neutral-950/60 rounded border border-neutral-800 text-[11px] text-neutral-400 leading-relaxed">
          {tr('Editando máscara de ', 'Editing mask of ')}
          <strong className="text-neutral-200">{activeLayer?.name || tr('capa', 'layer')}</strong>
          {tr('. Selecciona la miniatura de la capa para volver al selector RGB.', '. Select the layer thumbnail to return to the RGB picker.')}
        </div>
      </div>
    );
  }

  // Pure hue RGB for saturation/value background (value=1, saturation=1)
  const [pureR, pureG, pureB] = hsvToRgb(hsv.h, 1, 1);
  const pureHueHex = `rgb(${pureR}, ${pureG}, ${pureB})`;

  const primaryPalette = palettes[0] || DEFAULT_PALETTES[0];
  const secondaryPalettes = palettes.slice(1);

  return (
    <div data-testid="color-panel-rgb-mode" className="p-3 space-y-4 text-xs select-none">
      {/* 1. Visual 2D Gradient Box (Saturation / Value) */}
      <div className="space-y-2">
        <div
          ref={satValRef}
          aria-label={tr('Selector de saturación y brillo', 'Saturation and brightness picker')}
          onMouseDown={e => {
            setIsDraggingSatVal(true);
            handleSatValMove(e.clientX, e.clientY);
          }}
          style={{ backgroundColor: pureHueHex }}
          className="relative w-full h-36 rounded-lg overflow-hidden cursor-crosshair shadow-inner border border-neutral-700/80"
        >
          {/* White horizontal gradient (saturation) */}
          <div className="absolute inset-0 bg-gradient-to-r from-white to-transparent pointer-events-none" />
          {/* Black vertical gradient (brightness / value) */}
          <div className="absolute inset-0 bg-gradient-to-t from-black to-transparent pointer-events-none" />

          {/* Interactive thumb cursor - tracks 1:1 with mouse */}
          <div
            style={{
              left: `${Math.max(0, Math.min(100, hsv.s * 100))}%`,
              top: `${Math.max(0, Math.min(100, (1 - hsv.v) * 100))}%`,
              backgroundColor: currentColor,
            }}
            className="absolute -translate-x-1/2 -translate-y-1/2 w-4 h-4 rounded-full border-2 border-white shadow-md pointer-events-none ring-1 ring-black/40"
          />
        </div>

        {/* 1D Hue Rainbow Slider Bar */}
        <div className="flex items-center gap-2">
          <RangeSlider
            aria-label={tr('Barra deslizante de tono arcoiris', 'Hue slider')}
            min={0}
            max={360}
            value={Math.round(hsv.h)}
            unit="°"
            hideFill
            trackBackground="linear-gradient(to right, #ff0000 0%, #ffff00 17%, #00ff00 33%, #00ffff 50%, #0000ff 67%, #ff00ff 83%, #ff0000 100%)"
            onPointerDown={() => {
              isDraggingHueRef.current = true;
            }}
            onChange={e => handleHueInput(Number(e.target.value))}
            onPointerUp={commitHueChange}
            onMouseUp={commitHueChange}
            onTouchEnd={commitHueChange}
            onKeyUp={e => {
              if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) {
                commitHueChange();
              }
            }}
            onBlur={commitHueChange}
            className="w-full"
          />
        </div>
      </div>

      {/* 2. Color Overview & Inputs */}
      <div className="bg-neutral-950/70 p-2.5 rounded-lg border border-neutral-800 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          {/* Dual Swatch: Current vs Initial */}
          <div className="flex items-center gap-1.5">
            <div
              style={{ backgroundColor: currentColor }}
              className="w-9 h-9 rounded-md border border-neutral-700 shadow-inner shrink-0"
              title={tr('Color actual seleccionado', 'Current selected color')}
            />
            {initialColor && initialColor.toLowerCase() !== currentColor.toLowerCase() && (
              <button
                type="button"
                onClick={() => applyNewColor(initialColor)}
                style={{ backgroundColor: initialColor }}
                className="w-5 h-9 rounded-md border border-neutral-700 hover:ring-1 hover:ring-[var(--camaleon-accent)] transition shrink-0 opacity-80 hover:opacity-100"
                title={tr('Restablecer al color anterior', 'Reset to previous color')}
                aria-label={tr('Restablecer al color anterior', 'Reset to previous color')}
              />
            )}
          </div>

          {/* Hex Input with Copy */}
          <div className="flex items-center gap-1 flex-1 max-w-[130px]">
            <span className="text-neutral-500 font-mono text-xs">#</span>
            <input
              type="text"
              aria-label={tr('Código de color HEX', 'HEX color code')}
              value={hexDraft}
              onFocus={e => {
                setIsEditingHex(true);
                e.currentTarget.select();
              }}
              onChange={e => {
                const val = e.target.value.replace(/[^0-9a-fA-F]/g, '').slice(0, 6).toUpperCase();
                setHexDraft(val);
                if (val.length === 6) {
                  applyNewColor(`#${val}`);
                }
              }}
              onBlur={() => {
                setIsEditingHex(false);
                if (hexDraft.length === 6) {
                  applyNewColor(`#${hexDraft}`);
                } else {
                  setHexDraft((currentColor || '#90de4d').replace('#', '').toUpperCase());
                }
              }}
              onKeyDown={e => {
                if (e.key === 'Enter') {
                  (e.target as HTMLInputElement).blur();
                }
              }}
              className="bg-neutral-900 border border-neutral-700 text-white font-mono rounded px-2 py-1 text-xs w-full focus:outline-none focus:border-[var(--camaleon-accent)] uppercase"
            />
            <button
              type="button"
              onClick={handleCopyHex}
              className="p-1 text-neutral-400 hover:text-white hover:bg-neutral-800 rounded transition shrink-0"
              title={tr('Copiar código HEX', 'Copy HEX code')}
              aria-label={tr('Copiar código HEX', 'Copy HEX code')}
            >
              {copied ? <Check className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" /> : <Copy className="w-3.5 h-3.5" />}
            </button>
          </div>

          {/* Eyedropper & Native OS Color Picker */}
          <div className="flex items-center gap-1">
            {'EyeDropper' in window && (
              <button
                type="button"
                onClick={handleEyedropper}
                className="p-1.5 text-neutral-300 hover:text-[var(--camaleon-accent)] hover:bg-neutral-800 rounded transition"
                title={tr('Cuentagotas de pantalla', 'Screen eyedropper')}
                aria-label={tr('Cuentagotas de pantalla', 'Screen eyedropper')}
              >
                <Pipette className="w-4 h-4" />
              </button>
            )}
            <label
              className="w-7 h-7 rounded border border-neutral-700 cursor-pointer overflow-hidden flex items-center justify-center hover:border-neutral-500 transition shrink-0"
              title={tr('Selector de color del sistema', 'System color picker')}
            >
              <input
                type="color"
                aria-label={tr('Selector de color del sistema', 'System color picker')}
                value={currentColor.startsWith('#') && currentColor.length === 7 ? currentColor : '#90de4d'}
                onChange={e => handleNativeColorChange(e.target.value)}
                onBlur={flushNativeColorPicker}
                className="opacity-0 absolute w-0 h-0 pointer-events-none"
              />
              <div
                style={{ backgroundColor: currentColor }}
                className="w-full h-full"
              />
            </label>
          </div>
        </div>

        {/* RGB Numeric Breakdown */}
        <div className="grid grid-cols-3 gap-1.5 text-[11px] text-neutral-400">
          <div className="flex items-center gap-1 bg-neutral-900 px-1.5 py-1 rounded border border-neutral-800">
            <span className="font-bold text-red-400">R:</span>
            <span className="text-white font-mono">{rgbR}</span>
          </div>
          <div className="flex items-center gap-1 bg-neutral-900 px-1.5 py-1 rounded border border-neutral-800">
            <span className="font-bold text-green-400">G:</span>
            <span className="text-white font-mono">{rgbG}</span>
          </div>
          <div className="flex items-center gap-1 bg-neutral-900 px-1.5 py-1 rounded border border-neutral-800">
            <span className="font-bold text-blue-400">B:</span>
            <span className="text-white font-mono">{rgbB}</span>
          </div>
        </div>
      </div>

      {/* 3. Palettes */}
      <div className="space-y-3">
        {/* Colores Recientes */}
        {recentColors.length > 0 && (
          <div data-testid="recent-colors-section">
            <div className="text-[11px] uppercase font-bold tracking-wider text-neutral-400 mb-1.5 flex items-center justify-between">
              <span>{tr('Colores Recientes', 'Recent Colors')}</span>
              <span className="text-[11px] text-neutral-500 font-normal">{tr('Últimos usados', 'Recently used')}</span>
            </div>
            <div className="flex flex-wrap gap-1">
              {recentColors.map((color, idx) => {
                const isSelected = color.toLowerCase() === currentColor.toLowerCase();
                return (
                  <button
                    key={`recent_${idx}_${color}`}
                    type="button"
                    onClick={() => applyNewColor(color)}
                    style={{ backgroundColor: color }}
                    className={`w-5 h-5 rounded transition transform active:scale-90 border ${
                      isSelected ? 'ring-2 ring-[var(--camaleon-accent)] border-white scale-110' : 'border-neutral-700/80 hover:scale-105'
                    }`}
                    title={color.toUpperCase()}
                    aria-label={tr(`Color reciente ${color}`, `Recent color ${color}`)}
                  />
                );
              })}
            </div>
          </div>
        )}

        {/* Primary Palette (Paleta Camaleon) + Personalizar paleta button */}
        <div data-testid={`palette-section-${primaryPalette.id}`}>
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <span className="text-[11px] uppercase font-bold tracking-wider text-neutral-400 truncate">
              {primaryPalette.name}
            </span>
            {onOpenPaletteCustomizer && (
              <button
                type="button"
                onClick={onOpenPaletteCustomizer}
                className="px-2 py-0.5 rounded bg-neutral-800 hover:bg-neutral-700 text-[var(--camaleon-accent)] border border-neutral-700 hover:border-[var(--camaleon-accent)]/60 transition text-[11px] font-medium flex items-center gap-1 shrink-0"
                title={tr('Personalizar colores y nombres de las paletas', 'Customize palette colors and names')}
              >
                <SlidersHorizontal className="w-3 h-3" />
                <span>{tr('Personalizar paleta', 'Customize palette')}</span>
              </button>
            )}
          </div>
          <div className="grid grid-cols-6 gap-1">
            {primaryPalette.colors.map((color, idx) => {
              const isSelected = color.toLowerCase() === currentColor.toLowerCase();
              return (
                <button
                  key={`${primaryPalette.id}_${idx}_${color}`}
                  type="button"
                  onClick={() => applyNewColor(color)}
                  style={{ backgroundColor: color }}
                  className={`h-5 rounded transition transform active:scale-90 border ${
                    isSelected ? 'ring-2 ring-[var(--camaleon-accent)] border-white scale-105' : 'border-neutral-700/80 hover:scale-105'
                  }`}
                  title={color.toUpperCase()}
                  aria-label={`${primaryPalette.name} ${color}`}
                />
              );
            })}
          </div>
        </div>

        {/* Remaining Palettes (Escala de Grises & Muestras Creativas) */}
        {secondaryPalettes.map((palette, pIdx) => {
          const isCreativeGrid = palette.id === 'creative' || palette.colors.length > 16;
          return (
            <div key={palette.id} data-testid={`palette-section-${palette.id}`}>
              <div className="text-[11px] uppercase font-bold tracking-wider text-neutral-400 mb-1.5 truncate">
                {palette.name}
              </div>
              <div className={`grid gap-1 ${isCreativeGrid ? 'grid-cols-8' : 'grid-cols-6'}`}>
                {palette.colors.map((color, idx) => {
                  const isSelected = color.toLowerCase() === currentColor.toLowerCase();
                  return (
                    <button
                      key={`${palette.id}_${pIdx}_${idx}_${color}`}
                      type="button"
                      onClick={() => applyNewColor(color)}
                      style={{ backgroundColor: color }}
                      className={`${
                        isCreativeGrid ? 'h-4 rounded-sm' : 'h-5 rounded'
                      } transition transform active:scale-90 border ${
                        isSelected
                          ? 'ring-2 ring-[var(--camaleon-accent)] border-white scale-105'
                          : isCreativeGrid
                          ? 'border-neutral-800 hover:scale-110'
                          : 'border-neutral-700/80 hover:scale-105'
                      }`}
                      title={color.toUpperCase()}
                      aria-label={`${palette.name} ${color}`}
                    />
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {/* Context Badge */}
      <div className="p-2 bg-neutral-950/60 rounded border border-neutral-800 text-[11px] text-neutral-400 leading-relaxed">
        {selectedObject ? (
          <span className="text-[var(--camaleon-accent)]">
            {tr('Aplicando a objeto seleccionado: ', 'Applying to selected object: ')}
            <strong>{selectedObject.type === 'shape' ? selectedObject.shapeType : tr('texto', 'text')}</strong>
          </span>
        ) : activeLayer?.type === 'adjustment' && activeLayer.adjustmentData?.type === 'color-fill' ? (
          <span className="text-rose-400">
            {tr('Aplicando a capa activa: ', 'Applying to active layer: ')}
            <strong>{activeLayer.name}</strong>
          </span>
        ) : (
          <span>{tr('Se aplicará automáticamente a nuevas figuras, texto y herramientas de pintura.', 'Will apply automatically to new shapes, text, and painting tools.')}</span>
        )}
      </div>
    </div>
  );
});
