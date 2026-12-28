import { flushSync } from 'react-dom';
import type { CanvasPort } from '../../core/canvasCommands';
import { docToScreen } from '../../utils/viewportTransform';
import type { useCanvasViewport } from './useCanvasViewport';

export function createCanvasPort(container: HTMLElement, width: number, height: number,
  viewport: ReturnType<typeof useCanvasViewport>, input: { current: HTMLTextAreaElement | null },
  state: Pick<CanvasPort, 'interaction' | 'pointerDown' | 'draftCount'>,
  commit: () => void, move: (event: PointerEvent) => void): CanvasPort {
  const view = () => ({ panX: viewport.panRef.current.x, panY: viewport.panRef.current.y, zoom: viewport.zoomRef.current,
    rotation: viewport.viewRotationRef.current, flipH: viewport.viewFlipHRef.current, flipV: viewport.viewFlipVRef.current });
  return { ...state, view, dispatch({ tool, cropHandle, points, shift, ctrl, alt, text }) {
    const startTarget = cropHandle ? container.querySelector('[data-crop-handle="' + cropHandle + '"]') : container;
    const rect = viewport.refreshContainerRect();
    if (!startTarget || !rect || !container.isConnected) return false;
    // Freeze the projection even if the gesture pans or rotates the viewport.
    const { zoom, rotation, flipH, flipV } = view();
    const pen = points.some(p => p.pressure !== undefined);
    const samples = points.map(pt => {
      const pos = docToScreen(pt, width, height, viewport.panRef.current, zoom, rotation, flipH, flipV);
      return { clientX: rect.left + pos.x, clientY: rect.top + pos.y, pressure: pt.pressure ?? 0.5 };
    });
    function emit(type: string, index: number) {
      const up = type === 'pointerup' || type === 'pointercancel';
      const event = new PointerEvent(type, { ...samples[index], bubbles: true, cancelable: true, isPrimary: true,
        pointerId: 1000001, pointerType: pen ? 'pen' : 'mouse', button: type === 'pointermove' ? -1 : 0,
        buttons: up ? 0 : 1, shiftKey: shift, ctrlKey: ctrl, altKey: alt });
      // React batches continuous events. Flush the shared handler before release.
      if (type === 'pointermove' && tool !== 'hand' && tool !== 'rotate-view') flushSync(() => move(event));
      else flushSync(() => (type === 'pointerdown' ? startTarget : container)!.dispatchEvent(event));
    }
    try {
      emit('pointerdown', 0);
      for (let i = 1; i < samples.length; i++) emit('pointermove', i);
      emit('pointerup', samples.length - 1);
    } catch (error) {
      emit('pointercancel', 0);
      throw error;
    }
    if (text !== undefined) {
      const editor = input.current;
      if (!editor) return false;
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(editor, text);
      flushSync(() => editor.dispatchEvent(new Event('input', { bubbles: true })));
      flushSync(commit);
    }
    return true;
  } };
}
