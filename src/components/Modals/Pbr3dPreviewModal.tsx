/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import {
  Box,
  ChevronDown,
  ChevronUp,
  Circle,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Upload,
  X,
} from 'lucide-react';
import type { DocumentSettings, Layer } from '../../types/editor';
import { surfaceStore } from '../../engine/SurfaceStore';
import { buildPbrSourceFromLayer } from '../../pbr';
import {
  DEFAULT_PBR_PREVIEW_PARAMS,
  PBR_LIGHTING_RIGS,
  PBR_MESH_OPTIONS,
  clampPbrPreviewParams,
  resolvePbrLayerSlots,
  type PbrPreviewLightingPreset,
  type PbrPreviewMeshType,
  type PbrPreviewParams,
  type PbrPreviewSlotKey,
} from '../../pbr/pbrPreviewConfig';
import { RangeSlider } from '../Common/RangeSlider';
import { StyledSelect } from '../Common/StyledSelect';
import { useI18n } from '../../i18n/useI18n';

interface Pbr3dPreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  document: DocumentSettings;
  layers: Layer[];
  activeLayerId: string;
}

const SLOT_LABELS: Record<PbrPreviewSlotKey, string> = {
  albedo: 'Albedo',
  normal: 'Normal',
  roughness: 'Roughness',
  ao: 'AO',
  height: 'Height',
  metallic: 'Metallic',
};

const LIGHTING_LIST: PbrPreviewLightingPreset[] = [
  'studio',
  'warm-sunset',
  'cool-overcast',
  'dramatic-rim',
];

const MESH_EN_MAP: Record<PbrPreviewMeshType, string> = {
  sphere: 'Sphere',
  cube: 'Cube',
  cylinder: 'Cylinder',
  plane: 'Plane',
  torus: 'Torus',
};

const LIGHTING_EN_MAP: Record<PbrPreviewLightingPreset, string> = {
  studio: 'Studio',
  'warm-sunset': 'Sunset',
  'cool-overcast': 'Overcast',
  'dramatic-rim': 'Dramatic Rim',
};

function detectSoftwareGl(gl: WebGLRenderingContext | WebGL2RenderingContext): boolean {
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = String(
      ext
        ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)
        : gl.getParameter(gl.RENDERER) || ''
    );
    return /SwiftShader|llvmpipe|Software|Basic Render|ANGLE \(Google, Vulkan/i.test(renderer);
  } catch {
    return false;
  }
}

function buildPrimitiveGeometry(meshType: PbrPreviewMeshType): THREE.BufferGeometry {
  let geom: THREE.BufferGeometry;
  switch (meshType) {
    case 'cube':
      geom = new THREE.BoxGeometry(1.45, 1.45, 1.45, 32, 32, 32);
      break;
    case 'cylinder':
      geom = new THREE.CylinderGeometry(0.85, 0.85, 1.65, 64, 24);
      break;
    case 'plane':
      geom = new THREE.PlaneGeometry(2.1, 2.1, 72, 72);
      break;
    case 'torus':
      geom = new THREE.TorusGeometry(0.72, 0.3, 40, 88);
      break;
    case 'sphere':
    default:
      geom = new THREE.SphereGeometry(0.98, 72, 54);
      break;
  }
  const uv = geom.getAttribute('uv');
  if (uv && !geom.getAttribute('uv1')) {
    geom.setAttribute('uv1', uv.clone());
  }
  return geom;
}

function createProceduralFallbackAlbedo(maxAnisotropy: number): THREE.DataTexture {
  const size = 256;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const cell = ((x >> 5) + (y >> 5)) & 1;
      const v = cell ? 182 : 148;
      data[idx] = v;
      data[idx + 1] = v + 2;
      data[idx + 2] = v + 5;
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

function buildTextureFromRgba(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  isColor: boolean,
  uvScale: number,
  maxAnisotropy: number
): THREE.DataTexture {
  // Flip vertically once on CPU so top-left 2D canvas coordinates match Three.js UVs
  const clampedW = Math.min(width, 2048);
  const clampedH = Math.min(height, 2048);
  const out = new Uint8Array(clampedW * clampedH * 4);

  if (clampedW === width && clampedH === height) {
    for (let y = 0; y < clampedH; y++) {
      const srcY = height - 1 - y;
      const srcStart = srcY * width * 4;
      out.set(rgba.subarray(srcStart, srcStart + width * 4), y * width * 4);
    }
  } else {
    for (let y = 0; y < clampedH; y++) {
      const sy = Math.min(height - 1, Math.floor(((clampedH - 1 - y) / clampedH) * height));
      for (let x = 0; x < clampedW; x++) {
        const sx = Math.min(width - 1, Math.floor((x / clampedW) * width));
        const sp = (sy * width + sx) * 4;
        const dp = (y * clampedW + x) * 4;
        out[dp] = rgba[sp];
        out[dp + 1] = rgba[sp + 1];
        out[dp + 2] = rgba[sp + 2];
        out[dp + 3] = rgba[sp + 3];
      }
    }
  }

  const tex = new THREE.DataTexture(out, clampedW, clampedH, THREE.RGBAFormat);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(uvScale, uvScale);
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

export const Pbr3dPreviewModal: React.FC<Pbr3dPreviewModalProps> = ({
  isOpen,
  onClose,
  document: doc,
  layers,
  activeLayerId,
}) => {
  const { locale, tr } = useI18n();
  const mountRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [params, setParams] = useState<PbrPreviewParams>(DEFAULT_PBR_PREVIEW_PARAMS);
  const [dockOpen, setDockOpen] = useState(true);
  const [customModelName, setCustomModelName] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [glError, setGlError] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  const autoSlots = useMemo(
    () => resolvePbrLayerSlots(layers, activeLayerId),
    [layers, activeLayerId]
  );
  const [slotOverrides, setSlotOverrides] = useState<Partial<Record<PbrPreviewSlotKey, string>>>({});

  const effectiveSlots = useMemo(() => {
    const pick = (key: PbrPreviewSlotKey): string | null => {
      if (slotOverrides[key] === '__none__') return null;
      if (slotOverrides[key] && layers.some(l => l.id === slotOverrides[key])) {
        return slotOverrides[key]!;
      }
      return autoSlots[key];
    };
    return {
      albedo: pick('albedo'),
      normal: pick('normal'),
      roughness: pick('roughness'),
      ao: pick('ao'),
      height: pick('height'),
      metallic: pick('metallic'),
    };
  }, [autoSlots, layers, slotOverrides]);

  const layerOptions = useMemo(
    () => [
      { value: '__none__', label: tr('Ninguna', 'None') },
      ...layers
        .filter(l => l.type !== 'group' && l.type !== 'empty')
        .map(l => ({ value: l.id, label: l.name })),
    ],
    [layers, tr]
  );

  // Refs for Three.js live scene graph (isolated from React render tree)
  const sceneCtxRef = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    material: THREE.MeshStandardMaterial;
    targetGroup: THREE.Group;
    customRoot: THREE.Object3D | null;
    hemiLight: THREE.HemisphereLight;
    keyLight: THREE.DirectionalLight;
    rimLight: THREE.DirectionalLight;
    shadowPlane: THREE.Mesh;
    maxAnisotropy: number;
    isSoftwareGl: boolean;
    textures: Partial<Record<PbrPreviewSlotKey, THREE.Texture>>;
    fallbackTex: THREE.DataTexture;
    requestRender: () => void;
    resizeObserver: ResizeObserver;
  } | null>(null);

  const updateParams = useCallback((patch: Partial<PbrPreviewParams>) => {
    setParams(prev => clampPbrPreviewParams(patch, prev));
  }, []);

  // Keyboard shortcut: H collapses dock, R resets camera, Escape closes modal
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key.toLowerCase() === 'h') {
        e.preventDefault();
        setDockOpen(v => !v);
      } else if (e.key.toLowerCase() === 'r') {
        const ctx = sceneCtxRef.current;
        if (!ctx) return;
        ctx.camera.position.set(1.45, 1.15, 2.75);
        ctx.controls.target.set(0, 0, 0);
        ctx.controls.update();
        ctx.requestRender();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  // Mount Three.js renderer + RoomEnvironment once while modal is open
  useEffect(() => {
    if (!isOpen || !mountRef.current) return;
    const host = mountRef.current;
    host.innerHTML = '';

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: 'high-performance',
        alpha: false,
      });
    } catch {
      setGlError(tr('WebGL2 no está disponible en este dispositivo.', 'WebGL2 is not available on this device.'));
      return;
    }

    const isSoftwareGl = detectSoftwareGl(renderer.getContext());
    if (isSoftwareGl) {
      renderer.setPixelRatio(1);
    } else {
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = PBR_LIGHTING_RIGS.studio.exposure;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.setAttribute('data-testid', 'pbr-3d-canvas');
    host.appendChild(renderer.domElement);

    const maxAnisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy() || 1);

    const scene = new THREE.Scene();
    const initialRig = PBR_LIGHTING_RIGS.studio;
    scene.background = new THREE.Color(initialRig.backgroundHex);
    scene.fog = new THREE.Fog(initialRig.fogHex, 4.2, 9.8);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    scene.environmentIntensity = initialRig.envIntensity;
    roomEnv.dispose();
    pmrem.dispose();

    const width = Math.max(320, host.clientWidth || 900);
    const height = Math.max(240, host.clientHeight || 540);
    renderer.setSize(width, height, false);

    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 60);
    camera.position.set(1.45, 1.15, 2.75);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.minDistance = 1.4;
    controls.maxDistance = 8.5;
    controls.target.set(0, 0, 0);
    controls.update();

    const hemiLight = new THREE.HemisphereLight(
      initialRig.hemiSkyHex,
      initialRig.hemiGroundHex,
      initialRig.hemiIntensity
    );
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(initialRig.keyColorHex, initialRig.keyIntensity);
    keyLight.position.set(...initialRig.keyPosition);
    keyLight.castShadow = !isSoftwareGl;
    if (keyLight.castShadow) {
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.near = 0.5;
      keyLight.shadow.camera.far = 16;
      keyLight.shadow.radius = 4;
      keyLight.shadow.bias = -0.0005;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(initialRig.rimColorHex, initialRig.rimIntensity);
    rimLight.position.set(...initialRig.rimPosition);
    scene.add(rimLight);

    // Soft studio cyclorama floor blended into background fog
    const planeGeo = new THREE.CircleGeometry(14, 64);
    const planeMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(initialRig.backgroundHex).multiplyScalar(1.08),
      roughness: 0.94,
      metalness: 0.0,
    });
    const shadowPlane = new THREE.Mesh(planeGeo, planeMat);
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = -1.28;
    shadowPlane.receiveShadow = !isSoftwareGl;
    scene.add(shadowPlane);

    const fallbackTex = createProceduralFallbackAlbedo(maxAnisotropy);
    const material = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#ffffff'),
      map: fallbackTex,
      roughness: DEFAULT_PBR_PREVIEW_PARAMS.roughnessScale,
      metalness: DEFAULT_PBR_PREVIEW_PARAMS.metalness,
      normalScale: new THREE.Vector2(1, 1),
      displacementScale: 0,
      displacementBias: 0,
      side: THREE.DoubleSide,
    });

    const targetGroup = new THREE.Group();
    const initialGeom = buildPrimitiveGeometry(DEFAULT_PBR_PREVIEW_PARAMS.mesh);
    const initialMesh = new THREE.Mesh(initialGeom, material);
    initialMesh.castShadow = !isSoftwareGl;
    initialMesh.receiveShadow = !isSoftwareGl;
    targetGroup.add(initialMesh);
    scene.add(targetGroup);

    // On-demand coalesced rendering loop (no 60fps spin on idle)
    let rafId: number | null = null;
    let alive = true;
    const renderFrame = () => {
      rafId = null;
      if (!alive) return;
      if (controls.enableDamping) {
        const moved = controls.update();
        if (moved) scheduleRender();
      }
      renderer.render(scene, camera);
    };

    const scheduleRender = () => {
      if (!alive || rafId !== null) return;
      rafId = window.requestAnimationFrame(renderFrame);
    };

    const onControlsChange = () => scheduleRender();
    controls.addEventListener('change', onControlsChange);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setGlError(tr('Se perdió el contexto WebGL del visor 3D.', 'Lost the 3D viewer WebGL context.'));
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);

    const resizeObserver = new ResizeObserver(entries => {
      for (const entry of entries) {
        const w = Math.max(200, Math.floor(entry.contentRect.width));
        const h = Math.max(160, Math.floor(entry.contentRect.height));
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h, false);
        scheduleRender();
      }
    });
    resizeObserver.observe(host);

    sceneCtxRef.current = {
      renderer,
      scene,
      camera,
      controls,
      material,
      targetGroup,
      customRoot: null,
      hemiLight,
      keyLight,
      rimLight,
      shadowPlane,
      maxAnisotropy,
      isSoftwareGl,
      textures: {},
      fallbackTex,
      requestRender: scheduleRender,
      resizeObserver,
    };

    scheduleRender();
    setGlError(null);

    return () => {
      alive = false;
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      controls.removeEventListener('change', onControlsChange);
      controls.dispose();
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);

      targetGroup.traverse(obj => {
        if (obj instanceof THREE.Mesh) obj.geometry.dispose();
      });
      planeGeo.dispose();
      planeMat.dispose();
      material.dispose();
      fallbackTex.dispose();
      envTarget.dispose();
      if (sceneCtxRef.current?.textures) {
        Object.values(sceneCtxRef.current.textures).forEach(t => t?.dispose());
      }
      renderer.dispose();
      sceneCtxRef.current = null;
      host.innerHTML = '';
    };
  }, [isOpen]);

  // Swap primitive geometry when mesh selector changes (unless custom model is active)
  useEffect(() => {
    const ctx = sceneCtxRef.current;
    if (!ctx || customModelName) return;

    while (ctx.targetGroup.children.length > 0) {
      const child = ctx.targetGroup.children[0];
      ctx.targetGroup.remove(child);
      if (child instanceof THREE.Mesh) child.geometry.dispose();
    }
    const geom = buildPrimitiveGeometry(params.mesh);
    const mesh = new THREE.Mesh(geom, ctx.material);
    mesh.castShadow = !ctx.isSoftwareGl;
    mesh.receiveShadow = !ctx.isSoftwareGl;
    if (params.mesh === 'plane') {
      mesh.rotation.x = -0.35;
    }
    ctx.targetGroup.add(mesh);
    ctx.requestRender();
  }, [params.mesh, customModelName, isOpen]);

  // Apply lighting rig & material scalar properties
  useEffect(() => {
    const ctx = sceneCtxRef.current;
    if (!ctx) return;

    const rig = PBR_LIGHTING_RIGS[params.lighting];
    ctx.scene.background = new THREE.Color(rig.backgroundHex);
    ctx.scene.fog = new THREE.Fog(rig.fogHex, 4.2, 9.8);
    ctx.scene.environmentIntensity = rig.envIntensity;
    ctx.renderer.toneMappingExposure = rig.exposure;
    if (ctx.shadowPlane.material instanceof THREE.MeshStandardMaterial) {
      ctx.shadowPlane.material.color.set(rig.backgroundHex).multiplyScalar(1.08);
    }

    ctx.hemiLight.color.set(rig.hemiSkyHex);
    ctx.hemiLight.groundColor.set(rig.hemiGroundHex);
    ctx.hemiLight.intensity = rig.hemiIntensity;

    ctx.keyLight.color.set(rig.keyColorHex);
    ctx.keyLight.intensity = rig.keyIntensity;
    ctx.keyLight.position.set(...rig.keyPosition);

    ctx.rimLight.color.set(rig.rimColorHex);
    ctx.rimLight.intensity = rig.rimIntensity;
    ctx.rimLight.position.set(...rig.rimPosition);

    ctx.material.roughness = params.roughnessScale;
    ctx.material.metalness = params.metalness;
    // BoxGeometry has split vertices per face, so disable vertex displacement on cube to avoid open edge seams
    const allowDisplacement = Boolean(ctx.material.displacementMap) && (Boolean(customModelName) || params.mesh !== 'cube');
    const effDisp = allowDisplacement ? params.displacementScale : 0;
    ctx.material.displacementScale = effDisp;
    ctx.material.displacementBias = -effDisp * 0.5;
    const ny = params.normalConvention === 'directx' ? -params.normalScale : params.normalScale;
    ctx.material.normalScale.set(params.normalScale, ny);

    Object.values(ctx.textures).forEach(tex => {
      if (tex) {
        tex.repeat.set(params.uvScale, params.uvScale);
        tex.needsUpdate = true;
      }
    });
    ctx.material.needsUpdate = true;
    ctx.requestRender();
  }, [customModelName, params, isOpen]);

  // Rebuild PBR textures from active document layers when auto-sync or manual refresh runs
  const syncTextures = useCallback(() => {
    const ctx = sceneCtxRef.current;
    if (!ctx) return;

    const slotEntries = Object.entries(effectiveSlots) as Array<[PbrPreviewSlotKey, string | null]>;
    for (const [slotKey, layerId] of slotEntries) {
      const prevTex = ctx.textures[slotKey];
      if (prevTex) {
        prevTex.dispose();
        delete ctx.textures[slotKey];
      }

      if (!layerId) {
        if (slotKey === 'albedo') ctx.material.map = ctx.fallbackTex;
        else if (slotKey === 'normal') ctx.material.normalMap = null;
        else if (slotKey === 'roughness') ctx.material.roughnessMap = null;
        else if (slotKey === 'ao') ctx.material.aoMap = null;
        else if (slotKey === 'height') ctx.material.displacementMap = null;
        else if (slotKey === 'metallic') ctx.material.metalnessMap = null;
        continue;
      }

      const layer = layers.find(l => l.id === layerId);
      if (!layer) continue;

      const src = buildPbrSourceFromLayer(layer, surfaceStore);
      if (!src) {
        if (slotKey === 'albedo') ctx.material.map = ctx.fallbackTex;
        continue;
      }

      const isColor = slotKey === 'albedo';
      const tex = buildTextureFromRgba(
        src.rgba,
        src.width,
        src.height,
        isColor,
        params.uvScale,
        ctx.maxAnisotropy
      );
      ctx.textures[slotKey] = tex;

      if (slotKey === 'albedo') ctx.material.map = tex;
      else if (slotKey === 'normal') ctx.material.normalMap = tex;
      else if (slotKey === 'roughness') ctx.material.roughnessMap = tex;
      else if (slotKey === 'ao') ctx.material.aoMap = tex;
      else if (slotKey === 'height') ctx.material.displacementMap = tex;
      else if (slotKey === 'metallic') ctx.material.metalnessMap = tex;
    }

    const allowDisp =
      Boolean(ctx.material.displacementMap) && (Boolean(customModelName) || params.mesh !== 'cube');
    const effDisp = allowDisp ? params.displacementScale : 0;
    ctx.material.displacementScale = effDisp;
    ctx.material.displacementBias = -effDisp * 0.5;
    ctx.material.needsUpdate = true;
    ctx.requestRender();
  }, [customModelName, effectiveSlots, layers, params.displacementScale, params.mesh, params.uvScale]);

  useEffect(() => {
    if (!isOpen || !params.autoSync) return;
    syncTextures();
  }, [isOpen, params.autoSync, layers, effectiveSlots, refreshTick, syncTextures]);

  const handleImportModel = useCallback(async (file: File) => {
    const ctx = sceneCtxRef.current;
    if (!ctx) return;
    setLoadError(null);

    try {
      const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
      let root: THREE.Object3D;

      if (ext === 'obj') {
        const text = await file.text();
        root = new OBJLoader().parse(text);
      } else if (ext === 'glb' || ext === 'gltf') {
        const buf = await file.arrayBuffer();
        const gltf = await new GLTFLoader().parseAsync(buf, '');
        root = gltf.scene;
      } else {
        setLoadError(tr('Formato no soportado. Usa archivos .obj, .glb o .gltf.', 'Unsupported format. Use .obj, .glb, or .gltf files.'));
        return;
      }

      // Normalize imported model scale and recenter at origin
      const box = new THREE.Box3().setFromObject(root);
      const size = new THREE.Vector3();
      const center = new THREE.Vector3();
      box.getSize(size);
      box.getCenter(center);
      const maxDim = Math.max(size.x, size.y, size.z, 0.001);
      const scale = 1.9 / maxDim;
      root.scale.setScalar(scale);
      root.position.sub(center.multiplyScalar(scale));

      root.traverse(obj => {
        if (obj instanceof THREE.Mesh) {
          obj.material = ctx.material;
          obj.castShadow = !ctx.isSoftwareGl;
          obj.receiveShadow = !ctx.isSoftwareGl;
          const uv = obj.geometry.getAttribute('uv');
          if (uv && !obj.geometry.getAttribute('uv1')) {
            obj.geometry.setAttribute('uv1', uv.clone());
          }
        }
      });

      while (ctx.targetGroup.children.length > 0) {
        const child = ctx.targetGroup.children[0];
        ctx.targetGroup.remove(child);
        child.traverse(o => {
          if (o instanceof THREE.Mesh) o.geometry.dispose();
        });
      }
      ctx.targetGroup.add(root);
      ctx.customRoot = root;
      setCustomModelName(file.name);
      ctx.requestRender();
    } catch {
      setLoadError(tr('No se pudo cargar el modelo 3D. Comprueba que el archivo sea válido.', 'Could not load the 3D model. Verify the file is valid.'));
    }
  }, [tr]);

  if (!isOpen) return null;

  const activeSlotCount = (Object.values(effectiveSlots) as Array<string | null>).filter(Boolean).length;

  return (
    <div
      className="fixed inset-0 z-[120] flex flex-col bg-[#14171c] text-neutral-100 select-none"
      role="dialog"
      aria-modal="true"
      aria-label={tr('Vista previa 3D PBR', '3D PBR Preview')}
      data-testid="pbr-3d-modal"
    >
      {/* Slim top bar — opaque solid chrome (zero backdrop-filter over WebGL) */}
      <header className="flex items-center justify-between gap-3 px-4 h-12 shrink-0 bg-[#1a1e24] border-b border-white/10">
        <div className="flex items-center gap-2.5 min-w-0">
          <Box className="w-4 h-4 text-[var(--camaleon-accent)] shrink-0" />
          <h2 className="text-sm font-semibold tracking-tight truncate">
            {tr('Vista previa 3D PBR', '3D PBR Preview')}
          </h2>
          <span className="text-xs text-neutral-400 truncate hidden sm:inline">
            {doc.name} · {activeSlotCount} {tr('mapas enlazados', 'linked maps')}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              syncTextures();
              setRefreshTick(t => t + 1);
            }}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium bg-white/8 hover:bg-white/14 text-neutral-100 transition-colors cursor-pointer whitespace-nowrap"
            title={tr('Actualizar texturas desde las capas', 'Refresh textures from layers')}
            data-testid="pbr-3d-refresh"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            {tr('Sincronizar', 'Sync')}
          </button>
          <button
            type="button"
            onClick={() => {
              const ctx = sceneCtxRef.current;
              if (!ctx) return;
              ctx.camera.position.set(1.45, 1.15, 2.75);
              ctx.controls.target.set(0, 0, 0);
              ctx.controls.update();
              ctx.requestRender();
            }}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium bg-white/8 hover:bg-white/14 text-neutral-100 transition-colors cursor-pointer whitespace-nowrap"
            title={tr('Restablecer cámara (R)', 'Reset camera (R)')}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            {tr('Cámara', 'Camera')}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md hover:bg-white/12 text-neutral-300 hover:text-white transition-colors cursor-pointer"
            aria-label={tr('Cerrar vista previa 3D', 'Close 3D preview')}
            data-testid="pbr-3d-close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Isolated WebGL2 Three.js viewport */}
      <div className="relative flex-1 min-h-0 overflow-hidden bg-[#191d23]">
        <div ref={mountRef} className="w-full h-full" />

        {glError && (
          <div className="absolute inset-0 flex items-center justify-center bg-[#191d23] text-sm text-neutral-300 p-6 text-center">
            {glError}
          </div>
        )}

        {loadError && (
          <div className="absolute top-3 left-1/2 -translate-x-1/2 px-3 py-1.5 rounded-md bg-red-950/95 border border-red-400/40 text-xs text-red-100">
            {loadError}
          </div>
        )}
      </div>

      {/* Collapsible unified bottom control dock (solid surface, zero backdrop blur) */}
      <section className="shrink-0 bg-[#1a1e24] border-t border-white/10">
        <div className="flex items-center justify-between gap-2 px-4 h-10">
          <div className="flex items-center gap-2 min-w-0">
            <SlidersHorizontal className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
            <span className="text-xs font-medium text-neutral-200 whitespace-nowrap">
              {tr('Controles del visor', 'Viewer controls')}
            </span>
            <span className="text-[11px] text-neutral-400 hidden md:inline whitespace-nowrap">
              {tr('Arrastra para orbitar · Rueda para zoom · H para contraer', 'Drag to orbit · Scroll to zoom · H to collapse')}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setDockOpen(v => !v)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs text-neutral-300 hover:text-white hover:bg-white/10 cursor-pointer whitespace-nowrap"
            data-testid="pbr-3d-dock-toggle"
            aria-expanded={dockOpen}
          >
            {dockOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
            {dockOpen ? tr('Ocultar', 'Hide') : tr('Mostrar', 'Show')}
          </button>
        </div>

        {dockOpen && (
          <div className="px-4 pb-3.5 pt-1 border-t border-white/6 grid gap-3 lg:grid-cols-[auto_1fr_auto]">
            {/* Left column: mesh & lighting selectors */}
            <div className="flex flex-col gap-2.5 min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] uppercase tracking-wider text-neutral-400 w-16 shrink-0">
                  {tr('Malla', 'Mesh')}
                </span>
                {PBR_MESH_OPTIONS.map(opt => {
                  const active = !customModelName && params.mesh === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        setCustomModelName(null);
                        updateParams({ mesh: opt.id });
                      }}
                      data-testid={`pbr-mesh-${opt.id}`}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-[var(--camaleon-accent)] text-[#0d1407]'
                          : 'bg-white/8 text-neutral-200 hover:bg-white/14'
                      }`}
                    >
                      {opt.id === 'sphere' ? <Circle className="w-3 h-3" /> : null}
                      {locale === 'en' ? MESH_EN_MAP[opt.id] : opt.label}
                    </button>
                  );
                })}
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".obj,.glb,.gltf"
                  className="hidden"
                  onChange={e => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (file) void handleImportModel(file);
                  }}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium bg-white/8 text-neutral-200 hover:bg-white/14 cursor-pointer whitespace-nowrap"
                  title={tr('Importar modelo .obj, .glb o .gltf', 'Import .obj, .glb, or .gltf model')}
                >
                  <Upload className="w-3 h-3" />
                  {customModelName ? customModelName.slice(0, 14) : '.obj / .glb'}
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] uppercase tracking-wider text-neutral-400 w-16 shrink-0">
                  {tr('Luz', 'Light')}
                </span>
                {LIGHTING_LIST.map(id => {
                  const rig = PBR_LIGHTING_RIGS[id];
                  const active = params.lighting === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => updateParams({ lighting: id })}
                      data-testid={`pbr-light-${id}`}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-[var(--camaleon-accent)] text-[#0d1407]'
                          : 'bg-white/8 text-neutral-200 hover:bg-white/14'
                      }`}
                    >
                      {locale === 'en' ? LIGHTING_EN_MAP[id] : rig.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Center column: material & UV sliders */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-5 gap-y-2.5 items-center min-w-0">
              <div className="space-y-1 min-w-[112px]">
                <div className="flex items-center justify-between gap-2 text-[11px] text-neutral-300 whitespace-nowrap">
                  <span>{tr('Escala UV', 'UV Scale')}</span>
                  <span className="tabular-nums text-neutral-400">{params.uvScale.toFixed(1)}×</span>
                </div>
                <RangeSlider
                  min={0.5}
                  max={6}
                  step={0.1}
                  value={params.uvScale}
                  onValueChange={v => updateParams({ uvScale: v })}
                />
              </div>
              <div className="space-y-1 min-w-[112px]">
                <div className="flex items-center justify-between gap-2 text-[11px] text-neutral-300 whitespace-nowrap">
                  <span>{tr('Rugosidad', 'Roughness')}</span>
                  <span className="tabular-nums text-neutral-400">{params.roughnessScale.toFixed(2)}</span>
                </div>
                <RangeSlider
                  min={0.04}
                  max={1}
                  step={0.02}
                  value={params.roughnessScale}
                  onValueChange={v => updateParams({ roughnessScale: v })}
                />
              </div>
              <div className="space-y-1 min-w-[112px]">
                <div className="flex items-center justify-between gap-2 text-[11px] text-neutral-300 whitespace-nowrap">
                  <span>{tr('Metálico', 'Metallic')}</span>
                  <span className="tabular-nums text-neutral-400">{params.metalness.toFixed(2)}</span>
                </div>
                <RangeSlider
                  min={0}
                  max={1}
                  step={0.02}
                  value={params.metalness}
                  onValueChange={v => updateParams({ metalness: v })}
                />
              </div>
              <div className="space-y-1 min-w-[112px]">
                <div className="flex items-center justify-between gap-2 text-[11px] text-neutral-300 whitespace-nowrap">
                  <span>Normal</span>
                  <span className="tabular-nums text-neutral-400">{params.normalScale.toFixed(1)}</span>
                </div>
                <RangeSlider
                  min={0}
                  max={2.5}
                  step={0.1}
                  value={params.normalScale}
                  onValueChange={v => updateParams({ normalScale: v })}
                />
              </div>
              <div className="space-y-1 min-w-[112px]">
                <div className="flex items-center justify-between gap-2 text-[11px] text-neutral-300 whitespace-nowrap">
                  <span>{tr('Relieve', 'Displacement')}</span>
                  <span className="tabular-nums text-neutral-400">{params.displacementScale.toFixed(2)}</span>
                </div>
                <RangeSlider
                  min={0}
                  max={0.25}
                  step={0.01}
                  value={params.displacementScale}
                  onValueChange={v => updateParams({ displacementScale: v })}
                />
              </div>
            </div>

            {/* Right column: compact slot selectors */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 items-center min-w-[260px]">
              {(Object.keys(SLOT_LABELS) as PbrPreviewSlotKey[]).map(key => (
                <div key={key} className="flex flex-col gap-0.5 min-w-0">
                  <span className="text-[10px] uppercase tracking-wider text-neutral-400 truncate">
                    {SLOT_LABELS[key]}
                  </span>
                  <StyledSelect
                    size="sm"
                    value={effectiveSlots[key] ?? '__none__'}
                    options={layerOptions}
                    ariaLabel={tr(`Capa para ${SLOT_LABELS[key]}`, `Layer for ${SLOT_LABELS[key]}`)}
                    onChange={value => setSlotOverrides(prev => ({ ...prev, [key]: value }))}
                  />
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
