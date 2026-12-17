import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import {
  Camera,
  ChevronDown,
  ChevronUp,
  Eye,
  Glasses,
  Layers,
  RotateCcw,
  RotateCw,
  Sparkles,
} from 'lucide-react';
import {
  BuiltEyewearAssembly,
  EYEWEAR_FINISHES,
  EYEWEAR_LENSES,
  EYEWEAR_MODELS,
  EyewearFinishId,
  EyewearLensId,
  EyewearMaterialSet,
  EyewearModelId,
  buildEyewearAssembly,
  createEyewearMaterials,
  createStoreProceduralTextures,
} from '../lib/eyewear3DBuilder';
import { Product, formatBRL, getAvailableProductQty } from '../types/optical';

const ATELIER_ARTWORK_URL = '/src/assets/images/atelier_eyewear_showcase_1797549558714.jpg';

type DisplayMode = 'vitrine' | 'solo';
type CameraPreset = 'default' | 'front' | 'three_quarter' | 'profile' | 'top';

interface Props {
  shopName: string;
  products: Product[];
}

interface VitrineSlotRuntime {
  modelId: EyewearModelId;
  root: THREE.Group;
  eyewearPivot: THREE.Group;
  eyewearAssembly: BuiltEyewearAssembly;
  ringMesh: THREE.Mesh;
  hitBox: THREE.Mesh;
  baseY: number;
  materials: EyewearMaterialSet;
}

const _vec3A = new THREE.Vector3();
const _vec3B = new THREE.Vector3();

function detectSoftwareWebGL(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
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

function getCameraCoordinates(
  mode: DisplayMode,
  preset: CameraPreset
): { pos: [number, number, number]; target: [number, number, number] } {
  if (mode === 'vitrine') {
    switch (preset) {
      case 'front':
        return { pos: [0, 2.35, 9.6], target: [0, 0.55, -0.3] };
      case 'profile':
        return { pos: [8.4, 2.4, 2.2], target: [0, 0.55, -0.4] };
      case 'top':
        return { pos: [0, 9.2, 4.2], target: [0, 0.35, -0.4] };
      case 'three_quarter':
      case 'default':
      default:
        return { pos: [4.6, 3.25, 8.6], target: [0, 0.55, -0.35] };
    }
  }

  switch (preset) {
    case 'front':
      return { pos: [0, 0.92, 4.35], target: [0, 0.72, -0.35] };
    case 'profile':
      return { pos: [4.25, 1.05, -0.25], target: [0, 0.72, -0.35] };
    case 'top':
      return { pos: [0, 4.4, 1.35], target: [0, 0.65, -0.35] };
    case 'three_quarter':
    case 'default':
    default:
      return { pos: [2.75, 1.65, 3.55], target: [0, 0.72, -0.35] };
  }
}

export const Eyewear3DShowcase: React.FC<Props> = ({ shopName, products }) => {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);

  const [displayMode, setDisplayMode] = useState<DisplayMode>('vitrine');
  const [selectedModel, setSelectedModel] = useState<EyewearModelId>('aviator');
  const [selectedFinish, setSelectedFinish] = useState<EyewearFinishId>('piano_gold');
  const [selectedLens, setSelectedLens] = useState<EyewearLensId>('solar_gold');
  const [explodeFactor, setExplodeFactor] = useState<number>(0);
  const [autoRotate, setAutoRotate] = useState<boolean>(true);
  const [dockCollapsed, setDockCollapsed] = useState<boolean>(false);
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('default');
  const [artworkFailed, setArtworkFailed] = useState<boolean>(false);
  const [webglFailed, setWebglFailed] = useState<boolean>(false);

  const selectedModelSpec = useMemo(
    () => EYEWEAR_MODELS.find((m) => m.id === selectedModel) || EYEWEAR_MODELS[0],
    [selectedModel]
  );

  // Refs para sincronizar estado React com a cena Three.js sem recriar WebGLRenderer
  const stateRef = useRef({
    displayMode,
    selectedModel,
    selectedFinish,
    selectedLens,
    explodeFactor,
    autoRotate,
  });
  stateRef.current = {
    displayMode,
    selectedModel,
    selectedFinish,
    selectedLens,
    explodeFactor,
    autoRotate,
  };

  const sceneApiRef = useRef<{
    rebuildSoloModel?: () => void;
    applySoloAppearance?: () => void;
    setCameraGoal?: (mode: DisplayMode, preset: CameraPreset) => void;
    requestRender?: () => void;
  }>({});

  // Correlaciona os 8 arquétipos 3D com o estoque real da loja (preços/unidades para o gerente)
  const storeInventoryByModel = useMemo(() => {
    const frames = products.filter((p) => p.category === 'armacao_grau' || p.category === 'solar');
    const keywordMap: Record<EyewearModelId, RegExp> = {
      aviator: /aviador|piloto|gota/i,
      wayfarer: /wayfarer|quadrad|acetato/i,
      round: /redond|pantos|oval|retrô|retro/i,
      cateye: /gatinh|cat/i,
      hexagonal: /hexagon|geom[eé]tric|tit[aâ]nio/i,
      clubmaster: /clubmaster|browline|h[ií]brid/i,
      sport: /esport|wrap|polariz/i,
      oversized: /solar|oversized|m[aá]scara|luxo/i,
    };

    const result: Record<EyewearModelId, { count: number; totalUnits: number; avgPrice: number }> = {
      aviator: { count: 0, totalUnits: 0, avgPrice: 0 },
      wayfarer: { count: 0, totalUnits: 0, avgPrice: 0 },
      round: { count: 0, totalUnits: 0, avgPrice: 0 },
      cateye: { count: 0, totalUnits: 0, avgPrice: 0 },
      hexagonal: { count: 0, totalUnits: 0, avgPrice: 0 },
      clubmaster: { count: 0, totalUnits: 0, avgPrice: 0 },
      sport: { count: 0, totalUnits: 0, avgPrice: 0 },
      oversized: { count: 0, totalUnits: 0, avgPrice: 0 },
    };

    for (const model of EYEWEAR_MODELS) {
      const rx = keywordMap[model.id];
      const matches = frames.filter((p) =>
        rx.test(`${p.name} ${p.brand || ''} ${p.modelRef || ''} ${p.frameMaterial || ''}`)
      );
      const totalUnits = matches.reduce((acc, p) => acc + Math.max(0, getAvailableProductQty(p)), 0);
      const avgPrice =
        matches.length > 0
          ? matches.reduce((acc, p) => acc + p.salePrice, 0) / matches.length
          : 0;
      result[model.id] = {
        count: matches.length,
        totalUnits,
        avgPrice,
      };
    }

    return result;
  }, [products]);

  const handleSelectModel = (modelId: EyewearModelId, switchToSolo = false) => {
    const spec = EYEWEAR_MODELS.find((m) => m.id === modelId);
    setSelectedModel(modelId);
    if (spec && switchToSolo) {
      setSelectedFinish(spec.defaultFinish);
      setSelectedLens(spec.defaultLens);
      setDisplayMode('solo');
      setCameraPreset('three_quarter');
    } else if (spec && displayMode === 'solo') {
      setSelectedFinish(spec.defaultFinish);
      setSelectedLens(spec.defaultLens);
    }
  };

  // Montagem única e estável do palco Three.js
  useEffect(() => {
    const container = canvasMountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    const width = Math.max(320, container.clientWidth);
    const height = Math.max(380, container.clientHeight);

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglFailed(true);
    };
    const onContextRestored = () => {
      setWebglFailed(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x040406);
    scene.fog = new THREE.FogExp2(0x040406, 0.032);

    // Studio Reflection Environment (PMREM + RoomEnvironment em todos os dispositivos)
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envRT = pmremGenerator.fromScene(roomEnv, 0.04);
    scene.environment = envRT.texture;
    roomEnv.dispose();
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 80);
    const initialCoords = getCameraCoordinates(stateRef.current.displayMode, 'default');
    camera.position.set(...initialCoords.pos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(...initialCoords.target);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.minDistance = 2.4;
    controls.maxDistance = 16.0;
    controls.minPolarAngle = 0.22;
    controls.maxPolarAngle = Math.PI * 0.485;
    controls.autoRotate = !isSoftwareGl && !prefersReducedMotion && stateRef.current.autoRotate;
    controls.autoRotateSpeed = 0.75;
    controls.update();

    // Texturas procedurais da loja
    const maxAnisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy() || 1);
    const textures = createStoreProceduralTextures(maxAnisotropy);
    textures.marbleTexture.repeat.set(2, 2);

    // Iluminação 3 pontos + RectAreaLight em GPUs
    const hemiLight = new THREE.HemisphereLight(0xfff1c2, 0x0b0b12, 0.65);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff1c4, 2.35);
    keyLight.position.set(5.5, 8.5, 6.2);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.near = 1;
      keyLight.shadow.camera.far = 26;
      const d = 7.5;
      keyLight.shadow.camera.left = -d;
      keyLight.shadow.camera.right = d;
      keyLight.shadow.camera.top = d;
      keyLight.shadow.camera.bottom = -d;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xd4af37, 0.9);
    fillLight.position.set(-6.0, 3.5, 4.0);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0xfde68a, 1.35);
    rimLight.position.set(0.0, 4.8, -8.5);
    scene.add(rimLight);

    const rectLights: THREE.RectAreaLight[] = [];
    if (!isSoftwareGl) {
      RectAreaLightUniformsLib.init();
      const softboxTop = new THREE.RectAreaLight(0xfff3c4, 3.2, 6.5, 2.2);
      softboxTop.position.set(0, 6.0, 1.5);
      softboxTop.lookAt(0, 0.5, -0.3);
      scene.add(softboxTop);
      rectLights.push(softboxTop);

      const softboxSide = new THREE.RectAreaLight(0xf5c451, 2.2, 3.5, 3.0);
      softboxSide.position.set(-5.5, 2.6, 2.5);
      softboxSide.lookAt(0, 0.6, 0);
      scene.add(softboxSide);
      rectLights.push(softboxSide);
    }

    // Materiais arquitetônicos do expositor (Preto Piano + Ouro)
    const disposableGeometries: THREE.BufferGeometry[] = [];
    const disposableMaterials: THREE.Material[] = [];

    const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
      disposableGeometries.push(g);
      return g;
    };
    const trackMat = <T extends THREE.Material>(m: T): T => {
      disposableMaterials.push(m);
      return m;
    };

    const obsidianFloorMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x050507,
        roughness: 0.38,
        metalness: 0.18,
      })
    );
    const marbleMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        map: textures.marbleTexture,
        color: 0xffffff,
        roughness: 0.22,
        metalness: 0.12,
        clearcoat: 0.85,
        clearcoatRoughness: 0.14,
      })
    );
    const brushedGoldMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0xf5c451,
        metalness: 0.94,
        roughness: 0.18,
        anisotropy: 0.8,
        clearcoat: 0.35,
      })
    );
    const goldEmissiveTrimMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xf5c451,
        emissive: 0xd4af37,
        emissiveIntensity: 0.85,
        roughness: 0.25,
        metalness: 0.6,
      })
    );
    const wallBackdropMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x08080b,
        roughness: 0.45,
        metalness: 0.25,
      })
    );
    const contactShadowMat = trackMat(
      new THREE.MeshBasicMaterial({
        map: textures.contactShadowTexture,
        transparent: true,
        depthWrite: false,
        opacity: 0.52,
      })
    );

    // Piso contínuo da galeria
    const floorMesh = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(28, 64)), obsidianFloorMat);
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.position.y = -0.02;
    floorMesh.receiveShadow = true;
    scene.add(floorMesh);

    // Anel radial dourado discreto no chão
    const floorRingGeo = trackGeo(new THREE.RingGeometry(4.62, 4.66, 96));
    const floorRingMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xd4af37,
        transparent: true,
        opacity: 0.35,
        side: THREE.DoubleSide,
      })
    );
    const floorRing = new THREE.Mesh(floorRingGeo, floorRingMat);
    floorRing.rotation.x = -Math.PI / 2;
    floorRing.position.y = -0.002;
    scene.add(floorRing);

    // Parede curva arquitetônica de fundo (como a arte do ateliê em Preto Piano e filetes dourados)
    const backdropGroup = new THREE.Group();
    const arcWallGeo = trackGeo(
      new THREE.CylinderGeometry(7.8, 7.8, 5.2, 48, 1, true, Math.PI * 0.68, Math.PI * 0.64)
    );
    const arcWallMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x070709,
        roughness: 0.4,
        metalness: 0.25,
        side: THREE.BackSide,
      })
    );
    const arcWall = new THREE.Mesh(arcWallGeo, arcWallMat);
    arcWall.position.set(0, 2.58, -0.5);
    backdropGroup.add(arcWall);

    // Filetes dourados verticais na parede do ateliê
    const finGeo = trackGeo(new THREE.BoxGeometry(0.032, 5.1, 0.04));
    for (let i = -3; i <= 3; i += 1) {
      const theta = i * 0.26;
      const fin = new THREE.Mesh(finGeo, brushedGoldMat);
      fin.position.set(Math.sin(theta) * 7.62, 2.55, -0.5 - Math.cos(theta) * 7.62);
      fin.rotation.y = theta;
      backdropGroup.add(fin);
    }

    // Sanca dourada no topo da galeria
    const crownGeo = trackGeo(
      new THREE.TorusGeometry(7.65, 0.045, 10, 64, Math.PI * 0.64)
    );
    const crownMesh = new THREE.Mesh(crownGeo, brushedGoldMat);
    crownMesh.rotation.x = Math.PI / 2;
    crownMesh.rotation.z = Math.PI * 0.18;
    crownMesh.position.set(0, 5.12, -0.5);
    backdropGroup.add(crownMesh);
    scene.add(backdropGroup);

    // =========================================================================
    // GRUPO 1: VITRINE COMPLETA COM TODOS OS 8 MODELOS
    // =========================================================================
    const vitrineGroup = new THREE.Group();
    scene.add(vitrineGroup);

    // Base escalonada em arco (2 degraus em Mármore Preto Piano & filete Ouro)
    const lowerStageGeo = trackGeo(new THREE.CylinderGeometry(4.55, 4.65, 0.14, 64));
    const lowerStage = new THREE.Mesh(lowerStageGeo, marbleMat);
    lowerStage.position.set(0, 0.07, -0.35);
    lowerStage.receiveShadow = true;
    vitrineGroup.add(lowerStage);

    const lowerRimGeo = trackGeo(new THREE.TorusGeometry(4.58, 0.022, 10, 96));
    const lowerRim = new THREE.Mesh(lowerRimGeo, brushedGoldMat);
    lowerRim.rotation.x = Math.PI / 2;
    lowerRim.position.set(0, 0.14, -0.35);
    vitrineGroup.add(lowerRim);

    // Plataforma traseira elevada para a fila superior
    const backDeckGeo = trackGeo(new THREE.BoxGeometry(7.6, 0.34, 2.2));
    const backDeck = new THREE.Mesh(backDeckGeo, wallBackdropMat);
    backDeck.position.set(0, 0.31, -2.05);
    backDeck.receiveShadow = true;
    vitrineGroup.add(backDeck);

    const backTrimGeo = trackGeo(new THREE.BoxGeometry(7.64, 0.032, 0.04));
    const backTrim = new THREE.Mesh(backTrimGeo, goldEmissiveTrimMat);
    backTrim.position.set(0, 0.47, -0.94);
    vitrineGroup.add(backTrim);

    const vitrineSlots: VitrineSlotRuntime[] = [];
    const hitMeshes: THREE.Mesh[] = [];

    // Geometrias compartilhadas dos pedestais da vitrine
    const pedBaseGeo = trackGeo(new THREE.BoxGeometry(1.12, 0.44, 0.72));
    const pedGoldCollarGeo = trackGeo(new THREE.BoxGeometry(1.16, 0.035, 0.76));
    const pedTopPlateGeo = trackGeo(new THREE.BoxGeometry(1.06, 0.05, 0.66));
    const stemGeo = trackGeo(new THREE.CylinderGeometry(0.025, 0.032, 0.48, 16));
    const cradleGeo = trackGeo(new THREE.BoxGeometry(0.14, 0.035, 0.18));
    const selRingGeo = trackGeo(new THREE.RingGeometry(0.62, 0.67, 36));
    const hitGeo = trackGeo(new THREE.BoxGeometry(1.35, 1.35, 1.15));
    const hitMat = trackMat(
      new THREE.MeshBasicMaterial({
        transparent: true,
        opacity: 0,
        depthWrite: false,
      })
    );

    EYEWEAR_MODELS.forEach((model, idx) => {
      const finish =
        EYEWEAR_FINISHES.find((f) => f.id === model.defaultFinish) || EYEWEAR_FINISHES[0];
      const lens = EYEWEAR_LENSES.find((l) => l.id === model.defaultLens) || EYEWEAR_LENSES[0];
      const mats = createEyewearMaterials(finish, lens, textures, isSoftwareGl);
      trackMat(mats.frameMat);
      trackMat(mats.metalMat);
      trackMat(mats.lensMat);
      trackMat(mats.padMat);

      // 4 na frente (z = 1.05), 4 no degrau elevado atrás (z = -1.65)
      const isBackRow = idx >= 4;
      const col = idx % 4;
      const xSpacing = isBackRow ? 2.0 : 1.9;
      const xPos = (col - 1.5) * xSpacing;
      const zPos = isBackRow ? -1.65 : 0.95 + Math.abs(col - 1.5) * 0.18;
      const baseDeckY = isBackRow ? 0.48 : 0.14;

      const slotRoot = new THREE.Group();
      slotRoot.position.set(xPos, baseDeckY, zPos);
      // Ligeira angulação voltada para o observador
      slotRoot.rotation.y = (1.5 - col) * 0.13;
      vitrineGroup.add(slotRoot);

      // Pedestal Preto Piano + friso Dourado
      const pedBase = new THREE.Mesh(pedBaseGeo, marbleMat);
      pedBase.position.y = 0.22;
      pedBase.castShadow = true;
      pedBase.receiveShadow = true;
      slotRoot.add(pedBase);

      const pedCollar = new THREE.Mesh(pedGoldCollarGeo, brushedGoldMat);
      pedCollar.position.y = 0.445;
      slotRoot.add(pedCollar);

      const pedTop = new THREE.Mesh(pedTopPlateGeo, obsidianFloorMat);
      pedTop.position.y = 0.485;
      pedTop.receiveShadow = true;
      slotRoot.add(pedTop);

      // Anel luminoso de destaque sob o pedestal selecionado
      const ringMat = trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xf5c451,
          transparent: true,
          opacity: 0.12,
          side: THREE.DoubleSide,
        })
      );
      const ringMesh = new THREE.Mesh(selRingGeo, ringMat);
      ringMesh.rotation.x = -Math.PI / 2;
      ringMesh.position.y = 0.514;
      slotRoot.add(ringMesh);

      // Haste dourada minimalista segurando os óculos pela ponte
      const stem = new THREE.Mesh(stemGeo, brushedGoldMat);
      stem.position.set(0, 0.74, -0.02);
      stem.castShadow = true;
      slotRoot.add(stem);

      const cradle = new THREE.Mesh(cradleGeo, brushedGoldMat);
      cradle.position.set(0, 0.97, -0.02);
      slotRoot.add(cradle);

      // Óculos 3D escalado para o pedestal
      const eyewearPivot = new THREE.Group();
      const basePivotY = 0.98;
      eyewearPivot.position.set(0, basePivotY, 0.08);
      eyewearPivot.scale.setScalar(0.56);
      slotRoot.add(eyewearPivot);

      const assembly = buildEyewearAssembly(model.id, mats);
      assembly.disposableGeometries.forEach(trackGeo);
      eyewearPivot.add(assembly.group);

      // Proxy hit box invisível para raycasting rápido (camada 1)
      const hitBox = new THREE.Mesh(hitGeo, hitMat);
      hitBox.position.set(0, 0.75, 0);
      hitBox.layers.set(1);
      hitBox.userData.modelId = model.id;
      slotRoot.add(hitBox);
      hitMeshes.push(hitBox);

      vitrineSlots.push({
        modelId: model.id,
        root: slotRoot,
        eyewearPivot,
        eyewearAssembly: assembly,
        ringMesh,
        hitBox,
        baseY: basePivotY,
        materials: mats,
      });
    });

    // =========================================================================
    // GRUPO 2: MODO SOLO 360° (PEDESTAL HERO COM EXPLOSÃO E CUSTOMIZAÇÃO)
    // =========================================================================
    const soloGroup = new THREE.Group();
    scene.add(soloGroup);

    const heroPedestalBase = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(1.18, 1.24, 0.56, 48)),
      marbleMat
    );
    heroPedestalBase.position.set(0, 0.28, -0.35);
    heroPedestalBase.castShadow = true;
    heroPedestalBase.receiveShadow = true;
    soloGroup.add(heroPedestalBase);

    const heroGlowRing = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(1.2, 0.025, 12, 64)),
      goldEmissiveTrimMat
    );
    heroGlowRing.rotation.x = Math.PI / 2;
    heroGlowRing.position.set(0, 0.565, -0.35);
    soloGroup.add(heroGlowRing);

    const heroTopDisc = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(1.12, 1.12, 0.04, 48)),
      obsidianFloorMat
    );
    heroTopDisc.position.set(0, 0.585, -0.35);
    heroTopDisc.receiveShadow = true;
    soloGroup.add(heroTopDisc);

    const heroShadowPlane = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(3.4, 3.4)),
      contactShadowMat
    );
    heroShadowPlane.rotation.x = -Math.PI / 2;
    heroShadowPlane.position.set(0, 0.002, -0.35);
    soloGroup.add(heroShadowPlane);

    const heroStem = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.032, 0.045, 0.48, 20)),
      brushedGoldMat
    );
    heroStem.position.set(0, 0.82, -0.18);
    heroStem.castShadow = true;
    soloGroup.add(heroStem);

    const heroCradle = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.22, 0.045, 0.24)),
      brushedGoldMat
    );
    heroCradle.position.set(0, 1.05, -0.18);
    soloGroup.add(heroCradle);

    const soloEyewearAnchor = new THREE.Group();
    soloEyewearAnchor.position.set(0, 1.02, -0.05);
    soloEyewearAnchor.scale.setScalar(1.05);
    soloGroup.add(soloEyewearAnchor);

    let soloAssembly: BuiltEyewearAssembly | null = null;
    let soloMaterials: EyewearMaterialSet | null = null;

    const rebuildSoloModel = () => {
      if (soloAssembly) {
        soloEyewearAnchor.remove(soloAssembly.group);
        soloAssembly.disposableGeometries.forEach((g) => g.dispose());
      }
      if (soloMaterials) {
        soloMaterials.frameMat.dispose();
        soloMaterials.metalMat.dispose();
        soloMaterials.lensMat.dispose();
        soloMaterials.padMat.dispose();
      }
      const finish =
        EYEWEAR_FINISHES.find((f) => f.id === stateRef.current.selectedFinish) ||
        EYEWEAR_FINISHES[0];
      const lens =
        EYEWEAR_LENSES.find((l) => l.id === stateRef.current.selectedLens) || EYEWEAR_LENSES[0];

      soloMaterials = createEyewearMaterials(finish, lens, textures, isSoftwareGl);
      soloAssembly = buildEyewearAssembly(stateRef.current.selectedModel, soloMaterials);
      soloEyewearAnchor.add(soloAssembly.group);
    };

    const applySoloAppearance = () => {
      if (!soloMaterials) {
        rebuildSoloModel();
        return;
      }
      const finish =
        EYEWEAR_FINISHES.find((f) => f.id === stateRef.current.selectedFinish) ||
        EYEWEAR_FINISHES[0];
      const lens =
        EYEWEAR_LENSES.find((l) => l.id === stateRef.current.selectedLens) || EYEWEAR_LENSES[0];

      soloMaterials.frameMat.color.setHex(finish.useTortoiseTexture ? 0xffffff : finish.frameColor);
      soloMaterials.frameMat.map = finish.useTortoiseTexture ? textures.tortoiseTexture : null;
      soloMaterials.frameMat.metalness = finish.metalness;
      soloMaterials.frameMat.roughness = finish.roughness;
      soloMaterials.frameMat.clearcoat = finish.clearcoat;
      soloMaterials.frameMat.transparent = Boolean(finish.frameOpacity && finish.frameOpacity < 1);
      soloMaterials.frameMat.opacity = finish.frameOpacity ?? 1;
      soloMaterials.frameMat.needsUpdate = true;

      soloMaterials.metalMat.color.setHex(finish.metalColor);
      soloMaterials.metalMat.needsUpdate = true;

      soloMaterials.lensMat.color.setHex(lens.color);
      soloMaterials.lensMat.metalness = lens.metalness;
      soloMaterials.lensMat.roughness = lens.roughness;
      soloMaterials.lensMat.transmission = isSoftwareGl ? 0 : lens.transmission;
      soloMaterials.lensMat.attenuationColor.setHex(lens.attenuationColor);
      soloMaterials.lensMat.opacity = isSoftwareGl ? lens.opacityFallback : 0.98;
      soloMaterials.lensMat.needsUpdate = true;
    };

    rebuildSoloModel();

    // Visibilidade inicial de grupos
    vitrineGroup.visible = stateRef.current.displayMode === 'vitrine';
    soloGroup.visible = stateRef.current.displayMode === 'solo';

    // Pre-warm shaders em GPU real
    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Controle de transição suave de câmera e loop WebGL com pacing em Software GL
    let cameraGoal: { pos: THREE.Vector3; target: THREE.Vector3 } | null = null;
    let currentExplode = stateRef.current.explodeFactor;
    let hoveredModelId: EyewearModelId | null = null;

    const raycaster = new THREE.Raycaster();
    raycaster.layers.set(1);
    const pointerNdc = new THREE.Vector2();

    const updatePointerFromEvent = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    };

    let downX = 0;
    let downY = 0;
    let lastHoverCheck = 0;

    const onPointerDown = (e: PointerEvent) => {
      downX = e.clientX;
      downY = e.clientY;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (stateRef.current.displayMode !== 'vitrine') {
        renderer.domElement.style.cursor = 'grab';
        hoveredModelId = null;
        return;
      }
      const now = performance.now();
      if (now - lastHoverCheck < 50) return;
      lastHoverCheck = now;
      updatePointerFromEvent(e);
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(hitMeshes, false);
      if (hits.length > 0) {
        hoveredModelId = hits[0].object.userData.modelId as EyewearModelId;
        renderer.domElement.style.cursor = 'pointer';
      } else {
        hoveredModelId = null;
        renderer.domElement.style.cursor = 'grab';
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      const dist = Math.hypot(e.clientX - downX, e.clientY - downY);
      if (dist > 6 || stateRef.current.displayMode !== 'vitrine') return;
      updatePointerFromEvent(e);
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(hitMeshes, false);
      if (hits.length > 0) {
        const picked = hits[0].object.userData.modelId as EyewearModelId;
        if (picked) {
          handleSelectModel(picked, false);
          requestRender();
        }
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    const onControlsStart = () => {
      // Cancela interpolação programática para nunca disputar com o usuário
      cameraGoal = null;
    };
    controls.addEventListener('start', onControlsStart);

    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let isDisposed = false;
    let lastTime = performance.now();

    function afterDraw(cb: () => void) {
      if (isDisposed) return;
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl || typeof gl.fenceSync !== 'function') {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (isDisposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function stepScene(delta: number): boolean {
      let needsAnotherFrame = false;
      const s = stateRef.current;

      vitrineGroup.visible = s.displayMode === 'vitrine';
      soloGroup.visible = s.displayMode === 'solo';

      controls.autoRotate = !isSoftwareGl && !prefersReducedMotion && s.autoRotate;

      // Transição suave de câmera por preset
      if (cameraGoal) {
        const lambda = 7.5;
        camera.position.x = THREE.MathUtils.damp(camera.position.x, cameraGoal.pos.x, lambda, delta);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, cameraGoal.pos.y, lambda, delta);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, cameraGoal.pos.z, lambda, delta);
        controls.target.x = THREE.MathUtils.damp(controls.target.x, cameraGoal.target.x, lambda, delta);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, cameraGoal.target.y, lambda, delta);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, cameraGoal.target.z, lambda, delta);

        const posDist = camera.position.distanceTo(cameraGoal.pos);
        const tgtDist = controls.target.distanceTo(cameraGoal.target);
        if (posDist < 0.015 && tgtDist < 0.015) {
          camera.position.copy(cameraGoal.pos);
          controls.target.copy(cameraGoal.target);
          cameraGoal = null;
        } else {
          needsAnotherFrame = true;
        }
      }

      // Explosão suave no modo Solo
      const targetExplode = s.displayMode === 'solo' ? s.explodeFactor : 0;
      if (Math.abs(currentExplode - targetExplode) > 0.002) {
        currentExplode = THREE.MathUtils.damp(currentExplode, targetExplode, 9, delta);
        needsAnotherFrame = true;
      } else {
        currentExplode = targetExplode;
      }

      if (soloAssembly && s.displayMode === 'solo') {
        for (const part of soloAssembly.explodableParts) {
          _vec3A.copy(part.basePos).addScaledVector(part.explodeOffset, currentExplode);
          part.object.position.copy(_vec3A);
        }
      }

      // Destaque suave dos 8 modelos na vitrine
      if (s.displayMode === 'vitrine') {
        for (const slot of vitrineSlots) {
          const isSelected = slot.modelId === s.selectedModel;
          const isHovered = slot.modelId === hoveredModelId;
          const targetY = slot.baseY + (isSelected ? 0.09 : isHovered ? 0.04 : 0);
          const nextY = THREE.MathUtils.damp(slot.eyewearPivot.position.y, targetY, 8, delta);
          if (Math.abs(nextY - targetY) > 0.002) needsAnotherFrame = true;
          slot.eyewearPivot.position.y = nextY;

          const targetScale = isSelected ? 0.62 : isHovered ? 0.59 : 0.56;
          const nextScale = THREE.MathUtils.damp(slot.eyewearPivot.scale.x, targetScale, 8, delta);
          slot.eyewearPivot.scale.setScalar(nextScale);

          const ringMat = slot.ringMesh.material as THREE.MeshBasicMaterial;
          const targetOp = isSelected ? 0.85 : isHovered ? 0.42 : 0.14;
          ringMat.opacity = THREE.MathUtils.damp(ringMat.opacity, targetOp, 8, delta);
        }
      }

      controls.update();
      return needsAnotherFrame || controls.autoRotate;
    }

    function requestRender() {
      if (isDisposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = window.requestAnimationFrame((now) => {
        if (isDisposed) return;
        renderDirty = false;
        const delta = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
        lastTime = now;

        const keepGoing = stepScene(delta);
        renderer.render(scene, camera);

        const done = () => {
          renderBusy = false;
          if (!isDisposed && (renderDirty || keepGoing)) {
            requestRender();
          }
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    }

    const onControlsChange = () => {
      requestRender();
    };
    controls.addEventListener('change', onControlsChange);

    sceneApiRef.current = {
      rebuildSoloModel: () => {
        rebuildSoloModel();
        requestRender();
      },
      applySoloAppearance: () => {
        applySoloAppearance();
        requestRender();
      },
      setCameraGoal: (mode, preset) => {
        const coords = getCameraCoordinates(mode, preset);
        _vec3A.set(...coords.pos);
        _vec3B.set(...coords.target);
        cameraGoal = {
          pos: _vec3A.clone(),
          target: _vec3B.clone(),
        };
        requestRender();
      },
      requestRender,
    };

    const resizeObserver = new ResizeObserver(() => {
      if (!container || isDisposed) return;
      const w = Math.max(300, container.clientWidth);
      const h = Math.max(360, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    });
    resizeObserver.observe(container);

    requestRender();

    return () => {
      isDisposed = true;
      window.cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      resizeObserver.disconnect();
      controls.removeEventListener('start', onControlsStart);
      controls.removeEventListener('change', onControlsChange);
      controls.dispose();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);

      if (soloAssembly) {
        soloAssembly.disposableGeometries.forEach((g) => g.dispose());
      }
      if (soloMaterials) {
        soloMaterials.frameMat.dispose();
        soloMaterials.metalMat.dispose();
        soloMaterials.lensMat.dispose();
        soloMaterials.padMat.dispose();
      }

      disposableGeometries.forEach((g) => g.dispose());
      disposableMaterials.forEach((m) => m.dispose());
      textures.marbleTexture.dispose();
      textures.tortoiseTexture.dispose();
      textures.contactShadowTexture.dispose();
      envRT.dispose();
      scene.environment = null;
      rectLights.length = 0;
      renderer.dispose();
    };
  }, []);

  // Reagir às mudanças de estado sem destruir WebGL
  useEffect(() => {
    sceneApiRef.current.rebuildSoloModel?.();
  }, [selectedModel]);

  useEffect(() => {
    sceneApiRef.current.applySoloAppearance?.();
  }, [selectedFinish, selectedLens]);

  useEffect(() => {
    sceneApiRef.current.setCameraGoal?.(displayMode, cameraPreset);
  }, [displayMode, cameraPreset]);

  useEffect(() => {
    sceneApiRef.current.requestRender?.();
  }, [explodeFactor, autoRotate]);

  return (
    <div className="space-y-5">
      {/* Arte exclusiva do ateliê nos tons da loja (Preto Piano & Ouro Champanhe) */}
      <div className="relative rounded-xl border border-[#D4AF37]/30 bg-[#050506] overflow-hidden">
        <div className="relative h-44 sm:h-52 w-full">
          {!artworkFailed ? (
            <img
              src={ATELIER_ARTWORK_URL}
              alt={`Arte conceitual do expositor de óculos da ${shopName} em Preto Piano e Ouro`}
              referrerPolicy="no-referrer"
              onError={() => setArtworkFailed(true)}
              className="w-full h-full object-cover object-center"
            />
          ) : (
            <div className="w-full h-full bg-gradient-to-br from-[#090806] via-[#13100A] to-[#050506] flex items-center justify-center">
              <Glasses className="w-12 h-12 text-[#F5C451]/45" />
            </div>
          )}
          <div className="absolute inset-0 bg-gradient-to-r from-[#030304]/95 via-[#030304]/78 to-[#030304]/25" />

          <div className="absolute inset-0 p-5 sm:p-6 flex flex-col justify-between">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-[#F5C451] font-medium flex items-center gap-2">
                <Sparkles className="w-3.5 h-3.5" />
                <span>Curadoria Executiva · {shopName}</span>
              </div>

              <div className="flex items-center gap-1 p-1 bg-[#0B0A09]/92 border border-[#D4AF37]/30 rounded-lg">
                <button
                  type="button"
                  onClick={() => {
                    setDisplayMode('vitrine');
                    setCameraPreset('default');
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                    displayMode === 'vitrine'
                      ? 'tech-nav-active font-semibold'
                      : 'text-slate-300 hover:text-white hover:bg-[#F5C451]/10'
                  }`}
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span>Vitrine Completa (8 Modelos)</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDisplayMode('solo');
                    setCameraPreset('three_quarter');
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                    displayMode === 'solo'
                      ? 'tech-nav-active font-semibold'
                      : 'text-slate-300 hover:text-white hover:bg-[#F5C451]/10'
                  }`}
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>Inspeção 360°</span>
                </button>
              </div>
            </div>

            <div className="max-w-2xl">
              <h2 className="font-display text-lg sm:text-2xl font-bold text-[#F5F2EB] tracking-tight text-balance">
                Expositor 3D de Óculos · Coleção Completa
              </h2>
              <p className="text-xs sm:text-sm text-slate-300 mt-1">
                Todos os 8 formatos de armação em palco Preto Piano e Ouro Champanhe, com troca de acabamentos, lentes e vista explodida para gestão de vitrine.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Viewport 3D Desobstruído com Dock Inferior Retrátil */}
      <div className="relative rounded-xl border border-[#D4AF37]/30 bg-[#040406] overflow-hidden min-h-[540px] sm:min-h-[600px]">
        {/* Badge discreto superior esquerdo com especificação métrica do modelo selecionado */}
        <div className="pointer-events-none absolute top-4 left-4 z-10 max-w-[calc(100%-2rem)]">
          <div className="bg-[#0B0A09]/92 border border-[#D4AF37]/25 rounded-lg px-3.5 py-2">
            <p className="text-xs sm:text-sm font-semibold text-white">
              {selectedModelSpec.name}
            </p>
            <p className="text-[11px] text-slate-300 font-mono tabular-nums mt-0.5">
              {selectedModelSpec.categoryLabel} · Aro {selectedModelSpec.lensWidthMm} mm · Ponte{' '}
              {selectedModelSpec.bridgeMm} mm · Haste {selectedModelSpec.templeMm} mm
            </p>
          </div>
        </div>

        {/* Botões discretos superiores direitos de câmera e abertura */}
        <div className="absolute top-4 right-4 z-10 flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setAutoRotate((v) => !v)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0B0A09]/92 border border-[#D4AF37]/25 text-xs font-medium text-slate-200 hover:border-[#F5C451] cursor-pointer whitespace-nowrap"
          >
            <RotateCw className="w-3.5 h-3.5 text-[#F5C451]" />
            <span>{autoRotate ? 'Pausar giro' : 'Girar'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setExplodeFactor(0);
              setCameraPreset('default');
              sceneApiRef.current.setCameraGoal?.(displayMode, 'default');
            }}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0B0A09]/92 border border-[#D4AF37]/25 text-xs font-medium text-slate-200 hover:border-[#F5C451] cursor-pointer whitespace-nowrap"
            title="Resetar ângulo da câmera"
          >
            <RotateCcw className="w-3.5 h-3.5 text-[#F5C451]" />
            <span className="hidden sm:inline">Resetar</span>
          </button>
        </div>

        {/* Canvas WebGL isolado ou Fallback */}
        {webglFailed ? (
          <div className="w-full h-[540px] sm:h-[600px] flex flex-col items-center justify-center p-6 text-center space-y-3 bg-[#050506]">
            <Glasses className="w-12 h-12 text-[#F5C451]" />
            <p className="text-sm font-semibold text-white">
              Visualização 3D temporariamente indisponível neste dispositivo
            </p>
            <p className="text-xs text-slate-400 max-w-md">
              Selecione qualquer um dos 8 modelos abaixo para conferir especificações técnicas e estoque na loja.
            </p>
          </div>
        ) : (
          <div
            ref={canvasMountRef}
            className="w-full h-[540px] sm:h-[600px] select-none touch-none"
            aria-label="Expositor 3D interativo de óculos"
          />
        )}

        {/* Dock Inferior Retrátil Unificado (sem backdrop-filter sobre WebGL) */}
        <div
          className={`absolute bottom-3 left-1/2 -translate-x-1/2 z-20 w-[min(940px,calc(100%-24px))] transition-transform duration-200 ${
            dockCollapsed ? 'translate-y-[calc(100%-30px)]' : 'translate-y-0'
          }`}
        >
          <div className="flex justify-center mb-1">
            <button
              type="button"
              onClick={() => setDockCollapsed((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-t-lg bg-[#0B0A09]/95 border border-b-0 border-[#D4AF37]/30 text-[11px] font-medium text-[#F5C451] hover:text-white cursor-pointer"
            >
              {dockCollapsed ? (
                <>
                  <ChevronUp className="w-3.5 h-3.5" />
                  <span>Mostrar controles do expositor</span>
                </>
              ) : (
                <>
                  <ChevronDown className="w-3.5 h-3.5" />
                  <span>Ocultar controles (Modo Vitrine)</span>
                </>
              )}
            </button>
          </div>

          <div className="bg-[#0B0A09]/95 border border-[#D4AF37]/30 rounded-xl p-3 sm:p-3.5 space-y-3 shadow-2xl">
            {/* Linha 1: Todos os 8 modelos */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {EYEWEAR_MODELS.map((model) => {
                const active = selectedModel === model.id;
                return (
                  <button
                    key={model.id}
                    type="button"
                    onClick={() => handleSelectModel(model.id, displayMode === 'solo')}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer border transition-colors ${
                      active
                        ? 'tech-nav-active border-[#F5C451] font-semibold'
                        : 'bg-[#050506] border-white/10 text-slate-300 hover:border-[#D4AF37]/40 hover:text-white'
                    }`}
                  >
                    {model.name}
                  </button>
                );
              })}
            </div>

            {/* Linha 2: Acabamento + Lente + Câmera + Vista Explodida */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 pt-1 border-t border-white/10 items-center">
              {/* Acabamentos da armação */}
              <div className="md:col-span-4 flex items-center justify-between sm:justify-start gap-2">
                <span className="text-[11px] font-medium text-slate-400 whitespace-nowrap">
                  Armação:
                </span>
                <div className="flex items-center gap-1.5">
                  {EYEWEAR_FINISHES.map((fin) => {
                    const active = selectedFinish === fin.id;
                    return (
                      <button
                        key={fin.id}
                        type="button"
                        onClick={() => {
                          setSelectedFinish(fin.id);
                          if (displayMode === 'vitrine') setDisplayMode('solo');
                        }}
                        title={fin.label}
                        aria-label={fin.label}
                        className={`w-6 h-6 rounded-md border flex items-center justify-center cursor-pointer transition-transform ${
                          active
                            ? 'border-[#F5C451] scale-110'
                            : 'border-white/20 hover:border-[#D4AF37]/60'
                        }`}
                        style={{
                          background: `linear-gradient(135deg, ${fin.primaryHex} 60%, ${fin.accentHex} 100%)`,
                        }}
                      />
                    );
                  })}
                </div>
              </div>

              {/* Tratamento das lentes */}
              <div className="md:col-span-4 flex items-center justify-between sm:justify-start gap-2">
                <span className="text-[11px] font-medium text-slate-400 whitespace-nowrap">
                  Lente:
                </span>
                <div className="flex items-center gap-1.5">
                  {EYEWEAR_LENSES.map((lens) => {
                    const active = selectedLens === lens.id;
                    return (
                      <button
                        key={lens.id}
                        type="button"
                        onClick={() => {
                          setSelectedLens(lens.id);
                          if (displayMode === 'vitrine') setDisplayMode('solo');
                        }}
                        title={lens.label}
                        aria-label={lens.label}
                        className={`w-6 h-6 rounded-md border cursor-pointer transition-transform ${
                          active
                            ? 'border-[#F5C451] scale-110'
                            : 'border-white/20 hover:border-[#D4AF37]/60'
                        }`}
                        style={{ backgroundColor: lens.swatchHex }}
                      />
                    );
                  })}
                </div>
              </div>

              {/* Câmera rápida ou Vista Explodida */}
              <div className="md:col-span-4 flex items-center justify-between gap-2">
                {displayMode === 'solo' ? (
                  <label className="flex items-center gap-2 w-full text-[11px] text-slate-300">
                    <span className="whitespace-nowrap">Explosão:</span>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={Math.round(explodeFactor * 100)}
                      onChange={(e) => setExplodeFactor(Number(e.target.value) / 100)}
                      className="w-full accent-[#F5C451] cursor-pointer"
                    />
                    <span className="font-mono tabular-nums text-[#F5C451] w-8 text-right">
                      {Math.round(explodeFactor * 100)}%
                    </span>
                  </label>
                ) : (
                  <div className="flex items-center gap-1 ml-auto">
                    <Camera className="w-3.5 h-3.5 text-[#F5C451] mr-1" />
                    {(
                      [
                        { id: 'default', label: 'Geral' },
                        { id: 'front', label: 'Frente' },
                        { id: 'profile', label: 'Perfil' },
                        { id: 'top', label: 'Topo' },
                      ] as { id: CameraPreset; label: string }[]
                    ).map((cam) => (
                      <button
                        key={cam.id}
                        type="button"
                        onClick={() => setCameraPreset(cam.id)}
                        className={`px-2 py-1 rounded text-[11px] font-medium cursor-pointer whitespace-nowrap ${
                          cameraPreset === cam.id
                            ? 'bg-[#F5C451]/20 text-[#FFF1A8] border border-[#F5C451]/40'
                            : 'text-slate-300 hover:text-white border border-transparent'
                        }`}
                      >
                        {cam.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Catálogo Técnico de Todos os 8 Modelos para o Gerente & Dono */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        {EYEWEAR_MODELS.map((model) => {
          const active = selectedModel === model.id;
          const stockInfo = storeInventoryByModel[model.id];
          return (
            <button
              key={model.id}
              type="button"
              onClick={() => handleSelectModel(model.id, true)}
              className={`text-left tech-surface rounded-xl p-4 border transition-colors cursor-pointer space-y-2 ${
                active
                  ? 'border-[#F5C451] bg-[#F5C451]/[0.06]'
                  : 'border-[#D4AF37]/20 hover:border-[#F5C451]/50'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <h3 className="text-sm font-semibold text-white">{model.name}</h3>
                <span className="text-[11px] font-mono text-[#F5C451] tabular-nums shrink-0">
                  {model.lensWidthMm}□{model.bridgeMm}
                </span>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed line-clamp-2">
                {model.description}
              </p>
              <div className="pt-2 border-t border-white/10 flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-300">
                <span>
                  {stockInfo.totalUnits > 0
                    ? `${stockInfo.totalUnits} un. em estoque`
                    : 'Modelo catálogo'}
                </span>
                <span className="text-[#FFF1A8]">
                  {stockInfo.avgPrice > 0 ? formatBRL(stockInfo.avgPrice) : 'Inspecionar 3D'}
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};
