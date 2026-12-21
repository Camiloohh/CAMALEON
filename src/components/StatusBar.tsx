import React, { useEffect, useRef } from 'react';
import { DocumentSettings, KeyboardShortcutsConfig, ToolType } from '../types/editor';
import { DEFAULT_KEYBOARD_SHORTCUTS } from '../constants/shortcuts';
import { formatPhysicalDimensions } from '../utils/units';
import { subscribeCursorPosition } from '../engine/cursorBus';
import { ColorManagementSettings } from '../utils/colorManagement/types';
import { getProfileShortLabel } from '../utils/colorManagement/iccProfiles';
import { useEditorUiSelector } from '../state/editorUiStore';
import { useI18n } from '../i18n/useI18n';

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
  const { tr } = useI18n();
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
        return tr('V: Clic para seleccionar y arrastrar objetos o tiradores de escala.', 'V: Click to select and drag objects or transform handles.');
      case 'marquee-rect':
        return tr('M: Arrastra marco rectangular · Shift: 1:1 · Alt: Desde el centro · Shift+M: Elipse.', 'M: Drag rectangular marquee · Shift: 1:1 · Alt: From center · Shift+M: Ellipse.');
      case 'marquee-ellipse':
        return tr('M: Arrastra marco elíptico · Shift: Círculo 1:1 · Alt: Desde el centro · Shift+M: Rectángulo.', 'M: Drag elliptical marquee · Shift: 1:1 circle · Alt: From center · Shift+M: Rectangle.');
      case 'magic-wand':
        return `${sc.magicWand.toUpperCase()}: ${tr('Clic para seleccionar por similitud de color · Shift: Añadir · Alt: Restar.', 'Click to select by color similarity · Shift: Add · Alt: Subtract.')}`;
      case 'select-brush':
        return `${sc.selectBrush.toUpperCase()}: ${tr('Pinta la selección · Shift: Añadir · Alt: Restar · Arrastra dentro para mover contorno.', 'Paint selection · Shift: Add · Alt: Subtract · Drag inside to move outline.')}`;
      case 'lasso':
        return tr('L: Arrastra libremente y suelta para cerrar · Shift: Añadir · Alt: Restar.', 'L: Drag freely and release to close · Shift: Add · Alt: Subtract.');
      case 'poly-lasso':
        return tr('K: Clic añade punto · Doble clic o clic inicial cierra · Backspace: deshacer punto · Esc: cancelar.', 'K: Click adds point · Double-click or start point closes · Backspace: undo point · Esc: cancel.');
      case 'magnetic-lasso':
        return tr('R: Sigue bordes de contraste · Clic ancla punto · Doble clic cierra · Backspace/Esc: quitar/cancelar.', 'R: Follows contrast edges · Click anchors point · Double-click closes · Backspace/Esc: undo/cancel.');
      case 'ai-select':
        return tr('O: Clic o arrastra caja sobre un objeto (IA) · Shift: Añadir · Alt: Restar.', 'O: Click or drag box over an object (AI) · Shift: Add · Alt: Subtract.');
      case 'brush':
        return tr('B: Arrastra para pintar · Alt: Cuentagotas · Bloq Mayús: Mira.', 'B: Drag to paint · Alt: Eyedropper · Caps Lock: Crosshair.');
      case 'eraser':
        return tr('E: Arrastra para borrar píxeles en la capa raster activa.', 'E: Drag to erase pixels on the active raster layer.');
      case 'clone-stamp':
        return tr('S: Alt+Clic fija punto de origen · Arrastra para clonar textura sobre la capa activa.', 'S: Alt+Click sets source point · Drag to clone texture onto active layer.');
      case 'healing-brush':
        return tr('J: Pinta directo (Puntual) o usa Alt+Clic (Con origen) para corregir imperfecciones sin costuras.', 'J: Paint directly (Spot) or Alt+Click (Sampled) to heal blemishes seamlessly.');
      case 'fill':
        return tr('G: Clic para rellenar área continua por tolerancia.', 'G: Click to flood-fill contiguous area by tolerance.');
      case 'eyedropper':
        return tr('I: Clic o arrastra en el lienzo para muestrear · Bloq Mayús: Mira.', 'I: Click or drag on canvas to sample color · Caps Lock: Crosshair.');
      case 'pen':
        return tr('P: Clic nodo recto · Arrastra curva · Shift: 45° · Alt: romper manejador · Enter/Doble clic: finalizar · Backspace: deshacer.', 'P: Click corner node · Drag curve · Shift: 45° · Alt: break handle · Enter/Double-click: finish · Backspace: undo.');
      case 'pen-freeform':
        return tr('Pluma forma libre: Arrastra para trazar a mano alzada y ajustar curvas Bézier suavizadas automáticamente.', 'Freeform pen: Drag to draw freehand and fit smooth Bézier curves.');
      case 'pen-curvature':
        return tr('Pluma curvatura: Clic añade puntos suaves · Doble clic en nodo alterna esquina/curva · Arrastra nodos · Enter/Doble clic: fin.', 'Curvature pen: Click adds smooth points · Double-click toggles corner/curve · Drag nodes · Enter/Double-click: finish.');
      case 'pen-add-point':
        return tr('Añadir punto de ancla (+): Haz clic sobre cualquier segmento de un trazado vectorial para insertar un nodo.', 'Add anchor point (+): Click any path segment to insert a node.');
      case 'pen-delete-point':
        return tr('Eliminar punto de ancla (-): Haz clic sobre un nodo existente para eliminarlo sin perder el trazado.', 'Delete anchor point (-): Click an existing node to remove it.');
      case 'pen-convert-point':
        return tr('Convertir punto de ancla: Clic para vértice recto · Arrastra para tangentes suaves · Arrastra manejador para romper simetría.', 'Convert anchor point: Click for sharp corner · Drag for smooth tangents · Drag handle to break symmetry.');
      case 'shape':
        return tr('U: Arrastra sobre el lienzo para trazar la forma seleccionada.', 'U: Drag on canvas to draw the selected shape.');
      case 'text':
        return tr('T: Clic para texto libre o arrastra una caja para texto de párrafo con salto de línea.', 'T: Click for point text or drag a box for paragraph text.');
      case 'crop':
        return tr('C: Ajusta el marco de recorte y pulsa Aplicar.', 'C: Adjust the crop box and click Apply.');
      case 'hand':
        return tr('H: Arrastra para desplazar el lienzo.', 'H: Drag to pan the canvas.');
      case 'rotate-view':
        return tr('Q: Arrastra para rotar vista temporalmente · Shift: 15° · Doble clic: 0°.', 'Q: Drag to temporarily rotate view · Shift: 15° · Double-click: 0°.');
      case 'zoom':
        return tr('Z: Clic para ampliar, Alt+Clic para reducir.', 'Z: Click to zoom in, Alt+Click to zoom out.');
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
      ? tr('Lineal RGB', 'Linear RGB')
      : tr('Gamma sRGB', 'sRGB Gamma');
  const viewStateLabel =
    colorSettings?.compareOriginal
      ? tr('Original', 'Original')
      : colorSettings?.viewColorMode === 'soft-proof'
      ? tr('Prueba', 'Proof')
      : colorSettings?.viewColorMode === 'gamut-warning'
      ? tr('Gama', 'Gamut')
      : colorSettings?.viewColorMode === 'unmanaged-raw'
      ? tr('Sin gestión', 'Unmanaged')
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
          title={tr('Abrir ajustes de gestión de color', 'Open color management settings')}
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
