import React, { useEffect, useRef } from 'react';
import { DocumentSettings, KeyboardShortcutsConfig, ToolType } from '../types/editor';
import { DEFAULT_KEYBOARD_SHORTCUTS } from '../constants/shortcuts';
import { formatPhysicalDimensions } from '../utils/units';
import { subscribeCursorPosition } from '../engine/cursorBus';
import { ColorManagementSettings } from '../utils/colorManagement/types';
import { getProfileShortLabel } from '../utils/colorManagement/iccProfiles';
import { useEditorUiSelector } from '../state/editorUiStore';

const StatusBarZoomReadout: React.FC = () => {
  const liveZoom = useEditorUiSelector(s => s.viewport.zoom);
  const effectiveZoom = Number.isFinite(liveZoom) && liveZoom > 0 ? liveZoom : 0.75;
  return <span className="text-neutral-200">{Math.round(effectiveZoom * 100)}%</span>;
};

interface StatusBarProps {
  document: DocumentSettings;
  cursorPos?: { x: number; y: number } | null;
  activeTool: ToolType;
  sampledColor?: string;
  colorSettings?: ColorManagementSettings;
  onOpenColorSettings?: () => void;
  shortcuts?: KeyboardShortcutsConfig;
}

export const StatusBar: React.FC<StatusBarProps> = React.memo(({
  document,
  cursorPos,
  activeTool,
  sampledColor,
  colorSettings,
  onOpenColorSettings,
  shortcuts,
}) => {
  const sc = shortcuts ?? DEFAULT_KEYBOARD_SHORTCUTS;
  const coordRef = useRef<HTMLSpanElement>(null);
  const lastHasCoordsRef = useRef<boolean | null>(null);

  useEffect(() => {
    const unsub = subscribeCursorPosition(({ docPos }) => {
      const el = coordRef.current;
      if (!el) return;
      const hasCoords = Boolean(docPos);
      if (docPos) {
        el.textContent = `X: ${Math.round(docPos.x)} px, Y: ${Math.round(docPos.y)} px`;
      } else {
        el.textContent = 'X: — px, Y: — px';
      }
      if (lastHasCoordsRef.current !== hasCoords) {
        lastHasCoordsRef.current = hasCoords;
        el.className = `inline-block min-w-[148px] text-right tabular-nums ${hasCoords ? '' : 'text-neutral-600'}`;
      }
    });
    return unsub;
  }, []);

  const getToolHint = () => {
    switch (activeTool) {
      case 'select':
        return 'V: Clic para seleccionar y arrastrar objetos o tiradores de escala.';
      case 'marquee-rect':
        return 'M: Arrastra marco rectangular · Shift: 1:1 · Alt: Desde el centro · Shift+M: Elipse.';
      case 'marquee-ellipse':
        return 'M: Arrastra marco elíptico · Shift: Círculo 1:1 · Alt: Desde el centro · Shift+M: Rectángulo.';
      case 'magic-wand':
        return `${sc.magicWand.toUpperCase()}: Clic para seleccionar por similitud de color · Shift: Añadir · Alt: Restar.`;
      case 'select-brush':
        return `${sc.selectBrush.toUpperCase()}: Pinta la selección · Shift: Añadir · Alt: Restar · Arrastra dentro para mover contorno.`;
      case 'lasso':
        return 'L: Arrastra libremente y suelta para cerrar · Shift: Añadir · Alt: Restar.';
      case 'poly-lasso':
        return 'K: Clic añade punto · Doble clic o clic inicial cierra · Backspace: deshacer punto · Esc: cancelar.';
      case 'magnetic-lasso':
        return 'R: Sigue bordes de contraste · Clic ancla punto · Doble clic cierra · Backspace/Esc: quitar/cancelar.';
      case 'ai-select':
        return 'O: Clic o arrastra caja sobre un objeto (IA) · Shift: Añadir · Alt: Restar.';
      case 'brush':
        return 'B: Arrastra para pintar · Alt: Cuentagotas · Bloq Mayús: Mira.';
      case 'eraser':
        return 'E: Arrastra para borrar píxeles en la capa raster activa.';
      case 'clone-stamp':
        return 'S: Alt+Clic fija punto de origen · Arrastra para clonar textura sobre la capa activa.';
      case 'healing-brush':
        return 'J: Pinta directo (Puntual) o usa Alt+Clic (Con origen) para corregir imperfecciones sin costuras.';
      case 'fill':
        return 'G: Clic para rellenar área continua por tolerancia.';
      case 'eyedropper':
        return 'I: Clic o arrastra en el lienzo para muestrear · Bloq Mayús: Mira.';
      case 'pen':
        return 'P: Clic nodo recto · Arrastra curva · Shift: 45° · Alt: romper manejador · Enter/Doble clic: finalizar · Backspace: deshacer.';
      case 'pen-freeform':
        return 'Pluma forma libre: Arrastra para trazar a mano alzada y ajustar curvas Bézier suavizadas automáticamente.';
      case 'pen-curvature':
        return 'Pluma curvatura: Clic añade puntos suaves · Doble clic en nodo alterna esquina/curva · Arrastra nodos · Enter/Doble clic: fin.';
      case 'pen-add-point':
        return 'Añadir punto de ancla (+): Haz clic sobre cualquier segmento de un trazado vectorial para insertar un nodo.';
      case 'pen-delete-point':
        return 'Eliminar punto de ancla (-): Haz clic sobre un nodo existente para eliminarlo sin perder el trazado.';
      case 'pen-convert-point':
        return 'Convertir punto de ancla: Clic para vértice recto · Arrastra para tangentes suaves · Arrastra manejador para romper simetría.';
      case 'shape':
        return 'U: Arrastra sobre el lienzo para trazar la forma seleccionada.';
      case 'text':
        return 'T: Clic para texto libre o arrastra una caja para texto de párrafo con salto de línea.';
      case 'crop':
        return 'C: Ajusta el marco de recorte y pulsa Aplicar.';
      case 'hand':
        return 'H: Arrastra para desplazar el lienzo.';
      case 'rotate-view':
        return 'Q: Arrastra para rotar vista temporalmente · Shift: 15° · Doble clic: 0°.';
      case 'zoom':
        return 'Z: Clic para ampliar, Alt+Clic para reducir.';
      default:
        return '';
    }
  };

  const workingLabel = getProfileShortLabel(
    document.workingProfile || document.colorSpace || colorSettings?.workingRgbProfile || 'srgb',
    document.workingProfileName
  );
  const blendLabel =
    (document.blendColorPolicy || colorSettings?.blendColorPolicy) === 'linear-rgb'
      ? 'Lineal RGB'
      : 'Gamma sRGB';
  const viewStateLabel =
    colorSettings?.compareOriginal
      ? 'Original'
      : colorSettings?.viewColorMode === 'soft-proof'
      ? 'Prueba'
      : colorSettings?.viewColorMode === 'gamut-warning'
      ? 'Gama'
      : colorSettings?.viewColorMode === 'unmanaged-raw'
      ? 'Sin gestión'
      : null;

  return (
    <footer className="h-6 bg-neutral-950 border-t border-neutral-800 text-neutral-400 text-[11px] px-3 flex items-center justify-between select-none shrink-0 font-mono">
      {/* Left: Document info & Color Profile summary */}
      <div className="flex items-center gap-3 min-w-0">
        <span className="text-neutral-300 font-medium whitespace-nowrap">
          {document.width} × {document.height} px
        </span>
        <span className="text-neutral-500 hidden sm:inline whitespace-nowrap">
          ({formatPhysicalDimensions(document.width, document.height, document.unit, document.dpi)} @ {document.dpi} DPI)
        </span>
        <button
          type="button"
          data-testid="statusbar-color-profile"
          onClick={onOpenColorSettings}
          title="Abrir ajustes de gestión de color"
          className="text-neutral-400 hover:text-neutral-100 transition-colors truncate cursor-pointer border-l border-neutral-800 pl-3"
        >
          <span>{workingLabel}</span>
          <span className="text-neutral-600 mx-1">·</span>
          <span>{blendLabel}</span>
          {viewStateLabel && (
            <>
              <span className="text-neutral-600 mx-1">·</span>
              <span className="text-[var(--camaleon-accent)]">{viewStateLabel}</span>
            </>
          )}
        </button>
      </div>

      {/* Center: Tool hint */}
      <div className="hidden lg:block truncate text-neutral-400 font-sans text-[11px] max-w-md">
        {getToolHint()}
      </div>

      {/* Right: Cursor coords & Zoom */}
      <div className="flex items-center gap-4 shrink-0">
        <span
          ref={coordRef}
          className={`inline-block min-w-[148px] text-right tabular-nums ${cursorPos ? '' : 'text-neutral-600'}`}
          style={{ contain: 'layout style' }}
        >
          {cursorPos
            ? `X: ${Math.round(cursorPos.x)} px, Y: ${Math.round(cursorPos.y)} px`
            : 'X: — px, Y: — px'}
        </span>

        {sampledColor && (
          <div className="flex items-center gap-1">
            <span
              className="w-2.5 h-2.5 rounded-full border border-neutral-700"
              style={{ backgroundColor: sampledColor }}
            />
            <span className="uppercase">{sampledColor}</span>
          </div>
        )}

        <StatusBarZoomReadout />
      </div>
    </footer>
  );
});
