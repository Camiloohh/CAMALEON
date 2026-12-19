/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ToolSettings } from '../components/ToolOptionsBar';
import { INITIAL_DOC } from '../constants/initialProject';
import { ColorPaletteConfig, loadStoredPalettes, saveStoredPalettes } from '../constants/palettes';
import { isPenTool, isSelectionTool } from '../constants/shortcuts';
import {
  applyThemeToDocument,
  GeneralPreferences,
  loadStoredPreferences,
  loadStoredTheme,
  saveStoredPreferences,
  saveStoredTheme,
  ThemeConfig,
} from '../constants/theme';
import type { CompositorViewColorState } from '../engine/webgl/types';
import { shouldFreeTransformCancelOnToolChange } from '../state/editorMachines';
import { BUILTIN_BRUSHES, BrushPreset } from '../types/brushes';
import {
  CropBox,
  DocumentSettings,
  FreeTransformState,
  MirrorConfig,
  PenToolType,
  SelectionToolType,
  ShapeType,
  ToolType,
} from '../types/editor';
import type { GradientLayerData, GradientPreset, GradientToolSettings } from '../types/gradient';
import { loadColorManagementSettings, resolveCustomProfileBytes, saveColorManagementSettings } from '../utils/colorManagement/colorSettingsStore';
import { buildDisplayProof3DLut } from '../utils/colorManagement/lcmsService';
import type { ColorManagementSettings, EyedropperSampleTarget } from '../utils/colorManagement/types';
import { getNextCompositionGuide } from '../utils/compositionGuides';
import { createDefaultGradientData, scaleGradientData } from '../utils/gradientEngine';
import {
  addCustomGradientPreset,
  BUILTIN_GRADIENT_PRESETS,
  deleteCustomGradientPreset,
  duplicateGradientPreset,
  loadCustomGradientPresets,
  renameCustomGradientPreset,
  saveCustomGradientPresets,
} from '../utils/gradientPresets';
import { loadStoredSnapConfig, saveStoredSnapConfig, SnapConfig } from '../utils/snapping';
import { DEFAULT_STYLUS_DYNAMICS } from '../utils/stylusDynamics';
import { normalizeViewAngle } from '../utils/viewportTransform';

interface UseEditorToolPreferencesParams {
  doc: DocumentSettings;
  setActiveSelectionTool: React.Dispatch<React.SetStateAction<SelectionToolType>>;
  setFreeTransform: React.Dispatch<React.SetStateAction<FreeTransformState | null>>;
}

export function useEditorToolPreferences({
  doc,
  setActiveSelectionTool,
  setFreeTransform,
}: UseEditorToolPreferencesParams) {
  const [activeTool, setActiveTool] = useState<ToolType>('select');
  const [activePenTool, setActivePenTool] = useState<PenToolType>('pen');
  const [activeShape, setActiveShape] = useState<ShapeType>('rect');
  const [toolSettings, setToolSettings] = useState<ToolSettings>({
    brushSize: 24,
    brushHardness: 0,
    brushOpacity: 100,
    brushFlow: 100,
    brushSmoothing: 35,
    activeBrushId: 'round-soft',
    brushColor: '#90de4d',
    fillTolerance: 15,
    shapeFill: '#90de4d',
    shapeStroke: '#5a9c27',
    shapeStrokeWidth: 2,
    shapeLineCap: 'round',
    shapeSides: 5,
    fontFamily: 'Inter, sans-serif',
    fontSize: 32,
    fontWeight: 'bold',
    textAlign: 'left',
    textColor: '#0f172a',
    letterSpacing: 0,
    lineHeight: 1.25,
    wordSpacing: 0,
    textMode: 'point',
    cloneAligned: true,
    cloneSampleAllLayers: false,
    healingMode: 'spot',
    penFreeformSmoothing: 4,
    penAutoCloseFreeform: false,
    stylusDynamics: { ...DEFAULT_STYLUS_DYNAMICS },
  });

  const [customBrushes, setCustomBrushes] = useState<BrushPreset[]>(() => {
    try {
      const saved = localStorage.getItem('camaleon_custom_brushes');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // Ignore invalid localStorage payload
    }
    return [];
  });

  const allBrushPresets = React.useMemo(
    () => [...BUILTIN_BRUSHES, ...customBrushes],
    [customBrushes]
  );

  const activeBrushPreset = React.useMemo(
    () => allBrushPresets.find(b => b.id === toolSettings.activeBrushId) || BUILTIN_BRUSHES[0],
    [allBrushPresets, toolSettings.activeBrushId]
  );

  const persistCustomBrushes = useCallback((list: BrushPreset[]) => {
    try {
      localStorage.setItem('camaleon_custom_brushes', JSON.stringify(list));
    } catch {
      // Ignore quota errors cleanly
    }
  }, []);

  const handleSelectBrushPreset = useCallback((preset: BrushPreset) => {
    setToolSettings(prev => ({
      ...prev,
      activeBrushId: preset.id,
      brushHardness: preset.hardness,
      brushFlow: preset.defaultFlow !== undefined ? preset.defaultFlow : prev.brushFlow,
    }));
  }, []);

  const handleAddCustomBrushes = useCallback(
    (newBrushes: BrushPreset[]) => {
      setCustomBrushes(prev => {
        const next = [...newBrushes, ...prev];
        persistCustomBrushes(next);
        return next;
      });
    },
    [persistCustomBrushes]
  );

  const handleDeleteCustomBrush = useCallback(
    (brushId: string) => {
      setCustomBrushes(prev => {
        const next = prev.filter(b => b.id !== brushId);
        persistCustomBrushes(next);
        return next;
      });
      setToolSettings(prev =>
        prev.activeBrushId === brushId
          ? {
              ...prev,
              activeBrushId: BUILTIN_BRUSHES[0].id,
              brushHardness: BUILTIN_BRUSHES[0].hardness,
            }
          : prev
      );
    },
    [persistCustomBrushes]
  );

  const [gradientSettings, setGradientSettings] = useState<GradientToolSettings>(() => ({
    targetMode: 'layer',
    globalOpacity: 100,
    blendMode: 'normal',
    data: createDefaultGradientData(doc.width, doc.height),
  }));

  // The quick-apply vector belongs to the tool. Keep it relative to the active
  // canvas on resize or tab switches without changing any existing layer.
  const gradientSize = useRef({ width: doc.width, height: doc.height });
  useEffect(() => {
    const { width, height } = gradientSize.current;
    if (width === doc.width && height === doc.height) return;
    gradientSize.current = { width: doc.width, height: doc.height };
    setGradientSettings(prev => ({
      ...prev, data: scaleGradientData(prev.data, doc.width / width, doc.height / height),
    }));
  }, [doc.width, doc.height]);

  const [customGradientPresets, setCustomGradientPresets] = useState<GradientPreset[]>(() =>
    loadCustomGradientPresets()
  );

  const gradientPresets = React.useMemo(
    () => [...BUILTIN_GRADIENT_PRESETS, ...customGradientPresets],
    [customGradientPresets]
  );

  const handleUpdateGradientSettings = useCallback(
    (
      updater:
        | Partial<GradientToolSettings>
        | ((prev: GradientToolSettings) => GradientToolSettings)
    ) => {
      setGradientSettings(prev =>
        typeof updater === 'function' ? updater(prev) : { ...prev, ...updater }
      );
    },
    []
  );

  const handleSaveGradientPreset = useCallback(
    (name: string, data: GradientLayerData): GradientPreset => {
      const { presets, created } = addCustomGradientPreset(customGradientPresets, name, data);
      saveCustomGradientPresets(presets);
      setCustomGradientPresets(presets);
      return created;
    },
    [customGradientPresets]
  );

  const handleRenameGradientPreset = useCallback(
    (id: string, newName: string) => {
      const next = renameCustomGradientPreset(customGradientPresets, id, newName);
      saveCustomGradientPresets(next);
      setCustomGradientPresets(next);
    },
    [customGradientPresets]
  );

  const handleDuplicateGradientPreset = useCallback(
    (preset: GradientPreset): GradientPreset => {
      const { presets, created } = duplicateGradientPreset(customGradientPresets, preset);
      saveCustomGradientPresets(presets);
      setCustomGradientPresets(presets);
      return created;
    },
    [customGradientPresets]
  );

  const handleDeleteGradientPreset = useCallback(
    (id: string) => {
      const next = deleteCustomGradientPreset(customGradientPresets, id);
      saveCustomGradientPresets(next);
      setCustomGradientPresets(next);
    },
    [customGradientPresets]
  );

  const [generalPreferences, setGeneralPreferences] = useState<GeneralPreferences>(loadStoredPreferences);
  const [themeConfig, setThemeConfig] = useState<ThemeConfig>(loadStoredTheme);
  const [themePreview, setThemePreview] = useState<ThemeConfig | null>(null);
  const effectiveTheme = themePreview ?? themeConfig;

  useEffect(() => {
    applyThemeToDocument(effectiveTheme);
  }, [effectiveTheme]);

  const [customPalettes, setCustomPalettes] = useState<ColorPaletteConfig[]>(loadStoredPalettes);

  const handleSavePalettes = useCallback((updated: ColorPaletteConfig[]) => {
    const saved = saveStoredPalettes(updated);
    setCustomPalettes(saved);
  }, []);

  const [mirror, setMirror] = useState<MirrorConfig>(() => {
    const prefs = loadStoredPreferences();
    const th = loadStoredTheme();
    return {
      enabled: prefs.mirrorEnabled,
      axisX: Math.round(INITIAL_DOC.width / 2),
      orientation: 'vertical',
      color: th.mirrorColor,
      lineStyle: th.mirrorLineStyle,
      showAxis: prefs.showMirrorAxis,
      lockAxis: prefs.lockMirrorAxis,
    };
  });

  const [cropBox, setCropBox] = useState<CropBox>({
    x: 0,
    y: 0,
    width: INITIAL_DOC.width,
    height: INITIAL_DOC.height,
    aspectRatio: 'free',
  });

  useEffect(() => {
    if (activeTool === 'crop') {
      setCropBox(prev => ({
        x: 0,
        y: 0,
        width: doc.width,
        height: doc.height,
        aspectRatio: prev.aspectRatio || 'free',
      }));
    }
  }, [activeTool, doc.width, doc.height]);

  const [viewRotation, setViewRotation] = useState<number>(0);
  const [viewFlipH, setViewFlipH] = useState<boolean>(false);
  const [viewFlipV, setViewFlipV] = useState<boolean>(false);

  const handleViewRotationChange = useCallback((deg: number) => {
    setViewRotation(normalizeViewAngle(deg));
  }, []);

  const handleToggleFlipView = useCallback(() => {
    setViewFlipH(prev => !prev);
  }, []);

  const handleToggleFlipViewVertical = useCallback(() => {
    setViewFlipV(prev => !prev);
  }, []);

  const handleResetViewTransform = useCallback(() => {
    setViewRotation(0);
    setViewFlipH(false);
    setViewFlipV(false);
  }, []);

  const [snapConfig, setSnapConfig] = useState<SnapConfig>(loadStoredSnapConfig);

  const handleSaveSnapConfig = useCallback((newConfig: SnapConfig) => {
    setSnapConfig(newConfig);
    saveStoredSnapConfig(newConfig);
  }, []);

  const handleUpdateSnapConfig = useCallback((partial: Partial<SnapConfig>) => {
    setSnapConfig(prev => {
      const next = { ...prev, ...partial };
      saveStoredSnapConfig(next);
      return next;
    });
  }, []);

  const handleCycleCompositionGuide = useCallback(() => {
    setSnapConfig(prev => {
      const next = {
        ...prev,
        compositionGuide: getNextCompositionGuide(prev.compositionGuide || 'none'),
      };
      saveStoredSnapConfig(next);
      return next;
    });
  }, []);

  const [colorSettings, setColorSettings] = useState<ColorManagementSettings>(
    loadColorManagementSettings
  );
  const colorSettingsRef = useRef<ColorManagementSettings>(colorSettings);
  colorSettingsRef.current = colorSettings;
  const [lut3D, setLut3D] = useState<CompositorViewColorState['lut3D']>(null);

  const updateColorSettings = useCallback(
    (updater: (prev: ColorManagementSettings) => ColorManagementSettings) => {
      setColorSettings(prev => {
        const next = updater(prev);
        colorSettingsRef.current = next;
        saveColorManagementSettings(next);
        return next;
      });
    },
    []
  );

  useEffect(() => {
    const workingProfile =
      doc.workingProfile || doc.colorSpace || colorSettings.workingRgbProfile || 'srgb';
    const viewMode = colorSettings.viewColorMode;
    const sp = colorSettings.softProof;

    const isStandardSrgbManaged =
      viewMode === 'managed' && (workingProfile === 'srgb' || workingProfile === 'rec709');
    if (viewMode === 'unmanaged-raw' || isStandardSrgbManaged) {
      setLut3D(null);
      return;
    }

    let cancelled = false;
    const computeGamutCheck =
      viewMode === 'gamut-warning' ||
      (viewMode === 'soft-proof' && sp.gamutWarningEnabled);
    const useProof = viewMode === 'soft-proof' || viewMode === 'gamut-warning';
    const workingBytes = resolveCustomProfileBytes(
      workingProfile,
      colorSettings.customProfiles,
      doc.workingCustomIccBase64
    );
    const proofBytes = useProof
      ? resolveCustomProfileBytes(sp.profileId, colorSettings.customProfiles, sp.customIccBase64)
      : null;

    const signature = [
      workingProfile,
      doc.workingCustomIccBase64 ? doc.workingCustomIccBase64.slice(0, 16) : '',
      viewMode,
      useProof ? sp.profileId : '',
      useProof && sp.customIccBase64 ? sp.customIccBase64.slice(0, 16) : '',
      useProof ? sp.intent : colorSettings.renderingIntent,
      useProof ? sp.blackPointCompensation : colorSettings.blackPointCompensation,
      computeGamutCheck ? 'oog' : 'noog',
    ].join('|');

    buildDisplayProof3DLut({
      size: 17,
      workingSpec: {
        id: workingProfile,
        name: doc.workingProfileName,
        iccBytes: workingBytes,
      },
      displaySpec: { id: 'srgb' },
      proofSpec: useProof
        ? {
            id: sp.profileId,
            name: sp.customProfileName,
            iccBytes: proofBytes,
          }
        : null,
      intent: useProof ? sp.intent : colorSettings.renderingIntent,
      blackPointCompensation: useProof
        ? sp.blackPointCompensation
        : colorSettings.blackPointCompensation,
      computeGamutCheck,
    })
      .then(res => {
        if (!cancelled) {
          setLut3D({ data: res.data, size: res.size, signature });
        }
      })
      .catch(() => {
        if (!cancelled) setLut3D(null);
      });

    return () => {
      cancelled = true;
    };
  }, [
    doc.workingProfile,
    doc.colorSpace,
    doc.workingProfileName,
    doc.workingCustomIccBase64,
    colorSettings.workingRgbProfile,
    colorSettings.viewColorMode,
    colorSettings.renderingIntent,
    colorSettings.blackPointCompensation,
    colorSettings.customProfiles,
    colorSettings.softProof,
  ]);

  const colorView: CompositorViewColorState = React.useMemo(
    () => ({
      blendColorPolicy: doc.blendColorPolicy || colorSettings.blendColorPolicy,
      viewColorMode: colorSettings.viewColorMode,
      compareOriginal: colorSettings.compareOriginal,
      lut3D,
      gamutWarningColor: colorSettings.softProof.gamutWarningColor,
      colorVisionSimulation: colorSettings.softProof.colorVisionSimulation,
    }),
    [
      doc.blendColorPolicy,
      colorSettings.blendColorPolicy,
      colorSettings.viewColorMode,
      colorSettings.compareOriginal,
      colorSettings.softProof.gamutWarningColor,
      colorSettings.softProof.colorVisionSimulation,
      lut3D,
    ]
  );

  const handleSavePreferences = useCallback((newPrefs: GeneralPreferences) => {
    setGeneralPreferences(newPrefs);
    saveStoredPreferences(newPrefs);
    setMirror(m => ({
      ...m,
      enabled: newPrefs.mirrorEnabled,
      showAxis: newPrefs.showMirrorAxis,
      lockAxis: newPrefs.lockMirrorAxis,
    }));
  }, []);

  const handleSaveTheme = useCallback((newTheme: ThemeConfig) => {
    setThemePreview(null);
    setThemeConfig(newTheme);
    saveStoredTheme(newTheme);
    setMirror(m => ({
      ...m,
      color: newTheme.mirrorColor,
      lineStyle: newTheme.mirrorLineStyle,
    }));
  }, []);

  const handleToggleMirror = useCallback(() => {
    setMirror(m => {
      const next = !m.enabled;
      setGeneralPreferences(gp => {
        const updated = { ...gp, mirrorEnabled: next };
        saveStoredPreferences(updated);
        return updated;
      });
      return { ...m, enabled: next };
    });
  }, []);

  const handleSelectTool = useCallback(
    (nextTool: ToolType) => {
      setActiveTool(nextTool);
      if (isSelectionTool(nextTool)) {
        setActiveSelectionTool(nextTool);
      }
      if (isPenTool(nextTool)) {
        setActivePenTool(nextTool);
      }
      setFreeTransform(prev => (shouldFreeTransformCancelOnToolChange(prev, nextTool) ? null : prev));
    },
    [setActiveSelectionTool, setFreeTransform]
  );

  const handleToggleSoftProof = useCallback(
    () =>
      updateColorSettings(prev => ({
        ...prev,
        viewColorMode: prev.viewColorMode === 'soft-proof' ? 'managed' : 'soft-proof',
        softProof: {
          ...prev.softProof,
          enabled: prev.viewColorMode !== 'soft-proof',
        },
      })),
    [updateColorSettings]
  );

  const handleToggleGamutWarning = useCallback(
    () =>
      updateColorSettings(prev => ({
        ...prev,
        viewColorMode: prev.viewColorMode === 'gamut-warning' ? 'managed' : 'gamut-warning',
      })),
    [updateColorSettings]
  );

  const handleToggleCompareOriginal = useCallback(
    () =>
      updateColorSettings(prev => ({
        ...prev,
        compareOriginal: !prev.compareOriginal,
      })),
    [updateColorSettings]
  );

  const handleToggleRawUnmanaged = useCallback(
    () =>
      updateColorSettings(prev => ({
        ...prev,
        viewColorMode: prev.viewColorMode === 'unmanaged-raw' ? 'managed' : 'unmanaged-raw',
      })),
    [updateColorSettings]
  );

  const handleChangeEyedropperTarget = useCallback(
    (target: EyedropperSampleTarget) =>
      updateColorSettings(prev => ({ ...prev, eyedropperTarget: target })),
    [updateColorSettings]
  );

  const handleUpdateToolSettingsPartial = useCallback(
    (s: Partial<ToolSettings>) => setToolSettings(prev => ({ ...prev, ...s })),
    []
  );

  const handleUpdateCropBoxPartial = useCallback(
    (upd: Partial<CropBox>) => setCropBox(prev => ({ ...prev, ...upd })),
    []
  );

  const handleUpdateMirrorPartial = useCallback(
    (upd: Partial<MirrorConfig>) => setMirror(m => ({ ...m, ...upd })),
    []
  );

  return {
    activeTool,
    setActiveTool,
    activePenTool,
    setActivePenTool,
    activeShape,
    setActiveShape,
    toolSettings,
    setToolSettings,
    allBrushPresets,
    activeBrushPreset,
    handleSelectBrushPreset,
    handleAddCustomBrushes,
    handleDeleteCustomBrush,
    gradientSettings,
    setGradientSettings,
    gradientPresets,
    handleUpdateGradientSettings,
    handleSaveGradientPreset,
    handleRenameGradientPreset,
    handleDuplicateGradientPreset,
    handleDeleteGradientPreset,
    generalPreferences,
    themeConfig,
    setThemePreview,
    effectiveTheme,
    customPalettes,
    handleSavePalettes,
    handleSavePreferences,
    handleSaveTheme,
    mirror,
    setMirror,
    handleToggleMirror,
    handleUpdateMirrorPartial,
    cropBox,
    setCropBox,
    handleUpdateCropBoxPartial,
    viewRotation,
    setViewRotation,
    viewFlipH,
    setViewFlipH,
    viewFlipV,
    setViewFlipV,
    handleViewRotationChange,
    handleToggleFlipView,
    handleToggleFlipViewVertical,
    handleResetViewTransform,
    snapConfig,
    handleSaveSnapConfig,
    handleUpdateSnapConfig,
    handleCycleCompositionGuide,
    colorSettings,
    colorSettingsRef,
    colorView,
    updateColorSettings,
    handleSelectTool,
    handleToggleSoftProof,
    handleToggleGamutWarning,
    handleToggleCompareOriginal,
    handleToggleRawUnmanaged,
    handleChangeEyedropperTarget,
    handleUpdateToolSettingsPartial,
  };
}
