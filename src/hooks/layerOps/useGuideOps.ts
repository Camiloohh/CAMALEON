/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback } from 'react';
import { DocumentSettings, Layer, SerializedSelectionSnapshot } from '../../types/editor';
import { TileSurfaceDelta } from '../../engine/TiledSurface';
import { GuideLine, GuideOrientation, createGuide, moveGuide, removeGuide } from '../../utils/guides';

export interface UseGuideOpsParams {
  docRef: React.MutableRefObject<DocumentSettings>;
  layersRef: React.MutableRefObject<Layer[]>;
  setDoc: React.Dispatch<React.SetStateAction<DocumentSettings>>;
  pushHistory: (
    actionName: string,
    newLayers: Layer[],
    newDoc?: DocumentSettings,
    deltas?: TileSurfaceDelta[],
    selectionOverride?: SerializedSelectionSnapshot | null
  ) => void;
}

export function useGuideOps({ docRef, layersRef, setDoc, pushHistory }: UseGuideOpsParams) {
  const handleAddGuide = useCallback(
    (orientation: GuideOrientation, position: number, color?: string) => {
      const prevGuides: GuideLine[] = docRef.current.guides || [];
      const nextGuides = [...prevGuides, createGuide(orientation, position, color)];
      const nextDoc = { ...docRef.current, guides: nextGuides };
      setDoc(nextDoc);
      pushHistory(
        orientation === 'vertical' ? 'Añadir Guía Vertical' : 'Añadir Guía Horizontal',
        layersRef.current,
        nextDoc
      );
    },
    [docRef, layersRef, setDoc, pushHistory]
  );

  const handleUpdateGuide = useCallback(
    (guideId: string, nextPosition: number) => {
      const prevGuides: GuideLine[] = docRef.current.guides || [];
      const nextGuides = moveGuide(prevGuides, guideId, nextPosition);
      const nextDoc = { ...docRef.current, guides: nextGuides };
      setDoc(nextDoc);
      pushHistory('Mover Guía', layersRef.current, nextDoc);
    },
    [docRef, layersRef, setDoc, pushHistory]
  );

  const handleRemoveGuide = useCallback(
    (guideId: string) => {
      const prevGuides: GuideLine[] = docRef.current.guides || [];
      const nextGuides = removeGuide(prevGuides, guideId);
      const nextDoc = { ...docRef.current, guides: nextGuides };
      setDoc(nextDoc);
      pushHistory('Eliminar Guía', layersRef.current, nextDoc);
    },
    [docRef, layersRef, setDoc, pushHistory]
  );

  const handleClearGuides = useCallback(() => {
    const prevGuides: GuideLine[] = docRef.current.guides || [];
    if (prevGuides.length === 0) return;
    const nextDoc = { ...docRef.current, guides: [] };
    setDoc(nextDoc);
    pushHistory('Borrar Todas las Guías', layersRef.current, nextDoc);
  }, [docRef, layersRef, setDoc, pushHistory]);

  return {
    handleAddGuide,
    handleUpdateGuide,
    handleRemoveGuide,
    handleClearGuides,
  };
}
