import React, { useCallback, useEffect, useRef, useState } from 'react';
import { DocumentSettings, Point, ToolType } from '../../types/editor';
import {
  computeAnchoredPan,
  computeCssArtboardTransform,
  computeTwoFingerPinchTransform,
  computeWheelZoomFactor,
  normalizeViewAngle,
  screenToDoc,
  shouldUnlockPinchRotation,
  syncExternalViewportProp,
} from '../../utils/viewportTransform';
import { CompositorQualityMode } from '../../engine/compositorCache';
import {
  getEditorUiSnapshot,
  publishLiveViewport,
  publishRotateHudAngle,
  requestExternalZoom,
  useEditorUiSelector,
} from '../../state/editorUiStore';

export interface UseCanvasViewportParams {
  fitOnMount?: boolean;
  containerRef: React.RefObject<HTMLDivElement | null>;
  backdropRef: React.RefObject<HTMLDivElement | null>;
  artboardRef: React.RefObject<HTMLDivElement | null>;
  docRef: React.MutableRefObject<DocumentSettings>;
  document: DocumentSettings;
  activeTool: ToolType;
  viewRotation: number;
  viewFlipH: boolean;
  viewFlipV?: boolean;
  onViewRotationChange?: (deg: number) => void;
  renderCompositorNow?: (previewScaleOverride?: number, qualityModeOverride?: CompositorQualityMode) => void;
  scheduleCompositorRender: (previewScale?: number, qualityMode?: CompositorQualityMode) => void;
  drawMarchingAntsNowRef: React.MutableRefObject<(() => void) | null>;
  onWindowBlurReset?: () => void;
  onTwoFingerUndo?: () => void;
  onAbortTouchStroke?: () => void;
}

export function useCanvasViewport({
  fitOnMount,
  containerRef,
  backdropRef,
  artboardRef,
  docRef,
  document,
  activeTool,
  viewRotation,
  viewFlipH,
  viewFlipV = false,
  onViewRotationChange,
  renderCompositorNow,
  scheduleCompositorRender,
  drawMarchingAntsNowRef,
  onWindowBlurReset,
  onTwoFingerUndo,
  onAbortTouchStroke,
}: UseCanvasViewportParams) {
  const [pan, setPan] = useState(() => getEditorUiSnapshot().viewport.pan);
  const panRef = useRef<{ x: number; y: number }>(pan);
  const initialStoreZoom = getEditorUiSnapshot().viewport.zoom;
  const zoomRef = useRef<number>(initialStoreZoom);
  const externalZoomSeq = useEditorUiSelector(s => s.externalZoomCommand.seq);
  const lastAppliedExternalZoomSeqRef = useRef<number>(externalZoomSeq);

  const viewRotationRef = useRef<number>(viewRotation);
  const prevExternalViewRotPropRef = useRef<number>(viewRotation);
  const emittedViewRotSetRef = useRef<Set<number>>(new Set());
  syncExternalViewportProp(
    viewRotation,
    prevExternalViewRotPropRef,
    viewRotationRef,
    emittedViewRotSetRef.current
  );

  const viewFlipHRef = useRef<boolean>(viewFlipH);
  viewFlipHRef.current = viewFlipH;
  const viewFlipVRef = useRef<boolean>(viewFlipV);
  viewFlipVRef.current = viewFlipV;
  const onViewRotationChangeRef = useRef(onViewRotationChange);
  onViewRotationChangeRef.current = onViewRotationChange;
  const renderCompositorNowRef = useRef(renderCompositorNow);
  renderCompositorNowRef.current = renderCompositorNow;
  const scheduleCompositorRenderRef = useRef(scheduleCompositorRender);
  scheduleCompositorRenderRef.current = scheduleCompositorRender;

  const prevExternalViewRef = useRef<{ rot: number; flipH: boolean; flipV: boolean }>({
    rot: viewRotation,
    flipH: viewFlipH,
    flipV: viewFlipV,
  });

  const [isRotatingView, setIsRotatingView] = useState(false);
  const isRotatingViewRef = useRef(false);
  const rotateViewDragRef = useRef<{
    screenCenterX: number;
    screenCenterY: number;
    docAnchor: Point;
    startPointerAngle: number;
    startViewRot: number;
    currentRot: number;
    flipH: boolean;
    flipV: boolean;
  } | null>(null);

  const [isPanning, setIsPanning] = useState(false);
  const isPanningRef = useRef(false);
  const startPanRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const gestureSettleTimerRef = useRef<number | null>(null);
  const viewportFrameRafRef = useRef<number | null>(null);
  const pendingInteractiveFrameRef = useRef<boolean>(false);

  const [workspaceSize, setWorkspaceSize] = useState<{ width: number; height: number }>({
    width: 1200,
    height: 800,
  });
  const workspaceSizeRef = useRef(workspaceSize);
  workspaceSizeRef.current = workspaceSize;
  const containerRectRef = useRef<{ left: number; top: number; width: number; height: number } | null>(
    null
  );

  const refreshContainerRect = useCallback(() => {
    const el = containerRef.current;
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const cached = { left: r.left, top: r.top, width: r.width, height: r.height };
    containerRectRef.current = cached;
    return cached;
  }, [containerRef]);

  const getContainerRect = useCallback(() => {
    if (containerRectRef.current) return containerRectRef.current;
    return refreshContainerRect();
  }, [refreshContainerRect]);

  // Spacebar, Alt & CapsLock tracking
  const isSpacePressedRef = useRef(false);
  const [isAltPressed, setIsAltPressed] = useState(false);
  const isAltPressedRef = useRef(false);
  const [capsLockActive, setCapsLockActive] = useState(false);
  const capsStateAtKeyDownRef = useRef<boolean | null>(null);
  const lastOsCapsRef = useRef<boolean | null>(null);

  const onWindowBlurResetRef = useRef(onWindowBlurReset);
  onWindowBlurResetRef.current = onWindowBlurReset;
  const onTwoFingerUndoRef = useRef(onTwoFingerUndo);
  onTwoFingerUndoRef.current = onTwoFingerUndo;
  const onAbortTouchStrokeRef = useRef(onAbortTouchStroke);
  onAbortTouchStrokeRef.current = onAbortTouchStroke;

  // Multi-touch tablet gesture tracking (2-finger pinch zoom / pan / rotate + 2-finger tap undo)
  const touchPointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const isMultiTouchGestureRef = useRef(false);
  const multiTouchStateRef = useRef<{
    startTime: number;
    p1Id: number;
    p2Id: number;
    startP1: { x: number; y: number };
    startP2: { x: number; y: number };
    startPan: { x: number; y: number };
    startZoom: number;
    startRotation: number;
    flipH: boolean;
    flipV: boolean;
    rotationUnlocked: boolean;
    didTransform: boolean;
    maxFingerMove: number;
  } | null>(null);

  const flushViewportFrame = useCallback((isInteractive: boolean) => {
    const p = panRef.current;
    const z = zoomRef.current;
    const rot = viewRotationRef.current;
    const flipH = viewFlipHRef.current;
    const flipV = viewFlipVRef.current;
    const tx = computeCssArtboardTransform(docRef.current.width, docRef.current.height, p, z, rot, flipH, flipV);
    if (backdropRef.current) backdropRef.current.style.transform = tx;
    if (artboardRef.current) artboardRef.current.style.transform = tx;
    drawMarchingAntsNowRef.current?.();

    const docPixels = docRef.current.width * docRef.current.height;
    const pScale = isInteractive && docPixels > 2_000_000 ? 0.7 : 1;
    const qMode: CompositorQualityMode = isInteractive ? 'interactive' : 'settled';
    if (renderCompositorNowRef.current) {
      renderCompositorNowRef.current(pScale, qMode);
    } else {
      scheduleCompositorRenderRef.current(pScale, qMode);
    }

    publishLiveViewport({
      pan: p,
      zoom: z,
      viewRotation: rot,
      viewFlipH: flipH,
      viewFlipV: flipV,
      isGestureActive: isInteractive,
    });

    if (!isInteractive) {
      setPan(p);
    }
  }, [artboardRef, backdropRef, docRef, drawMarchingAntsNowRef]);

  const fitViewport = useCallback(() => {
    const el = containerRef.current;
    if (!el?.clientWidth || !el.clientHeight) return;
    const { width, height } = docRef.current;
    const angle = viewRotationRef.current * Math.PI / 180;
    const cos = Math.abs(Math.cos(angle));
    const sin = Math.abs(Math.sin(angle));
    const zoom = Math.max(0.05, Math.min(1.5,
      (el.clientWidth - 72) / (width * cos + height * sin),
      (el.clientHeight - 72) / (height * cos + width * sin)
    ));
    zoomRef.current = zoom;
    panRef.current = { x: (el.clientWidth - width * zoom) / 2, y: (el.clientHeight - height * zoom) / 2 };
    flushViewportFrame(false);
  }, [containerRef, docRef, flushViewportFrame]);

  // Home has no canvas to measure until the first editor frame.
  const pendingFit = useRef(fitOnMount);
  React.useLayoutEffect(() => {
    if (!pendingFit.current) return;
    pendingFit.current = false;
    fitViewport();
  }, [fitViewport]);

  // Cleanup timers on unmount
  useEffect(() => {
    return () => {
      if (viewportFrameRafRef.current !== null) cancelAnimationFrame(viewportFrameRafRef.current);
      if (gestureSettleTimerRef.current !== null) window.clearTimeout(gestureSettleTimerRef.current);
    };
  }, []);

  // Track workspace container size & bounding rect dynamically for rulers, pointer coords & WebGL viewport
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      if (containerRef.current) {
        const r = containerRef.current.getBoundingClientRect();
        containerRectRef.current = { left: r.left, top: r.top, width: r.width, height: r.height };
        setWorkspaceSize({
          width: containerRef.current.clientWidth,
          height: containerRef.current.clientHeight,
        });
      }
    };
    update();
    const ro = new ResizeObserver(entries => {
      for (const entry of entries) {
        if (containerRef.current) {
          const r = containerRef.current.getBoundingClientRect();
          containerRectRef.current = { left: r.left, top: r.top, width: r.width, height: r.height };
        }
        setWorkspaceSize({
          width: entry.contentRect.width,
          height: entry.contentRect.height,
        });
      }
    });
    ro.observe(el);
    window.addEventListener('resize', refreshContainerRect);
    window.addEventListener('scroll', refreshContainerRect, { capture: true, passive: true });
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', refreshContainerRect);
      window.removeEventListener('scroll', refreshContainerRect, { capture: true });
    };
  }, [containerRef, refreshContainerRect]);

  // Apply live DOM transform + single coalesced RAF sync during fast Pan/Zoom/Rotate-View
  const applyLiveViewportTransform = useCallback(
    (
      nextPan: { x: number; y: number },
      nextZoom: number,
      isInteractiveGesture: boolean,
      nextRotOverride?: number,
      nextFlipHOverride?: boolean,
      nextFlipVOverride?: boolean
    ) => {
      panRef.current = nextPan;
      zoomRef.current = nextZoom;
      const rot = nextRotOverride !== undefined ? nextRotOverride : viewRotationRef.current;
      const flipH = nextFlipHOverride !== undefined ? nextFlipHOverride : viewFlipHRef.current;
      const flipV = nextFlipVOverride !== undefined ? nextFlipVOverride : viewFlipVRef.current;
      viewRotationRef.current = rot;
      viewFlipHRef.current = flipH;
      viewFlipVRef.current = flipV;
      pendingInteractiveFrameRef.current = isInteractiveGesture;

      if (viewportFrameRafRef.current === null) {
        viewportFrameRafRef.current = window.requestAnimationFrame(() => {
          viewportFrameRafRef.current = null;
          flushViewportFrame(pendingInteractiveFrameRef.current);
        });
      }

      if (gestureSettleTimerRef.current !== null) {
        window.clearTimeout(gestureSettleTimerRef.current);
        gestureSettleTimerRef.current = null;
      }
      if (isInteractiveGesture) {
        gestureSettleTimerRef.current = window.setTimeout(() => {
          gestureSettleTimerRef.current = null;
          flushViewportFrame(false);
        }, 120);
      }
    },
    [flushViewportFrame]
  );

  // Synchronize external viewRotation / viewFlipH / viewFlipV changes.
  // Flipping mirrors around the canvas center in place so pan stays fixed and the artboard never jumps.
  useEffect(() => {
    const prev = prevExternalViewRef.current;
    const rotChanged = Math.abs(prev.rot - viewRotation) >= 1e-6;
    const flipChanged = prev.flipH !== viewFlipH || prev.flipV !== viewFlipV;
    if (!rotChanged && !flipChanged) return;
    prevExternalViewRef.current = { rot: viewRotation, flipH: viewFlipH, flipV: viewFlipV };
    if (!isRotatingViewRef.current) {
      let nextPan = panRef.current;
      if (rotChanged && !flipChanged) {
        const ws = workspaceSizeRef.current;
        const screenPivot = { x: ws.width * 0.5, y: ws.height * 0.5 };
        const docAnchor = screenToDoc(
          screenPivot,
          docRef.current.width,
          docRef.current.height,
          panRef.current,
          zoomRef.current,
          prev.rot,
          prev.flipH,
          prev.flipV
        );
        nextPan = computeAnchoredPan(
          docAnchor,
          screenPivot,
          docRef.current.width,
          docRef.current.height,
          zoomRef.current,
          viewRotation,
          viewFlipH,
          viewFlipV
        );
        panRef.current = nextPan;
        setPan(nextPan);
      }
      viewRotationRef.current = viewRotation;
      viewFlipHRef.current = viewFlipH;
      viewFlipVRef.current = viewFlipV;
      publishLiveViewport({
        pan: nextPan,
        zoom: zoomRef.current,
        viewRotation,
        viewFlipH,
        viewFlipV,
        isGestureActive: false,
      });
      const tx = computeCssArtboardTransform(
        docRef.current.width,
        docRef.current.height,
        nextPan,
        zoomRef.current,
        viewRotation,
        viewFlipH,
        viewFlipV
      );
      if (backdropRef.current) backdropRef.current.style.transform = tx;
      if (artboardRef.current) artboardRef.current.style.transform = tx;
      drawMarchingAntsNowRef.current?.();
    }
    scheduleCompositorRender(1, 'settled');
  }, [artboardRef, backdropRef, docRef, drawMarchingAntsNowRef, viewRotation, viewFlipH, viewFlipV, scheduleCompositorRender]);

  // Sync external zoom commands (Navbar buttons, fit-to-screen, Ctrl+/-, tab switch) directly onto refs and DOM
  useEffect(() => {
    if (externalZoomSeq === lastAppliedExternalZoomSeqRef.current) return;
    lastAppliedExternalZoomSeqRef.current = externalZoomSeq;
    const command = getEditorUiSnapshot().externalZoomCommand;
    if (gestureSettleTimerRef.current !== null) {
      window.clearTimeout(gestureSettleTimerRef.current);
      gestureSettleTimerRef.current = null;
    }
    if (command.fit) {
      fitViewport();
      return;
    }
    const nextZoom = command.zoom;
    zoomRef.current = nextZoom;
    const tx = computeCssArtboardTransform(
      docRef.current.width,
      docRef.current.height,
      panRef.current,
      nextZoom,
      viewRotationRef.current,
      viewFlipHRef.current,
      viewFlipVRef.current
    );
    if (backdropRef.current) backdropRef.current.style.transform = tx;
    if (artboardRef.current) artboardRef.current.style.transform = tx;
    drawMarchingAntsNowRef.current?.();
    scheduleCompositorRenderRef.current(1, 'settled');
  }, [artboardRef, backdropRef, docRef, drawMarchingAntsNowRef, externalZoomSeq, fitViewport]);

  // Keep external UI store synchronized on settled/external viewport changes (Fit-Screen, Navbar zoom, initial mount)
  useEffect(() => {
    const busy =
      gestureSettleTimerRef.current !== null ||
      viewportFrameRafRef.current !== null ||
      isPanningRef.current ||
      isRotatingViewRef.current;
    if (busy) return;
    publishLiveViewport({
      pan: panRef.current,
      zoom: zoomRef.current,
      viewRotation: viewRotationRef.current,
      viewFlipH: viewFlipHRef.current,
      viewFlipV: viewFlipVRef.current,
      isGestureActive: false,
    });
  }, [pan, viewRotation, viewFlipH, viewFlipV]);

  // Spacebar, Alt & CapsLock listeners
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const targetEl = e.target as HTMLElement | null;
      const isTextInput =
        targetEl?.tagName === 'INPUT' ||
        targetEl?.tagName === 'TEXTAREA' ||
        targetEl?.tagName === 'SELECT';

      if (e.code === 'Space' && !isTextInput) {
        isSpacePressedRef.current = true;
      }
      if (e.key === 'Alt') {
        if (!isTextInput && (activeTool === 'brush' || activeTool === 'eyedropper')) {
          e.preventDefault();
        }
        if (!isAltPressedRef.current) {
          isAltPressedRef.current = true;
          setIsAltPressed(true);
        }
      }
      if (e.key === 'CapsLock' && !e.repeat) {
        capsStateAtKeyDownRef.current = capsLockActive;
        if (typeof e.getModifierState === 'function') {
          const mod = e.getModifierState('CapsLock');
          lastOsCapsRef.current = mod;
          if (mod !== capsLockActive) {
            setCapsLockActive(mod);
          }
        }
      } else if (typeof e.getModifierState === 'function') {
        const mod = e.getModifierState('CapsLock');
        if (lastOsCapsRef.current !== null && mod !== lastOsCapsRef.current) {
          lastOsCapsRef.current = mod;
          setCapsLockActive(mod);
        } else if (lastOsCapsRef.current === null) {
          lastOsCapsRef.current = mod;
          setCapsLockActive(mod);
        }
      }
    };
    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        isSpacePressedRef.current = false;
      }
      if (e.key === 'Alt') {
        isAltPressedRef.current = false;
        setIsAltPressed(false);
      }
      if (e.key === 'CapsLock') {
        const mod = typeof e.getModifierState === 'function' ? e.getModifierState('CapsLock') : null;
        if (mod !== null && capsStateAtKeyDownRef.current !== null && mod !== capsStateAtKeyDownRef.current) {
          lastOsCapsRef.current = mod;
          setCapsLockActive(mod);
        } else {
          setCapsLockActive(prev => !prev);
        }
        capsStateAtKeyDownRef.current = null;
      }
    };
    const handleWindowBlur = () => {
      isSpacePressedRef.current = false;
      isAltPressedRef.current = false;
      setIsAltPressed(false);
      onWindowBlurResetRef.current?.();
    };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleWindowBlur);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleWindowBlur);
    };
  }, [capsLockActive, activeTool]);

  // Smooth window panning
  useEffect(() => {
    if (!isPanning) return;
    isPanningRef.current = true;
    const handleWindowPointerMove = (e: PointerEvent) => {
      if (!e.isPrimary) return;
      applyLiveViewportTransform(
        {
          x: e.clientX - startPanRef.current.x,
          y: e.clientY - startPanRef.current.y,
        },
        zoomRef.current,
        true
      );
    };
    const handleWindowPointerUp = (e: PointerEvent) => {
      if (!e.isPrimary) return;
      if (e.button === 1 || e.button === 0 || e.type === 'pointercancel') {
        isPanningRef.current = false;
        setIsPanning(false);
        flushViewportFrame(false);
      }
    };
    window.addEventListener('pointermove', handleWindowPointerMove);
    window.addEventListener('pointerup', handleWindowPointerUp);
    window.addEventListener('pointercancel', handleWindowPointerUp);
    return () => {
      isPanningRef.current = false;
      window.removeEventListener('pointermove', handleWindowPointerMove);
      window.removeEventListener('pointerup', handleWindowPointerUp);
      window.removeEventListener('pointercancel', handleWindowPointerUp);
    };
  }, [isPanning, applyLiveViewportTransform, flushViewportFrame]);

  // Smooth window view-rotation gesture (rotate-view tool)
  useEffect(() => {
    if (!isRotatingView) return;
    isRotatingViewRef.current = true;
    const handleWindowPointerMove = (e: PointerEvent) => {
      if (!e.isPrimary) return;
      const drag = rotateViewDragRef.current;
      const rect = containerRef.current?.getBoundingClientRect();
      if (!drag || !rect) return;
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const curPointerAngle =
        Math.atan2(sy - drag.screenCenterY, sx - drag.screenCenterX) * (180 / Math.PI);
      const rawDelta = curPointerAngle - drag.startPointerAngle;
      const effDelta = drag.flipH !== drag.flipV ? -rawDelta : rawDelta;
      let nextRot = normalizeViewAngle(drag.startViewRot + effDelta);
      if (e.shiftKey) {
        nextRot = normalizeViewAngle(Math.round(nextRot / 15) * 15);
      } else if (Math.abs(nextRot) <= 1.5) {
        nextRot = 0;
      }
      const curRot = viewRotationRef.current;
      if (Math.abs(curRot - nextRot) > 1e-6 || !rotateViewDragRef.current) {
        drag.currentRot = nextRot;
      }
      drag.currentRot = nextRot;
      const nextPan = computeAnchoredPan(
        drag.docAnchor,
        { x: drag.screenCenterX, y: drag.screenCenterY },
        docRef.current.width,
        docRef.current.height,
        zoomRef.current,
        nextRot,
        drag.flipH,
        drag.flipV
      );
      prevExternalViewRef.current = { rot: nextRot, flipH: drag.flipH, flipV: drag.flipV };
      publishRotateHudAngle(Math.round(nextRot));
      applyLiveViewportTransform(nextPan, zoomRef.current, true, nextRot, drag.flipH, drag.flipV);
    };
    const handleWindowPointerUp = (e: PointerEvent) => {
      if (!e.isPrimary) return;
      if (rotateViewDragRef.current) {
        const drag = rotateViewDragRef.current;
        const finalRot = normalizeViewAngle(drag.currentRot);
        const finalPan = computeAnchoredPan(
          drag.docAnchor,
          { x: drag.screenCenterX, y: drag.screenCenterY },
          docRef.current.width,
          docRef.current.height,
          zoomRef.current,
          finalRot,
          drag.flipH,
          drag.flipV
        );
        rotateViewDragRef.current = null;
        isRotatingViewRef.current = false;
        if (viewportFrameRafRef.current !== null) {
          cancelAnimationFrame(viewportFrameRafRef.current);
          viewportFrameRafRef.current = null;
        }
        if (gestureSettleTimerRef.current !== null) {
          window.clearTimeout(gestureSettleTimerRef.current);
          gestureSettleTimerRef.current = null;
        }
        if (emittedViewRotSetRef.current.size > 24) {
          emittedViewRotSetRef.current.clear();
        }
        emittedViewRotSetRef.current.add(finalRot);
        viewRotationRef.current = finalRot;
        viewFlipHRef.current = drag.flipH;
        viewFlipVRef.current = drag.flipV;
        panRef.current = finalPan;
        prevExternalViewRef.current = { rot: finalRot, flipH: drag.flipH, flipV: drag.flipV };
        setIsRotatingView(false);
        publishRotateHudAngle(null);
        flushViewportFrame(false);
        onViewRotationChangeRef.current?.(finalRot);
      }
    };
    window.addEventListener('pointermove', handleWindowPointerMove);
    window.addEventListener('pointerup', handleWindowPointerUp);
    window.addEventListener('pointercancel', handleWindowPointerUp);
    return () => {
      isRotatingViewRef.current = false;
      window.removeEventListener('pointermove', handleWindowPointerMove);
      window.removeEventListener('pointerup', handleWindowPointerUp);
      window.removeEventListener('pointercancel', handleWindowPointerUp);
    };
  }, [isRotatingView, applyLiveViewportTransform, flushViewportFrame, containerRef, docRef]);

  // Convert client viewport coordinates to document coordinates using latest refs
  const getDocCoordsFromClient = useCallback(
    (clientX: number, clientY: number): { x: number; y: number } => {
      const rect = getContainerRect();
      if (!rect) return { x: 0, y: 0 };
      return screenToDoc(
        { x: clientX - rect.left, y: clientY - rect.top },
        docRef.current.width,
        docRef.current.height,
        panRef.current,
        zoomRef.current,
        viewRotationRef.current,
        viewFlipHRef.current,
        viewFlipVRef.current
      );
    },
    [docRef, getContainerRect]
  );

  const getDocCoords = useCallback(
    (e: { clientX: number; clientY: number }): { x: number; y: number } =>
      getDocCoordsFromClient(e.clientX, e.clientY),
    [getDocCoordsFromClient]
  );

  // Smooth exponential mouse-wheel zoom centered at pointer
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();

      const curZoom = zoomRef.current;
      const curPan = panRef.current;
      const zoomFactor = computeWheelZoomFactor(e.deltaY, e.deltaMode);
      if (Math.abs(zoomFactor - 1) < 1e-6) return;
      const newZoom = Math.max(0.05, Math.min(10, Number((curZoom * zoomFactor).toFixed(4))));

      const rect = container.getBoundingClientRect();
      const mouseX = e.clientX - rect.left;
      const mouseY = e.clientY - rect.top;

      const docAnchor = screenToDoc(
        { x: mouseX, y: mouseY },
        docRef.current.width,
        docRef.current.height,
        curPan,
        curZoom,
        viewRotationRef.current,
        viewFlipHRef.current,
        viewFlipVRef.current
      );
      const nextPan = computeAnchoredPan(
        docAnchor,
        { x: mouseX, y: mouseY },
        docRef.current.width,
        docRef.current.height,
        newZoom,
        viewRotationRef.current,
        viewFlipHRef.current,
        viewFlipVRef.current
      );

      applyLiveViewportTransform(nextPan, newZoom, true);
    };

    container.addEventListener('wheel', onWheel, { passive: false });
    return () => container.removeEventListener('wheel', onWheel);
  }, [applyLiveViewportTransform, containerRef, docRef]);

  const startRotateViewGesture = useCallback(
    (e: { clientX: number; clientY: number }): boolean => {
      const rect = refreshContainerRect() ?? getContainerRect();
      if (!rect) return false;
      const screenCx = rect.width * 0.5;
      const screenCy = rect.height * 0.5;
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const docAnchor = screenToDoc(
        { x: screenCx, y: screenCy },
        docRef.current.width,
        docRef.current.height,
        panRef.current,
        zoomRef.current,
        viewRotationRef.current,
        viewFlipHRef.current,
        viewFlipVRef.current
      );
      rotateViewDragRef.current = {
        screenCenterX: screenCx,
        screenCenterY: screenCy,
        docAnchor,
        startPointerAngle: Math.atan2(sy - screenCy, sx - screenCx) * (180 / Math.PI),
        startViewRot: viewRotationRef.current,
        currentRot: viewRotationRef.current,
        flipH: viewFlipHRef.current,
        flipV: viewFlipVRef.current,
      };
      isRotatingViewRef.current = true;
      setIsRotatingView(true);
      publishRotateHudAngle(Math.round(viewRotationRef.current));
      return true;
    },
    [docRef, getContainerRect, refreshContainerRect]
  );

  const handleZoomClick = useCallback(
    (e: { clientX: number; clientY: number; altKey?: boolean }) => {
      const factor = e.altKey ? 0.75 : 1.35;
      const newZoom = Math.max(0.1, Math.min(5, zoomRef.current * factor));
      const rect = getContainerRect();
      if (rect) {
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;
        const docAnchor = screenToDoc(
          { x: sx, y: sy },
          docRef.current.width,
          docRef.current.height,
          panRef.current,
          zoomRef.current,
          viewRotationRef.current,
          viewFlipHRef.current,
          viewFlipVRef.current
        );
        const nextPan = computeAnchoredPan(
          docAnchor,
          { x: sx, y: sy },
          docRef.current.width,
          docRef.current.height,
          newZoom,
          viewRotationRef.current,
          viewFlipHRef.current,
          viewFlipVRef.current
        );
        applyLiveViewportTransform(nextPan, newZoom, false);
      } else {
        requestExternalZoom(newZoom);
      }
    },
    [applyLiveViewportTransform, docRef, getContainerRect]
  );

  const handleTouchPointerDown = useCallback(
    (e: { pointerType: string; pointerId: number; clientX: number; clientY: number }): boolean => {
      if (e.pointerType !== 'touch') return false;
      const rect = refreshContainerRect() ?? getContainerRect();
      const pt = {
        x: e.clientX - (rect?.left ?? 0),
        y: e.clientY - (rect?.top ?? 0),
      };
      touchPointersRef.current.set(e.pointerId, pt);
      if (touchPointersRef.current.size >= 2) {
        if (!isMultiTouchGestureRef.current) {
          isMultiTouchGestureRef.current = true;
          isPanningRef.current = false;
          setIsPanning(false);
          onAbortTouchStrokeRef.current?.();
          const entries = Array.from(touchPointersRef.current.entries());
          const [p1Id, startP1] = entries[0];
          const [p2Id, startP2] = entries[1];
          multiTouchStateRef.current = {
            startTime: performance.now(),
            p1Id,
            p2Id,
            startP1: { ...startP1 },
            startP2: { ...startP2 },
            startPan: { ...panRef.current },
            startZoom: zoomRef.current,
            startRotation: viewRotationRef.current,
            flipH: viewFlipHRef.current,
            flipV: viewFlipVRef.current,
            rotationUnlocked: false,
            didTransform: false,
            maxFingerMove: 0,
          };
        }
        return true;
      }
      return false;
    },
    [getContainerRect, refreshContainerRect]
  );

  // Global touch-pointer tracking for multi-touch pinch/pan/rotate and 2-finger tap undo
  useEffect(() => {
    const handleTouchMove = (e: PointerEvent) => {
      if (e.pointerType !== 'touch' || !touchPointersRef.current.has(e.pointerId)) return;
      const rect = getContainerRect();
      const pt = {
        x: e.clientX - (rect?.left ?? 0),
        y: e.clientY - (rect?.top ?? 0),
      };
      touchPointersRef.current.set(e.pointerId, pt);

      const st = multiTouchStateRef.current;
      if (!isMultiTouchGestureRef.current || !st) return;
      const curP1 = touchPointersRef.current.get(st.p1Id);
      const curP2 = touchPointersRef.current.get(st.p2Id);
      if (!curP1 || !curP2) return;

      const d1 = Math.hypot(curP1.x - st.startP1.x, curP1.y - st.startP1.y);
      const d2 = Math.hypot(curP2.x - st.startP2.x, curP2.y - st.startP2.y);
      st.maxFingerMove = Math.max(st.maxFingerMove, d1, d2);
      if (st.maxFingerMove < 8 && !st.didTransform) return;

      st.didTransform = true;
      if (
        !st.rotationUnlocked &&
        shouldUnlockPinchRotation(st.startP1, st.startP2, curP1, curP2, 7)
      ) {
        st.rotationUnlocked = true;
      }

      const res = computeTwoFingerPinchTransform({
        startP1: st.startP1,
        startP2: st.startP2,
        curP1,
        curP2,
        docW: docRef.current.width,
        docH: docRef.current.height,
        startPan: st.startPan,
        startZoom: st.startZoom,
        startRotationDeg: st.startRotation,
        viewFlipH: st.flipH,
        viewFlipV: st.flipV,
        allowRotate: st.rotationUnlocked,
        minZoom: 0.05,
        maxZoom: 10,
      });

      prevExternalViewRef.current = { rot: res.viewRotation, flipH: st.flipH, flipV: st.flipV };
      applyLiveViewportTransform(res.pan, res.zoom, true, res.viewRotation, st.flipH, st.flipV);
      if (st.rotationUnlocked) {
        publishRotateHudAngle(Math.round(res.viewRotation));
      }
    };

    const handleTouchEnd = (e: PointerEvent) => {
      if (e.pointerType !== 'touch') return;
      touchPointersRef.current.delete(e.pointerId);
      if (!isMultiTouchGestureRef.current) return;
      if (touchPointersRef.current.size > 0) return;

      const st = multiTouchStateRef.current;
      multiTouchStateRef.current = null;
      isMultiTouchGestureRef.current = false;
      publishRotateHudAngle(null);

      if (
        st &&
        e.type !== 'pointercancel' &&
        !st.didTransform &&
        st.maxFingerMove < 12 &&
        performance.now() - st.startTime < 320
      ) {
        onTwoFingerUndoRef.current?.();
        return;
      }

      if (st?.didTransform) {
        const finalRot = normalizeViewAngle(viewRotationRef.current);
        if (st.rotationUnlocked) {
          if (emittedViewRotSetRef.current.size > 24) {
            emittedViewRotSetRef.current.clear();
          }
          emittedViewRotSetRef.current.add(finalRot);
        }
        flushViewportFrame(false);
        if (st.rotationUnlocked) {
          onViewRotationChangeRef.current?.(finalRot);
        }
      }
    };

    const handleTouchBlur = () => {
      touchPointersRef.current.clear();
      multiTouchStateRef.current = null;
      if (isMultiTouchGestureRef.current) {
        isMultiTouchGestureRef.current = false;
        publishRotateHudAngle(null);
      }
    };

    window.addEventListener('pointermove', handleTouchMove);
    window.addEventListener('pointerup', handleTouchEnd);
    window.addEventListener('pointercancel', handleTouchEnd);
    window.addEventListener('blur', handleTouchBlur);
    return () => {
      window.removeEventListener('pointermove', handleTouchMove);
      window.removeEventListener('pointerup', handleTouchEnd);
      window.removeEventListener('pointercancel', handleTouchEnd);
      window.removeEventListener('blur', handleTouchBlur);
    };
  }, [applyLiveViewportTransform, docRef, flushViewportFrame, getContainerRect]);

  // Derive inline artboard CSS transform from live refs so queued React renders never rewind an active zoom/pan
  const artboardCssTransform = computeCssArtboardTransform(
    document.width,
    document.height,
    panRef.current,
    zoomRef.current,
    viewRotationRef.current,
    viewFlipHRef.current,
    viewFlipVRef.current
  );

  const isGestureBusy =
    gestureSettleTimerRef.current !== null ||
    viewportFrameRafRef.current !== null ||
    isPanningRef.current ||
    isRotatingViewRef.current ||
    isMultiTouchGestureRef.current;

  return {
    pan,
    setPan,
    panRef,
    zoomRef,
    viewRotationRef,
    viewFlipHRef,
    viewFlipVRef,
    workspaceSize,
    workspaceSizeRef,
    isPanning,
    setIsPanning,
    isPanningRef,
    startPanRef,
    isRotatingView,
    isRotatingViewRef,
    isMultiTouchGestureRef,
    handleTouchPointerDown,
    isSpacePressedRef,
    isAltPressed,
    setIsAltPressed,
    isAltPressedRef,
    capsLockActive,
    applyLiveViewportTransform,
    getContainerRect,
    refreshContainerRect,
    getDocCoords,
    getDocCoordsFromClient,
    startRotateViewGesture,
    handleZoomClick,
    artboardCssTransform,
    isGestureBusy,
  };
}
