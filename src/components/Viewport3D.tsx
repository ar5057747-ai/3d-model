import {
  Box,
  ChevronDown,
  ChevronUp,
  Eye,
  Grid3x3,
  Layers,
  Play,
  RotateCcw,
  Sun,
  UserCheck,
} from 'lucide-react';
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import {
  buildCharacterBlockout,
  type AnimationClipName,
  type CharacterRig,
} from '../lib/characterBuilder';
import { createProceduralTextures, type ProceduralTextureSet } from '../lib/proceduralTextures';
import type { RefinementSettings } from '../shared/types';

export type RenderMode = 'pbr' | 'wireframe' | 'normals' | 'clay' | 'uv';
export type LightingPreset = 'studio' | 'rim-blue' | 'dramatic' | 'daylight';
export type CameraPreset = 'three-quarter' | 'front' | 'side' | 'back';

export interface MeshInspectionStats {
  meshes: number;
  vertices: number;
  triangles: number;
  materials: number;
  bones: number;
  widthM: number;
  heightM: number;
  depthM: number;
  sourceLabel: string;
}

export interface Viewport3DHandle {
  getExportObject: () => THREE.Object3D | null;
  captureScreenshot: () => string | null;
  setCameraPreset: (preset: CameraPreset) => void;
}

interface Viewport3DProps {
  refinement: RefinementSettings;
  externalModelUrl?: string;
  externalModelFormat?: 'glb' | 'gltf' | 'obj' | 'fbx';
  sourceLabel?: string;
  onStatsUpdate?: (stats: MeshInspectionStats) => void;
  onModelLoadError?: (message: string) => void;
}

const CAMERA_PRESETS: Record<CameraPreset, { pos: [number, number, number]; target: [number, number, number] }> = {
  'three-quarter': { pos: [2.1, 1.48, 2.75], target: [0, 0.94, 0] },
  front: { pos: [0, 1.25, 3.25], target: [0, 0.94, 0] },
  side: { pos: [3.15, 1.25, 0], target: [0, 0.94, 0] },
  back: { pos: [0, 1.32, -3.25], target: [0, 0.94, 0] },
};

const _targetCamPos = new THREE.Vector3();
const _targetLookAt = new THREE.Vector3();
const _box = new THREE.Box3();
const _size = new THREE.Vector3();
const _center = new THREE.Vector3();

function detectSoftwareWebGL(): boolean {
  try {
    const probeCanvas = document.createElement('canvas');
    const gl = probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function collectStats(root: THREE.Object3D, bonesCount: number, sourceLabel: string): MeshInspectionStats {
  let meshes = 0;
  let vertices = 0;
  let triangles = 0;
  const matSet = new Set<string>();

  root.updateMatrixWorld(true);
  root.traverse((obj) => {
    if (obj.userData?.isRigHelper || obj.name === 'RigOverlay') return;
    if ((obj as THREE.Mesh).isMesh) {
      const mesh = obj as THREE.Mesh;
      meshes++;
      const pos = mesh.geometry.getAttribute('position');
      if (pos) vertices += pos.count;
      const idx = mesh.geometry.getIndex();
      if (idx) triangles += idx.count / 3;
      else if (pos) triangles += pos.count / 3;
      if (Array.isArray(mesh.material)) mesh.material.forEach((m) => matSet.add(m.uuid));
      else if (mesh.material) matSet.add(mesh.material.uuid);
    }
  });

  _box.setFromObject(root);
  _box.getSize(_size);

  return {
    meshes,
    vertices: Math.round(vertices),
    triangles: Math.round(triangles),
    materials: matSet.size,
    bones: bonesCount,
    widthM: Number(_size.x.toFixed(2)),
    heightM: Number(_size.y.toFixed(2)),
    depthM: Number(_size.z.toFixed(2)),
    sourceLabel,
  };
}

export const Viewport3D = forwardRef<Viewport3DHandle, Viewport3DProps>(function Viewport3D(
  {
    refinement,
    externalModelUrl,
    externalModelFormat,
    sourceLabel = 'Articulated Rig Blockout',
    onStatsUpdate,
    onModelLoadError,
  },
  ref
) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [renderMode, setRenderMode] = useState<RenderMode>('pbr');
  const [lightingPreset, setLightingPreset] = useState<LightingPreset>('studio');
  const [activeClip, setActiveClip] = useState<AnimationClipName>('idle');
  const [showRig, setShowRig] = useState(false);
  const [showGrid, setShowGrid] = useState(true);
  const [dockOpen, setDockOpen] = useState(true);
  const [activeDockTab, setActiveDockTab] = useState<'camera' | 'shading' | 'lighting' | 'motion'>('camera');
  const [contextLost, setContextLost] = useState(false);
  const [loadingExternal, setLoadingExternal] = useState(false);

  const sceneRef = useRef<THREE.Scene | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const texturesRef = useRef<ProceduralTextureSet | null>(null);
  const isSoftwareGlRef = useRef(false);
  const rigRef = useRef<CharacterRig | null>(null);
  const externalRootRef = useRef<THREE.Object3D | null>(null);
  const activeSubjectRef = useRef<THREE.Object3D | null>(null);
  const gridRef = useRef<THREE.GridHelper | null>(null);
  const lightsRef = useRef<{
    key: THREE.DirectionalLight;
    fill: THREE.HemisphereLight;
    rim: THREE.DirectionalLight;
    back: THREE.PointLight;
  } | null>(null);
  const overrideMaterialsRef = useRef<{
    normals: THREE.MeshNormalMaterial;
    clay: THREE.MeshStandardMaterial;
    uv: THREE.MeshStandardMaterial;
  } | null>(null);
  const originalMaterialsRef = useRef<Map<string, THREE.Material | THREE.Material[]>>(new Map());
  const mixerRef = useRef<THREE.AnimationMixer | null>(null);

  const camTransitionRef = useRef<{ active: boolean; pos: THREE.Vector3; target: THREE.Vector3 }>({
    active: false,
    pos: new THREE.Vector3(...CAMERA_PRESETS['three-quarter'].pos),
    target: new THREE.Vector3(...CAMERA_PRESETS['three-quarter'].target),
  });

  const clipRef = useRef<AnimationClipName>('idle');
  const renderModeRef = useRef<RenderMode>('pbr');
  const requestRenderFnRef = useRef<() => void>(() => {});
  const onStatsRef = useRef(onStatsUpdate);
  const onErrorRef = useRef(onModelLoadError);
  const sourceLabelRef = useRef(sourceLabel);

  useEffect(() => {
    onStatsRef.current = onStatsUpdate;
  }, [onStatsUpdate]);

  useEffect(() => {
    onErrorRef.current = onModelLoadError;
  }, [onModelLoadError]);

  useEffect(() => {
    sourceLabelRef.current = sourceLabel;
  }, [sourceLabel]);

  useEffect(() => {
    clipRef.current = activeClip;
  }, [activeClip]);

  useEffect(() => {
    renderModeRef.current = renderMode;
  }, [renderMode]);

  const applyRenderModeToObject = (root: THREE.Object3D | null, mode: RenderMode) => {
    if (!root || !overrideMaterialsRef.current) return;
    const { normals, clay, uv } = overrideMaterialsRef.current;
    root.traverse((obj) => {
      if (obj.userData?.isRigHelper || obj.name === 'RigOverlay') return;
      if (!(obj as THREE.Mesh).isMesh) return;
      const mesh = obj as THREE.Mesh;
      if (!originalMaterialsRef.current.has(mesh.uuid)) {
        originalMaterialsRef.current.set(mesh.uuid, mesh.material);
      }
      const original = originalMaterialsRef.current.get(mesh.uuid)!;

      if (mode === 'pbr') {
        mesh.material = original;
        const mats = Array.isArray(original) ? original : [original];
        mats.forEach((m) => {
          if ('wireframe' in m) (m as THREE.MeshStandardMaterial).wireframe = false;
        });
      } else if (mode === 'wireframe') {
        mesh.material = original;
        const mats = Array.isArray(original) ? original : [original];
        mats.forEach((m) => {
          if ('wireframe' in m) (m as THREE.MeshStandardMaterial).wireframe = true;
        });
      } else if (mode === 'normals') {
        mesh.material = normals;
      } else if (mode === 'clay') {
        mesh.material = clay;
      } else if (mode === 'uv') {
        mesh.material = uv;
      }
    });
  };

  const triggerCameraPreset = (preset: CameraPreset) => {
    const def = CAMERA_PRESETS[preset];
    camTransitionRef.current.pos.set(...def.pos);
    camTransitionRef.current.target.set(...def.target);
    camTransitionRef.current.active = true;
    requestRenderFnRef.current();
  };

  useImperativeHandle(ref, () => ({
    getExportObject() {
      return activeSubjectRef.current;
    },
    captureScreenshot() {
      const renderer = rendererRef.current;
      const scene = sceneRef.current;
      const camera = cameraRef.current;
      if (!renderer || !scene || !camera) return null;
      renderer.render(scene, camera);
      return renderer.domElement.toDataURL('image/png');
    },
    setCameraPreset(preset: CameraPreset) {
      triggerCameraPreset(preset);
    },
  }));

  // Hotkey 'H' to collapse/expand bottom control dock
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) {
        return;
      }
      if (e.key.toLowerCase() === 'h') {
        setDockOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Initialize Three.js WebGL Studio once
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    isSoftwareGlRef.current = isSoftwareGl;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0c1016');
    scene.fog = new THREE.FogExp2('#0c1016', 0.085);
    sceneRef.current = scene;

    const width = container.clientWidth || 800;
    const height = container.clientHeight || 560;

    const camera = new THREE.PerspectiveCamera(38, width / height, 0.08, 60);
    camera.position.set(...CAMERA_PRESETS['three-quarter'].pos);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    rendererRef.current = renderer;

    container.appendChild(renderer.domElement);

    // Handle WebGL context loss safely
    const onLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const onRestored = () => {
      setContextLost(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', onLost);
    renderer.domElement.addEventListener('webglcontextrestored', onRestored);

    // Procedural Studio Environment (RoomEnvironment)
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    const textures = createProceduralTextures(renderer.capabilities.getMaxAnisotropy());
    texturesRef.current = textures;

    overrideMaterialsRef.current = {
      normals: new THREE.MeshNormalMaterial({ flatShading: false }),
      clay: new THREE.MeshStandardMaterial({ color: '#c4cad4', roughness: 0.78, metalness: 0.04 }),
      uv: new THREE.MeshStandardMaterial({ map: textures.uvChecker, roughness: 0.6, metalness: 0.05 }),
    };

    // Three-point AAA Studio Lighting Rig
    const key = new THREE.DirectionalLight('#fff2e0', 2.4);
    key.position.set(3.2, 4.4, 3.6);
    key.castShadow = !isSoftwareGl;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.near = 0.5;
    key.shadow.camera.far = 14;
    key.shadow.camera.left = -2.2;
    key.shadow.camera.right = 2.2;
    key.shadow.camera.top = 2.6;
    key.shadow.camera.bottom = -0.5;
    key.shadow.bias = -0.0005;
    key.shadow.normalBias = 0.02;
    scene.add(key);

    const fill = new THREE.HemisphereLight('#8fb3e8', '#151921', 0.9);
    scene.add(fill);

    const rim = new THREE.DirectionalLight('#4f9bff', 1.85);
    rim.position.set(-2.8, 3.1, -3.2);
    scene.add(rim);

    const back = new THREE.PointLight('#2b7fff', 1.1, 8, 1.8);
    back.position.set(0.8, 1.9, -2.1);
    scene.add(back);

    lightsRef.current = { key, fill, rim, back };

    // Studio floor disc, contact shadow & calibrated grid
    const floorGeo = new THREE.CircleGeometry(7.5, 64);
    const floorMat = new THREE.MeshStandardMaterial({
      color: '#0f141c',
      roughness: 0.86,
      metalness: 0.12,
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.004;
    floor.receiveShadow = true;
    scene.add(floor);

    const shadowGeo = new THREE.PlaneGeometry(1.5, 1.5);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: textures.contactShadow,
      transparent: true,
      depthWrite: false,
      opacity: 0.72,
    });
    const contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
    contactShadow.rotation.x = -Math.PI / 2;
    contactShadow.position.y = 0.001;
    scene.add(contactShadow);

    const grid = new THREE.GridHelper(6, 24, '#2b7fff', '#1d2633');
    grid.position.y = 0.002;
    const gMat = Array.isArray(grid.material) ? grid.material : [grid.material];
    gMat.forEach((m) => {
      m.transparent = true;
      m.opacity = 0.36;
      m.polygonOffset = true;
      m.polygonOffsetFactor = -1;
      m.polygonOffsetUnits = -1;
    });
    scene.add(grid);
    gridRef.current = grid;

    // OrbitControls
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(...CAMERA_PRESETS['three-quarter'].target);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.minDistance = 0.9;
    controls.maxDistance = 7.5;
    controls.maxPolarAngle = Math.PI * 0.495;
    controls.update();
    controlsRef.current = controls;

    controls.addEventListener('start', () => {
      camTransitionRef.current.active = false;
    });

    // ResizeObserver for crisp layout transitions
    const ro = new ResizeObserver(() => {
      if (!container) return;
      const w = Math.max(container.clientWidth, 1);
      const h = Math.max(container.clientHeight, 1);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    ro.observe(container);

    let frameId = 0;
    let disposed = false;
    const clock = new THREE.Clock();

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl || typeof gl.fenceSync !== 'function') {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function tick() {
      if (disposed) return;
      const delta = Math.min(clock.getDelta(), 0.05);
      const elapsed = clock.getElapsedTime();

      if (camTransitionRef.current.active) {
        _targetCamPos.copy(camTransitionRef.current.pos);
        _targetLookAt.copy(camTransitionRef.current.target);
        camera.position.x = THREE.MathUtils.damp(camera.position.x, _targetCamPos.x, 7.5, delta);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, _targetCamPos.y, 7.5, delta);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, _targetCamPos.z, 7.5, delta);
        controls.target.x = THREE.MathUtils.damp(controls.target.x, _targetLookAt.x, 7.5, delta);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, _targetLookAt.y, 7.5, delta);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, _targetLookAt.z, 7.5, delta);
        if (
          camera.position.distanceToSquared(_targetCamPos) < 0.0004 &&
          controls.target.distanceToSquared(_targetLookAt) < 0.0004
        ) {
          camTransitionRef.current.active = false;
        }
      }

      if (rigRef.current && rigRef.current.root.visible) {
        rigRef.current.updatePose(clipRef.current, elapsed);
      }
      if (mixerRef.current) {
        mixerRef.current.update(delta);
      }

      controls.update();
      renderer.render(scene, camera);

      if (isSoftwareGl) afterDraw(tick);
      else frameId = requestAnimationFrame(tick);
    }

    requestRenderFnRef.current = () => {
      // Loop already drives transitions cleanly; kept for API compatibility
    };

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }
    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      ro.disconnect();
      renderer.domElement.removeEventListener('webglcontextlost', onLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onRestored);
      controls.dispose();
      rigRef.current?.dispose();
      floorGeo.dispose();
      floorMat.dispose();
      shadowGeo.dispose();
      shadowMat.dispose();
      envTex.dispose();
      textures.dispose();
      overrideMaterialsRef.current?.normals.dispose();
      overrideMaterialsRef.current?.clay.dispose();
      overrideMaterialsRef.current?.uv.dispose();
      renderer.dispose();
      if (container.contains(renderer.domElement)) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  // Build / rebuild procedural rigged blockout when refinement changes (and no external model overrides it)
  useEffect(() => {
    const scene = sceneRef.current;
    const textures = texturesRef.current;
    if (!scene || !textures) return;

    if (externalModelUrl) {
      if (rigRef.current) rigRef.current.root.visible = false;
      return;
    }

    if (rigRef.current) {
      scene.remove(rigRef.current.root);
      rigRef.current.dispose();
      originalMaterialsRef.current.clear();
    }

    const rig = buildCharacterBlockout(refinement, textures, isSoftwareGlRef.current);
    rig.skeletonGroup.visible = showRig;
    rig.updatePose(clipRef.current, 0);
    scene.add(rig.root);
    rigRef.current = rig;
    activeSubjectRef.current = rig.root;

    applyRenderModeToObject(rig.root, renderModeRef.current);
    onStatsRef.current?.(collectStats(rig.root, Object.keys(rig.bones).length, sourceLabelRef.current));
  }, [refinement, externalModelUrl]);

  // Load real external GLB / GLTF / OBJ model (from Tripo/Hunyuan3D or user import)
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;

    if (externalRootRef.current) {
      scene.remove(externalRootRef.current);
      externalRootRef.current.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          m.geometry.dispose();
        }
      });
      externalRootRef.current = null;
      mixerRef.current = null;
    }

    if (!externalModelUrl) {
      if (rigRef.current) {
        rigRef.current.root.visible = true;
        activeSubjectRef.current = rigRef.current.root;
        onStatsRef.current?.(
          collectStats(rigRef.current.root, Object.keys(rigRef.current.bones).length, sourceLabelRef.current)
        );
      }
      return;
    }

    let cancelled = false;
    setLoadingExternal(true);
    originalMaterialsRef.current.clear();

    const mountLoadedObject = (obj: THREE.Object3D, bonesCount: number, animations: THREE.AnimationClip[]) => {
      if (cancelled) return;
      // Auto-normalize height to ~1.8m and seat feet flush on y = 0
      _box.setFromObject(obj);
      _box.getSize(_size);
      _box.getCenter(_center);
      const maxDim = Math.max(_size.y, _size.x, _size.z, 0.001);
      const scale = 1.82 / maxDim;
      obj.scale.multiplyScalar(scale);
      _box.setFromObject(obj);
      _box.getCenter(_center);
      obj.position.x -= _center.x;
      obj.position.z -= _center.z;
      obj.position.y -= _box.min.y;

      obj.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          child.castShadow = true;
          child.receiveShadow = true;
        }
      });

      if (animations.length > 0) {
        const mixer = new THREE.AnimationMixer(obj);
        mixer.clipAction(animations[0]).play();
        mixerRef.current = mixer;
      }

      if (rigRef.current) rigRef.current.root.visible = false;
      scene.add(obj);
      externalRootRef.current = obj;
      activeSubjectRef.current = obj;
      applyRenderModeToObject(obj, renderModeRef.current);
      setLoadingExternal(false);
      onStatsRef.current?.(collectStats(obj, bonesCount, sourceLabelRef.current));
    };

    if (externalModelFormat === 'obj') {
      const loader = new OBJLoader();
      loader.load(
        externalModelUrl,
        (obj) => {
          obj.traverse((c) => {
            if ((c as THREE.Mesh).isMesh) {
              (c as THREE.Mesh).material = new THREE.MeshStandardMaterial({
                color: '#a3aebf',
                roughness: 0.52,
                metalness: 0.18,
              });
            }
          });
          mountLoadedObject(obj, 0, []);
        },
        undefined,
        () => {
          if (!cancelled) {
            setLoadingExternal(false);
            onErrorRef.current?.('Failed to parse OBJ model file.');
          }
        }
      );
    } else {
      const loader = new GLTFLoader();
      loader.load(
        externalModelUrl,
        (gltf) => {
          let bonesCount = 0;
          gltf.scene.traverse((c) => {
            if ((c as THREE.Bone).isBone) bonesCount++;
          });
          mountLoadedObject(gltf.scene, bonesCount, gltf.animations || []);
        },
        undefined,
        () => {
          if (!cancelled) {
            setLoadingExternal(false);
            onErrorRef.current?.('Failed to load GLB/GLTF model file. Verify the asset format is valid.');
          }
        }
      );
    }

    return () => {
      cancelled = true;
    };
  }, [externalModelUrl, externalModelFormat]);

  // Apply render mode changes live
  useEffect(() => {
    applyRenderModeToObject(activeSubjectRef.current, renderMode);
  }, [renderMode]);

  // Apply rig & grid toggles live
  useEffect(() => {
    if (rigRef.current) {
      rigRef.current.skeletonGroup.visible = showRig;
    }
  }, [showRig]);

  useEffect(() => {
    if (gridRef.current) {
      gridRef.current.visible = showGrid;
    }
  }, [showGrid]);

  // Apply studio lighting preset live
  useEffect(() => {
    const lights = lightsRef.current;
    const scene = sceneRef.current;
    if (!lights || !scene) return;
    if (lightingPreset === 'studio') {
      scene.background = new THREE.Color('#0c1016');
      (scene.fog as THREE.FogExp2).color.set('#0c1016');
      lights.key.color.set('#fff2e0');
      lights.key.intensity = 2.4;
      lights.key.position.set(3.2, 4.4, 3.6);
      lights.fill.color.set('#8fb3e8');
      lights.fill.groundColor.set('#151921');
      lights.fill.intensity = 0.9;
      lights.rim.color.set('#4f9bff');
      lights.rim.intensity = 1.85;
      lights.back.intensity = 1.1;
    } else if (lightingPreset === 'rim-blue') {
      scene.background = new THREE.Color('#060a12');
      (scene.fog as THREE.FogExp2).color.set('#060a12');
      lights.key.color.set('#dbeafe');
      lights.key.intensity = 1.35;
      lights.key.position.set(2.4, 3.8, 2.8);
      lights.fill.color.set('#3b82f6');
      lights.fill.groundColor.set('#0a0f1a');
      lights.fill.intensity = 0.65;
      lights.rim.color.set('#2b7fff');
      lights.rim.intensity = 3.2;
      lights.back.intensity = 2.4;
    } else if (lightingPreset === 'dramatic') {
      scene.background = new THREE.Color('#070709');
      (scene.fog as THREE.FogExp2).color.set('#070709');
      lights.key.color.set('#ffdfc2');
      lights.key.intensity = 3.1;
      lights.key.position.set(4.1, 3.6, 1.8);
      lights.fill.color.set('#475569');
      lights.fill.groundColor.set('#050608');
      lights.fill.intensity = 0.35;
      lights.rim.color.set('#60a5fa');
      lights.rim.intensity = 1.4;
      lights.back.intensity = 0.6;
    } else {
      scene.background = new THREE.Color('#1c2430');
      (scene.fog as THREE.FogExp2).color.set('#1c2430');
      lights.key.color.set('#ffffff');
      lights.key.intensity = 2.6;
      lights.key.position.set(2.5, 5.2, 4.0);
      lights.fill.color.set('#e2e8f0');
      lights.fill.groundColor.set('#334155');
      lights.fill.intensity = 1.4;
      lights.rim.color.set('#93c5fd');
      lights.rim.intensity = 1.0;
      lights.back.intensity = 0.4;
    }
  }, [lightingPreset]);

  return (
    <div className="relative w-full h-full min-h-[520px] bg-[#0c1016] rounded-xl overflow-hidden border border-white/[0.08] select-none">
      {/* Dedicated WebGL mount container */}
      <div ref={mountRef} className="w-full h-full cursor-grab active:cursor-grabbing" />

      {/* Minimal top-left viewport label */}
      <div className="pointer-events-none absolute top-4 left-4 flex items-center gap-2 text-xs text-[#C6D0DE]">
        <span className="font-medium text-white">{sourceLabel}</span>
        <span aria-hidden="true" className="text-white/30">·</span>
        <span className="font-mono-data uppercase text-[11px] text-[#8B95A5]">
          {renderMode === 'uv' ? 'UV Grid' : renderMode}
        </span>
      </div>

      {/* Top-right compact quick toggles (Grid + Rig) */}
      <div className="absolute top-3.5 right-3.5 flex items-center gap-1.5 z-10">
        <button
          type="button"
          onClick={() => setShowGrid((v) => !v)}
          title="Toggle studio floor grid"
          className={`flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
            showGrid
              ? 'bg-[#1a2433] border-[#2b7fff]/60 text-white'
              : 'bg-[#11151d]/90 border-white/10 text-[#98a2b3] hover:text-white'
          }`}
        >
          <Grid3x3 className="w-3.5 h-3.5" />
          Grid
        </button>
        <button
          type="button"
          onClick={() => setShowRig((v) => !v)}
          title="Toggle humanoid skeleton overlay"
          className={`flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
            showRig
              ? 'bg-[#1a2433] border-[#2b7fff]/60 text-white'
              : 'bg-[#11151d]/90 border-white/10 text-[#98a2b3] hover:text-white'
          }`}
        >
          <UserCheck className="w-3.5 h-3.5" />
          Rig
        </button>
      </div>

      {loadingExternal && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#0c1016]/85 z-20">
          <div className="text-sm text-[#e2e8f0] font-medium">Loading 3D geometry into studio…</div>
        </div>
      )}

      {contextLost && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#0c1016] z-30 p-6 text-center">
          <div className="max-w-sm space-y-2">
            <Box className="w-8 h-8 text-[#2b7fff] mx-auto" />
            <p className="text-sm font-medium text-white">WebGL context interrupted</p>
            <p className="text-xs text-[#98a2b3]">
              Hardware graphics resources were reclaimed by the browser. Reload the page or reduce active tabs to restore the viewport.
            </p>
          </div>
        </div>
      )}

      {/* Collapsible Unified Bottom Control Dock */}
      <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-10 flex flex-col items-center max-w-[95%] w-auto">
        <button
          type="button"
          onClick={() => setDockOpen((v) => !v)}
          className="flex items-center gap-1.5 px-3 py-1 text-[11px] font-medium text-[#c6d0de] bg-[#11151d] border border-white/10 border-b-0 rounded-t-md hover:text-white transition-colors whitespace-nowrap"
          aria-expanded={dockOpen}
        >
          {dockOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
          {dockOpen ? 'Hide Controls' : 'Show Controls'}
        </button>

        {dockOpen && (
          <div className="bg-[#11151d] border border-white/10 rounded-lg p-1.5 shadow-2xl flex flex-wrap md:flex-nowrap items-center gap-2 max-w-full">
            {/* Section tabs */}
            <div className="flex items-center gap-0.5 pr-2 border-r border-white/10">
              {(
                [
                  { id: 'camera', label: 'View', icon: Eye },
                  { id: 'shading', label: 'Shader', icon: Layers },
                  { id: 'lighting', label: 'Light', icon: Sun },
                  { id: 'motion', label: 'Motion', icon: Play },
                ] as const
              ).map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveDockTab(id)}
                  className={`flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    activeDockTab === id
                      ? 'bg-[#2b7fff] text-white'
                      : 'text-[#98a2b3] hover:text-white hover:bg-white/[0.06]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {label}
                </button>
              ))}
            </div>

            {/* Active dock controls */}
            <div className="flex items-center gap-1 overflow-x-auto">
              {activeDockTab === 'camera' && (
                <>
                  {(
                    [
                      { id: 'three-quarter', label: '3/4' },
                      { id: 'front', label: 'Front' },
                      { id: 'side', label: 'Side' },
                      { id: 'back', label: 'Back' },
                    ] as const
                  ).map((cam) => (
                    <button
                      key={cam.id}
                      type="button"
                      onClick={() => triggerCameraPreset(cam.id)}
                      className="px-2.5 py-1.5 text-xs font-medium text-[#d1d9e6] hover:text-white hover:bg-white/[0.08] rounded-md transition-colors whitespace-nowrap shrink-0"
                    >
                      {cam.label}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => triggerCameraPreset('three-quarter')}
                    title="Reset camera"
                    className="p-1.5 text-[#98a2b3] hover:text-white hover:bg-white/[0.08] rounded-md transition-colors shrink-0"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                </>
              )}

              {activeDockTab === 'shading' &&
                (
                  [
                    { id: 'pbr', label: 'PBR' },
                    { id: 'wireframe', label: 'Wireframe' },
                    { id: 'normals', label: 'Normals' },
                    { id: 'clay', label: 'Clay' },
                    { id: 'uv', label: 'UV Grid' },
                  ] as const
                ).map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => setRenderMode(mode.id)}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      renderMode === mode.id
                        ? 'bg-white/15 text-white'
                        : 'text-[#98a2b3] hover:text-white hover:bg-white/[0.06]'
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}

              {activeDockTab === 'lighting' &&
                (
                  [
                    { id: 'studio', label: 'Studio' },
                    { id: 'rim-blue', label: 'Rim Blue' },
                    { id: 'dramatic', label: 'Dramatic' },
                    { id: 'daylight', label: 'Daylight' },
                  ] as const
                ).map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setLightingPreset(preset.id)}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      lightingPreset === preset.id
                        ? 'bg-white/15 text-white'
                        : 'text-[#98a2b3] hover:text-white hover:bg-white/[0.06]'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}

              {activeDockTab === 'motion' &&
                (
                  [
                    { id: 'a-pose', label: 'A-Pose' },
                    { id: 'idle', label: 'Idle' },
                    { id: 'walk', label: 'Walk' },
                    { id: 'run', label: 'Run' },
                  ] as const
                ).map((clip) => (
                  <button
                    key={clip.id}
                    type="button"
                    onClick={() => setActiveClip(clip.id)}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      activeClip === clip.id
                        ? 'bg-white/15 text-white'
                        : 'text-[#98a2b3] hover:text-white hover:bg-white/[0.06]'
                    }`}
                  >
                    {clip.label}
                  </button>
                ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
});
