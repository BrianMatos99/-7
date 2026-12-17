import * as THREE from 'three';

export type EyewearModelId =
  | 'aviator'
  | 'wayfarer'
  | 'round'
  | 'cateye'
  | 'hexagonal'
  | 'clubmaster'
  | 'sport'
  | 'oversized';

export type EyewearFinishId =
  | 'piano_gold'
  | 'champagne_gold'
  | 'tortoise_gold'
  | 'titanium_obsidian'
  | 'crystal_gold';

export type EyewearLensId =
  | 'clear_ar'
  | 'blue_filter'
  | 'solar_obsidian'
  | 'solar_gold'
  | 'amber_drive'
  | 'photochromic';

export interface EyewearModelSpec {
  id: EyewearModelId;
  name: string;
  categoryLabel: string;
  materialNote: string;
  bridgeMm: number;
  lensWidthMm: number;
  templeMm: number;
  defaultFinish: EyewearFinishId;
  defaultLens: EyewearLensId;
  description: string;
}

export interface EyewearFinishSpec {
  id: EyewearFinishId;
  label: string;
  primaryHex: string;
  accentHex: string;
  frameColor: number;
  metalColor: number;
  metalness: number;
  roughness: number;
  clearcoat: number;
  useTortoiseTexture?: boolean;
  frameOpacity?: number;
}

export interface EyewearLensSpec {
  id: EyewearLensId;
  label: string;
  color: number;
  attenuationColor: number;
  opacityFallback: number;
  transmission: number;
  roughness: number;
  metalness: number;
  swatchHex: string;
}

export const EYEWEAR_MODELS: EyewearModelSpec[] = [
  {
    id: 'aviator',
    name: 'Aviador Clássico',
    categoryLabel: 'Solar & Grau · Liga Metálica',
    materialNote: 'Dupla barra frontal com plaquetas anatômicas',
    bridgeMm: 14,
    lensWidthMm: 58,
    templeMm: 140,
    defaultFinish: 'champagne_gold',
    defaultLens: 'solar_gold',
    description:
      'Silhueta piloto em gota chanfrada com barra dupla superior, ponte delgada e hastes finas com ponteiras.',
  },
  {
    id: 'wayfarer',
    name: 'Quadrado Wayfarer',
    categoryLabel: 'Receituário & Solar · Acetato',
    materialNote: 'Aro trapezoidal chanfrado com rebites em ouro',
    bridgeMm: 18,
    lensWidthMm: 52,
    templeMm: 145,
    defaultFinish: 'piano_gold',
    defaultLens: 'clear_ar',
    description:
      'Clássico atemporal em acetato Preto Piano com ponte fechadura, cantos estruturados e pinos metálicos dourados.',
  },
  {
    id: 'round',
    name: 'Redondo Pantos',
    categoryLabel: 'Atelier Retrô · Híbrido',
    materialNote: 'Perfil P3 leve com ponte arqueada',
    bridgeMm: 20,
    lensWidthMm: 48,
    templeMm: 145,
    defaultFinish: 'tortoise_gold',
    defaultLens: 'blue_filter',
    description:
      'Formato P3 equilibrado para rostos ovais e quadrados, combinando aro esbelto com hastes metálicas douradas.',
  },
  {
    id: 'cateye',
    name: 'Gatinho Atelier',
    categoryLabel: 'Editorial Feminino · Acetato',
    materialNote: 'Ângulos externos elevados e dobradiças douradas',
    bridgeMm: 17,
    lensWidthMm: 53,
    templeMm: 140,
    defaultFinish: 'piano_gold',
    defaultLens: 'solar_obsidian',
    description:
      'Frontal escultural com extremidades aladas ascendentes, chanfro polido e detalhes em ouro champanhe.',
  },
  {
    id: 'hexagonal',
    name: 'Hexagonal Minimalista',
    categoryLabel: 'Design Geométrico · Titânio',
    materialNote: 'Seis facetas finas de alta precisão',
    bridgeMm: 19,
    lensWidthMm: 50,
    templeMm: 145,
    defaultFinish: 'champagne_gold',
    defaultLens: 'clear_ar',
    description:
      'Aro sextavado ultraleve em metal escovado com ponte esculpida, plaquetas translúcidas e hastes finas.',
  },
  {
    id: 'clubmaster',
    name: 'Clubmaster Browline',
    categoryLabel: 'Executivo · Acetato + Metal',
    materialNote: 'Barra superior marcada + aro inferior dourado',
    bridgeMm: 21,
    lensWidthMm: 51,
    templeMm: 145,
    defaultFinish: 'piano_gold',
    defaultLens: 'amber_drive',
    description:
      'Construção híbrida com sobrancelha frontal em acetato denso, aro inferior metálico dourado e ponte chanfrada.',
  },
  {
    id: 'sport',
    name: 'Esportivo Envolvente',
    categoryLabel: 'Performance · Wrap Curvo',
    materialNote: 'Curvatura panorâmica com hastes anatômicas',
    bridgeMm: 16,
    lensWidthMm: 62,
    templeMm: 132,
    defaultFinish: 'titanium_obsidian',
    defaultLens: 'photochromic',
    description:
      'Envolvimento aerodinâmico com ponte integrada reforçada e hastes ergonômicas de alto apoio lateral.',
  },
  {
    id: 'oversized',
    name: 'Solar Quadrado Luxo',
    categoryLabel: 'Boutique Solar · Flat-Top',
    materialNote: 'Frontal arquitetônico espesso em alto brilho',
    bridgeMm: 19,
    lensWidthMm: 56,
    templeMm: 142,
    defaultFinish: 'crystal_gold',
    defaultLens: 'solar_obsidian',
    description:
      'Proporção ampla com linha superior reta marcante, bevel espesso e assinatura dourada nas charneiras.',
  },
];

export const EYEWEAR_FINISHES: EyewearFinishSpec[] = [
  {
    id: 'piano_gold',
    label: 'Preto Piano & Ouro',
    primaryHex: '#0B0A09',
    accentHex: '#F5C451',
    frameColor: 0x0b0a09,
    metalColor: 0xf5c451,
    metalness: 0.14,
    roughness: 0.18,
    clearcoat: 0.92,
  },
  {
    id: 'champagne_gold',
    label: 'Ouro Champanhe 18k',
    primaryHex: '#F5C451',
    accentHex: '#FFF1A8',
    frameColor: 0xf5c451,
    metalColor: 0xfff1a8,
    metalness: 0.92,
    roughness: 0.18,
    clearcoat: 0.45,
  },
  {
    id: 'tortoise_gold',
    label: 'Tartaruga Âmbar & Ouro',
    primaryHex: '#6E3F19',
    accentHex: '#D4AF37',
    frameColor: 0x8b5222,
    metalColor: 0xd4af37,
    metalness: 0.08,
    roughness: 0.2,
    clearcoat: 0.9,
    useTortoiseTexture: true,
  },
  {
    id: 'titanium_obsidian',
    label: 'Titânio Grafite & Ouro',
    primaryHex: '#27292E',
    accentHex: '#D4AF37',
    frameColor: 0x2a2d34,
    metalColor: 0xd4af37,
    metalness: 0.85,
    roughness: 0.26,
    clearcoat: 0.25,
  },
  {
    id: 'crystal_gold',
    label: 'Cristal Champanhe & Ouro',
    primaryHex: '#DFC793',
    accentHex: '#F5C451',
    frameColor: 0xe7d3a3,
    metalColor: 0xf5c451,
    metalness: 0.06,
    roughness: 0.12,
    clearcoat: 1.0,
    frameOpacity: 0.72,
  },
];

export const EYEWEAR_LENSES: EyewearLensSpec[] = [
  {
    id: 'clear_ar',
    label: 'Antirreflexo HD',
    color: 0xeaf2f8,
    attenuationColor: 0xdbeafe,
    opacityFallback: 0.28,
    transmission: 0.92,
    roughness: 0.04,
    metalness: 0.02,
    swatchHex: '#DCE9F5',
  },
  {
    id: 'blue_filter',
    label: 'Filtro Luz Azul',
    color: 0xfef3c7,
    attenuationColor: 0xfde68a,
    opacityFallback: 0.34,
    transmission: 0.86,
    roughness: 0.05,
    metalness: 0.04,
    swatchHex: '#FBE69C',
  },
  {
    id: 'solar_obsidian',
    label: 'Solar Fumê',
    color: 0x111318,
    attenuationColor: 0x090a0d,
    opacityFallback: 0.84,
    transmission: 0.25,
    roughness: 0.06,
    metalness: 0.15,
    swatchHex: '#1D2028',
  },
  {
    id: 'solar_gold',
    label: 'Espelhado Ouro',
    color: 0xd4af37,
    attenuationColor: 0x854d0e,
    opacityFallback: 0.78,
    transmission: 0.18,
    roughness: 0.05,
    metalness: 0.65,
    swatchHex: '#E3B946',
  },
  {
    id: 'amber_drive',
    label: 'Âmbar Contrast',
    color: 0xb4691e,
    attenuationColor: 0x78350f,
    opacityFallback: 0.62,
    transmission: 0.56,
    roughness: 0.06,
    metalness: 0.08,
    swatchHex: '#B86E22',
  },
  {
    id: 'photochromic',
    label: 'Fotossensível',
    color: 0x334155,
    attenuationColor: 0x1e293b,
    opacityFallback: 0.68,
    transmission: 0.48,
    roughness: 0.05,
    metalness: 0.1,
    swatchHex: '#435063',
  },
];

export interface EyewearTexturePack {
  marbleTexture: THREE.CanvasTexture;
  tortoiseTexture: THREE.CanvasTexture;
  contactShadowTexture: THREE.CanvasTexture;
}

export function createStoreProceduralTextures(maxAnisotropy: number): EyewearTexturePack {
  // 1. Mármore Preto Piano com veios dourados sutis (tons da loja)
  const mCanvas = document.createElement('canvas');
  mCanvas.width = 512;
  mCanvas.height = 512;
  const mCtx = mCanvas.getContext('2d');
  if (mCtx) {
    const grad = mCtx.createLinearGradient(0, 0, 512, 512);
    grad.addColorStop(0, '#09090b');
    grad.addColorStop(0.5, '#050507');
    grad.addColorStop(1, '#0d0b09');
    mCtx.fillStyle = grad;
    mCtx.fillRect(0, 0, 512, 512);

    // Veios sutis grafite e ouro fosco
    for (let i = 0; i < 16; i += 1) {
      mCtx.beginPath();
      let x = (i * 57) % 512;
      let y = 0;
      mCtx.moveTo(x, y);
      for (let step = 0; step < 14; step += 1) {
        x += Math.sin(i * 1.9 + step * 0.7) * 32;
        y += 512 / 13;
        mCtx.lineTo(x, y);
      }
      mCtx.strokeStyle =
        i % 3 === 0 ? 'rgba(245, 196, 81, 0.14)' : 'rgba(245, 242, 235, 0.055)';
      mCtx.lineWidth = i % 4 === 0 ? 1.6 : 0.85;
      mCtx.stroke();
    }
  }
  const marbleTexture = new THREE.CanvasTexture(mCanvas);
  marbleTexture.colorSpace = THREE.SRGBColorSpace;
  marbleTexture.wrapS = THREE.RepeatWrapping;
  marbleTexture.wrapT = THREE.RepeatWrapping;
  marbleTexture.anisotropy = maxAnisotropy;

  // 2. Acetato Tartaruga Âmbar & Ouro
  const tCanvas = document.createElement('canvas');
  tCanvas.width = 256;
  tCanvas.height = 256;
  const tCtx = tCanvas.getContext('2d');
  if (tCtx) {
    tCtx.fillStyle = '#3c1e0c';
    tCtx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 65; i += 1) {
      const cx = ((i * 73) % 256);
      const cy = ((i * 139) % 256);
      const rx = 10 + (i % 18);
      const ry = 7 + ((i * 3) % 14);
      tCtx.save();
      tCtx.translate(cx, cy);
      tCtx.rotate((i * 0.5) % Math.PI);
      const blotch = tCtx.createRadialGradient(0, 0, 1, 0, 0, rx);
      if (i % 3 === 0) {
        blotch.addColorStop(0, 'rgba(245, 180, 65, 0.85)');
        blotch.addColorStop(1, 'rgba(166, 94, 30, 0)');
      } else {
        blotch.addColorStop(0, 'rgba(18, 9, 4, 0.9)');
        blotch.addColorStop(1, 'rgba(60, 30, 12, 0)');
      }
      tCtx.fillStyle = blotch;
      tCtx.scale(1, ry / rx);
      tCtx.beginPath();
      tCtx.arc(0, 0, rx, 0, Math.PI * 2);
      tCtx.fill();
      tCtx.restore();
    }
  }
  const tortoiseTexture = new THREE.CanvasTexture(tCanvas);
  tortoiseTexture.colorSpace = THREE.SRGBColorSpace;
  tortoiseTexture.wrapS = THREE.RepeatWrapping;
  tortoiseTexture.wrapT = THREE.RepeatWrapping;
  tortoiseTexture.anisotropy = maxAnisotropy;

  // 3. Sombra radial de contato suave
  const sCanvas = document.createElement('canvas');
  sCanvas.width = 256;
  sCanvas.height = 256;
  const sCtx = sCanvas.getContext('2d');
  if (sCtx) {
    const rad = sCtx.createRadialGradient(128, 128, 10, 128, 128, 124);
    rad.addColorStop(0, 'rgba(0, 0, 0, 0.72)');
    rad.addColorStop(0.55, 'rgba(0, 0, 0, 0.3)');
    rad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    sCtx.fillStyle = rad;
    sCtx.fillRect(0, 0, 256, 256);
  }
  const contactShadowTexture = new THREE.CanvasTexture(sCanvas);

  return { marbleTexture, tortoiseTexture, contactShadowTexture };
}

interface LensContourConfig {
  innerPoints: THREE.Vector2[];
  outerPoints: THREE.Vector2[];
  rimDepth: number;
  lensHalfCenterX: number;
  bridgeHalfWidth: number;
  bridgeY: number;
  hasDoubleBrowBar?: boolean;
  hasBrowlineAcetate?: boolean;
  hasNosePads?: boolean;
  wrapAngleRad: number;
  templeAttachY: number;
}

function sampleSmoothContour(
  pts: [number, number][],
  subdivisions = 48
): THREE.Vector2[] {
  const vecs = pts.map(([x, y]) => new THREE.Vector2(x, y));
  const curve = new THREE.SplineCurve([...vecs, vecs[0]]);
  // Spaced points excludes duplicate endpoint if we slice 0..subdivisions-1
  const sampled = curve.getSpacedPoints(subdivisions);
  sampled.pop();
  return sampled;
}

function buildOffsetOuterContour(
  inner: THREE.Vector2[],
  baseThickness: number,
  topExtra = 0,
  wingOutX = 0,
  wingUpY = 0
): THREE.Vector2[] {
  const len = inner.length;
  return inner.map((p, i) => {
    const prev = inner[(i - 1 + len) % len];
    const next = inner[(i + 1) % len];
    const tx = next.x - prev.x;
    const ty = next.y - prev.y;
    // Outward normal for CCW contour is (ty, -tx)
    let nx = ty;
    let ny = -tx;
    const nLen = Math.hypot(nx, ny) || 1;
    nx /= nLen;
    ny /= nLen;

    // Guarantee outward direction relative to centroid (0,0)
    if (nx * p.x + ny * p.y < 0) {
      nx = -nx;
      ny = -ny;
    }

    const topFactor = Math.max(0, ny);
    const outerTopCorner = Math.max(0, p.x) * Math.max(0, p.y);
    const extraY = topExtra * topFactor + wingUpY * outerTopCorner;
    const extraX = wingOutX * outerTopCorner;

    return new THREE.Vector2(
      p.x + nx * baseThickness + extraX,
      p.y + ny * baseThickness + extraY
    );
  });
}

function getLensContour(modelId: EyewearModelId): LensContourConfig {
  switch (modelId) {
    case 'aviator': {
      // Gota clássica piloto (lado direito: x positivo aponta para têmpora)
      const inner = sampleSmoothContour(
        [
          [-0.44, 0.22],
          [-0.12, 0.31],
          [0.26, 0.30],
          [0.48, 0.16],
          [0.45, -0.14],
          [0.22, -0.36],
          [-0.12, -0.34],
          [-0.40, -0.11],
        ],
        52
      );
      return {
        innerPoints: inner,
        outerPoints: buildOffsetOuterContour(inner, 0.048, 0.01),
        rimDepth: 0.055,
        lensHalfCenterX: 0.61,
        bridgeHalfWidth: 0.18,
        bridgeY: 0.23,
        hasDoubleBrowBar: true,
        hasNosePads: true,
        wrapAngleRad: 0.07,
        templeAttachY: 0.17,
      };
    }

    case 'wayfarer': {
      const inner = sampleSmoothContour(
        [
          [-0.41, 0.22],
          [-0.10, 0.27],
          [0.26, 0.28],
          [0.44, 0.22],
          [0.41, -0.12],
          [0.26, -0.28],
          [-0.12, -0.28],
          [-0.39, -0.12],
        ],
        48
      );
      return {
        innerPoints: inner,
        outerPoints: buildOffsetOuterContour(inner, 0.095, 0.04, 0.14, 0.06),
        rimDepth: 0.095,
        lensHalfCenterX: 0.62,
        bridgeHalfWidth: 0.19,
        bridgeY: 0.18,
        hasNosePads: false,
        wrapAngleRad: 0.05,
        templeAttachY: 0.21,
      };
    }

    case 'round': {
      const pts: THREE.Vector2[] = [];
      const count = 48;
      for (let i = 0; i < count; i += 1) {
        const a = (i / count) * Math.PI * 2;
        const rX = 0.37;
        const rY = a > 0 && a < Math.PI ? 0.35 : 0.38;
        pts.push(new THREE.Vector2(Math.cos(a) * rX, Math.sin(a) * rY));
      }
      return {
        innerPoints: pts,
        outerPoints: buildOffsetOuterContour(pts, 0.072, 0.015),
        rimDepth: 0.07,
        lensHalfCenterX: 0.56,
        bridgeHalfWidth: 0.19,
        bridgeY: 0.12,
        hasNosePads: false,
        wrapAngleRad: 0.03,
        templeAttachY: 0.11,
      };
    }

    case 'cateye': {
      const inner = sampleSmoothContour(
        [
          [-0.38, 0.15],
          [-0.08, 0.24],
          [0.26, 0.29],
          [0.48, 0.31],
          [0.39, -0.05],
          [0.19, -0.26],
          [-0.14, -0.25],
          [-0.37, -0.06],
        ],
        52
      );
      return {
        innerPoints: inner,
        outerPoints: buildOffsetOuterContour(inner, 0.088, 0.035, 0.35, 0.24),
        rimDepth: 0.088,
        lensHalfCenterX: 0.60,
        bridgeHalfWidth: 0.19,
        bridgeY: 0.14,
        hasNosePads: false,
        wrapAngleRad: 0.06,
        templeAttachY: 0.24,
      };
    }

    case 'hexagonal': {
      // Polígono sextavado levemente suavizado
      const rawVerts: [number, number][] = [
        [-0.39, 0.04],
        [-0.22, 0.30],
        [0.22, 0.30],
        [0.41, 0.04],
        [0.22, -0.30],
        [-0.22, -0.30],
      ];
      const inner: THREE.Vector2[] = [];
      for (let i = 0; i < rawVerts.length; i += 1) {
        const [x1, y1] = rawVerts[i];
        const [x2, y2] = rawVerts[(i + 1) % rawVerts.length];
        for (let s = 0; s < 6; s += 1) {
          const t = s / 6;
          inner.push(new THREE.Vector2(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t));
        }
      }
      return {
        innerPoints: inner,
        outerPoints: buildOffsetOuterContour(inner, 0.044, 0.006),
        rimDepth: 0.05,
        lensHalfCenterX: 0.58,
        bridgeHalfWidth: 0.17,
        bridgeY: 0.14,
        hasNosePads: true,
        wrapAngleRad: 0.03,
        templeAttachY: 0.10,
      };
    }

    case 'clubmaster': {
      const inner = sampleSmoothContour(
        [
          [-0.38, 0.17],
          [-0.08, 0.25],
          [0.24, 0.25],
          [0.41, 0.18],
          [0.37, -0.13],
          [0.18, -0.27],
          [-0.14, -0.27],
          [-0.35, -0.11],
        ],
        48
      );
      return {
        innerPoints: inner,
        outerPoints: buildOffsetOuterContour(inner, 0.045, 0.015),
        rimDepth: 0.056,
        lensHalfCenterX: 0.59,
        bridgeHalfWidth: 0.2,
        bridgeY: 0.15,
        hasBrowlineAcetate: true,
        hasNosePads: true,
        wrapAngleRad: 0.04,
        templeAttachY: 0.18,
      };
    }

    case 'sport': {
      const inner = sampleSmoothContour(
        [
          [-0.47, 0.17],
          [-0.12, 0.25],
          [0.30, 0.24],
          [0.52, 0.12],
          [0.48, -0.15],
          [0.20, -0.26],
          [-0.18, -0.24],
          [-0.45, -0.10],
        ],
        52
      );
      return {
        innerPoints: inner,
        outerPoints: buildOffsetOuterContour(inner, 0.068, 0.035, 0.12, 0.04),
        rimDepth: 0.08,
        lensHalfCenterX: 0.62,
        bridgeHalfWidth: 0.14,
        bridgeY: 0.16,
        hasDoubleBrowBar: false,
        hasNosePads: true,
        wrapAngleRad: 0.18,
        templeAttachY: 0.15,
      };
    }

    case 'oversized': {
      const inner = sampleSmoothContour(
        [
          [-0.44, 0.27],
          [0.0, 0.29],
          [0.44, 0.27],
          [0.46, -0.05],
          [0.34, -0.34],
          [0.0, -0.37],
          [-0.34, -0.34],
          [-0.44, -0.05],
        ],
        52
      );
      return {
        innerPoints: inner,
        outerPoints: buildOffsetOuterContour(inner, 0.105, 0.045, 0.12, 0.05),
        rimDepth: 0.105,
        lensHalfCenterX: 0.65,
        bridgeHalfWidth: 0.19,
        bridgeY: 0.2,
        hasNosePads: false,
        wrapAngleRad: 0.07,
        templeAttachY: 0.22,
      };
    }
  }
}

function mirrorContourX(points: THREE.Vector2[]): THREE.Vector2[] {
  // Reversing order preserves CCW winding when negating X
  return [...points].reverse().map((p) => new THREE.Vector2(-p.x, p.y));
}

function makeShapeFromPoints(points: THREE.Vector2[]): THREE.Shape {
  const shape = new THREE.Shape();
  if (points.length === 0) return shape;
  shape.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i += 1) {
    shape.lineTo(points[i].x, points[i].y);
  }
  shape.closePath();
  return shape;
}

function makePathFromPoints(points: THREE.Vector2[]): THREE.Path {
  const path = new THREE.Path();
  if (points.length === 0) return path;
  path.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i += 1) {
    path.lineTo(points[i].x, points[i].y);
  }
  path.closePath();
  return path;
}

export interface EyewearMaterialSet {
  frameMat: THREE.MeshPhysicalMaterial;
  metalMat: THREE.MeshPhysicalMaterial;
  lensMat: THREE.MeshPhysicalMaterial;
  padMat: THREE.MeshPhysicalMaterial;
}

export function createEyewearMaterials(
  finish: EyewearFinishSpec,
  lens: EyewearLensSpec,
  textures: EyewearTexturePack,
  isSoftwareGl: boolean
): EyewearMaterialSet {
  const frameMat = new THREE.MeshPhysicalMaterial({
    color: finish.useTortoiseTexture ? 0xffffff : finish.frameColor,
    map: finish.useTortoiseTexture ? textures.tortoiseTexture : null,
    metalness: finish.metalness,
    roughness: finish.roughness,
    clearcoat: finish.clearcoat,
    clearcoatRoughness: 0.08,
    anisotropy: finish.metalness > 0.6 ? 0.7 : 0,
    transparent: Boolean(finish.frameOpacity && finish.frameOpacity < 1),
    opacity: finish.frameOpacity ?? 1,
  });

  const metalMat = new THREE.MeshPhysicalMaterial({
    color: finish.metalColor,
    metalness: 0.94,
    roughness: 0.16,
    clearcoat: 0.4,
    anisotropy: 0.8,
  });

  const lensMat = new THREE.MeshPhysicalMaterial({
    color: lens.color,
    metalness: lens.metalness,
    roughness: lens.roughness,
    transmission: isSoftwareGl ? 0 : lens.transmission,
    ior: 1.56,
    thickness: 0.35,
    attenuationColor: new THREE.Color(lens.attenuationColor),
    attenuationDistance: 1.2,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    transparent: true,
    opacity: isSoftwareGl ? lens.opacityFallback : 0.98,
    side: THREE.DoubleSide,
  });

  const padMat = new THREE.MeshPhysicalMaterial({
    color: 0xf8f4e8,
    metalness: 0,
    roughness: 0.25,
    transparent: true,
    opacity: 0.65,
  });

  return { frameMat, metalMat, lensMat, padMat };
}

export interface ExplodablePart {
  object: THREE.Object3D;
  basePos: THREE.Vector3;
  explodeOffset: THREE.Vector3;
}

export interface BuiltEyewearAssembly {
  group: THREE.Group;
  explodableParts: ExplodablePart[];
  disposableGeometries: THREE.BufferGeometry[];
}

export function buildEyewearAssembly(
  modelId: EyewearModelId,
  materials: EyewearMaterialSet
): BuiltEyewearAssembly {
  const spec = getLensContour(modelId);
  const group = new THREE.Group();
  group.name = `eyewear_${modelId}`;
  const explodableParts: ExplodablePart[] = [];
  const disposableGeometries: THREE.BufferGeometry[] = [];

  const registerExplode = (object: THREE.Object3D, ox: number, oy: number, oz: number) => {
    explodableParts.push({
      object,
      basePos: object.position.clone(),
      explodeOffset: new THREE.Vector3(ox, oy, oz),
    });
  };

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposableGeometries.push(g);
    return g;
  };

  const isMetalPrimary =
    modelId === 'aviator' || modelId === 'hexagonal' || modelId === 'clubmaster';
  const rimMaterial = isMetalPrimary ? materials.metalMat : materials.frameMat;

  // Build Left (-1) and Right (+1) eye rims + lenses
  for (const side of [-1, 1] as const) {
    const innerPts = side === 1 ? spec.innerPoints : mirrorContourX(spec.innerPoints);
    const outerPts = side === 1 ? spec.outerPoints : mirrorContourX(spec.outerPoints);

    // 1. Aro frontal (ExtrudeGeometry com furo interno da lente)
    const rimShape = makeShapeFromPoints(outerPts);
    rimShape.holes.push(makePathFromPoints(innerPts));
    const rimGeo = trackGeo(
      new THREE.ExtrudeGeometry(rimShape, {
        depth: spec.rimDepth,
        bevelEnabled: true,
        bevelThickness: 0.014,
        bevelSize: 0.012,
        bevelSegments: 3,
        curveSegments: 16,
      })
    );
    rimGeo.translate(0, 0, -spec.rimDepth / 2);
    rimGeo.computeVertexNormals();

    const eyePivot = new THREE.Group();
    eyePivot.position.set(side * spec.lensHalfCenterX, 0, 0);
    eyePivot.rotation.y = -side * spec.wrapAngleRad;
    group.add(eyePivot);

    const rimMesh = new THREE.Mesh(rimGeo, rimMaterial);
    rimMesh.castShadow = true;
    rimMesh.receiveShadow = true;
    eyePivot.add(rimMesh);
    registerExplode(rimMesh, side * 0.14, 0, 0.22);

    // 2. Lente oftálmica/solar chanfrada encaixada no aro
    const lensShape = makeShapeFromPoints(innerPts);
    const lensGeo = trackGeo(
      new THREE.ExtrudeGeometry(lensShape, {
        depth: 0.022,
        bevelEnabled: true,
        bevelThickness: 0.008,
        bevelSize: 0.006,
        bevelSegments: 2,
        curveSegments: 16,
      })
    );
    lensGeo.translate(0, 0, -0.011);
    lensGeo.computeVertexNormals();

    const lensMesh = new THREE.Mesh(lensGeo, materials.lensMat);
    lensMesh.position.set(0, 0, 0.006);
    eyePivot.add(lensMesh);
    registerExplode(lensMesh, side * 0.18, 0, 0.58);

    // 3. Sobrancelha superior em acetato no modelo Clubmaster
    if (spec.hasBrowlineAcetate) {
      const browPts = sampleSmoothContour(
        side === 1
          ? [
              [-0.41, 0.18],
              [-0.08, 0.29],
              [0.32, 0.29],
              [0.48, 0.20],
              [0.44, 0.11],
              [0.24, 0.19],
              [-0.09, 0.19],
              [-0.36, 0.11],
            ]
          : [
              [-0.48, 0.20],
              [-0.32, 0.29],
              [0.08, 0.29],
              [0.41, 0.18],
              [0.36, 0.11],
              [0.09, 0.19],
              [-0.24, 0.19],
              [-0.44, 0.11],
            ],
        32
      );
      const browGeo = trackGeo(
        new THREE.ExtrudeGeometry(makeShapeFromPoints(browPts), {
          depth: 0.075,
          bevelEnabled: true,
          bevelThickness: 0.014,
          bevelSize: 0.012,
          bevelSegments: 2,
        })
      );
      browGeo.translate(0, 0, -0.0375);
      browGeo.computeVertexNormals();
      const browMesh = new THREE.Mesh(browGeo, materials.frameMat);
      browMesh.position.set(0, 0.02, 0.008);
      browMesh.castShadow = true;
      eyePivot.add(browMesh);
      registerExplode(browMesh, side * 0.12, 0.22, 0.34);
    }

    // 4. Pino / Plaqueta metálica da charneira + dobradiça lateral
    const outerMaxX = outerPts.reduce((m, p) => (side === 1 ? Math.max(m, p.x) : Math.min(m, p.x)), 0);
    const hingeGroup = new THREE.Group();
    hingeGroup.position.set(outerMaxX + side * 0.01, spec.templeAttachY, -0.03);

    const lugGeo = trackGeo(new THREE.BoxGeometry(0.08, 0.055, 0.085));
    const lugMesh = new THREE.Mesh(lugGeo, materials.metalMat);
    lugMesh.position.set(side * 0.02, 0, -0.015);
    hingeGroup.add(lugMesh);

    const barrelGeo = trackGeo(new THREE.CylinderGeometry(0.022, 0.022, 0.068, 14));
    const barrelMesh = new THREE.Mesh(barrelGeo, materials.metalMat);
    barrelMesh.position.set(side * 0.048, 0, -0.055);
    hingeGroup.add(barrelMesh);

    // Rebite decorativo frontal em ouro (estilo clássico)
    if (!isMetalPrimary) {
      const rivetGeo = trackGeo(new THREE.CylinderGeometry(0.016, 0.016, 0.018, 12));
      rivetGeo.rotateX(Math.PI / 2);
      const rivetMesh = new THREE.Mesh(rivetGeo, materials.metalMat);
      rivetMesh.position.set(-side * 0.032, 0.005, spec.rimDepth / 2 + 0.02);
      hingeGroup.add(rivetMesh);
    }

    eyePivot.add(hingeGroup);
    registerExplode(hingeGroup, side * 0.32, 0.05, 0.08);

    // 5. Haste lateral escultural + ponteira anatômica
    const templeGroup = new THREE.Group();
    const tAttachX = outerMaxX + side * 0.058;
    const templeStart = new THREE.Vector3(tAttachX, spec.templeAttachY, -0.06);
    const templeMid = new THREE.Vector3(
      tAttachX + side * 0.035,
      spec.templeAttachY + 0.015,
      -0.82
    );
    const templeEar = new THREE.Vector3(
      tAttachX - side * 0.015,
      spec.templeAttachY - 0.015,
      -1.36
    );
    const templeTipEnd = new THREE.Vector3(
      tAttachX - side * 0.055,
      spec.templeAttachY - 0.27,
      -1.62
    );

    const mainArmCurve = new THREE.CatmullRomCurve3([templeStart, templeMid, templeEar]);
    const armRadius = modelId === 'wayfarer' || modelId === 'oversized' || modelId === 'sport' ? 0.034 : 0.022;
    const armGeo = trackGeo(new THREE.TubeGeometry(mainArmCurve, 24, armRadius, 12, false));
    const armMesh = new THREE.Mesh(
      armGeo,
      modelId === 'wayfarer' || modelId === 'cateye' || modelId === 'oversized' || modelId === 'sport'
        ? materials.frameMat
        : materials.metalMat
    );
    armMesh.castShadow = true;
    templeGroup.add(armMesh);

    // Detalhe dourado próximo à dobradiça da haste
    const collarCurve = new THREE.CatmullRomCurve3([
      templeStart,
      new THREE.Vector3(tAttachX + side * 0.012, spec.templeAttachY + 0.004, -0.24),
    ]);
    const collarGeo = trackGeo(new THREE.TubeGeometry(collarCurve, 8, armRadius + 0.005, 12, false));
    templeGroup.add(new THREE.Mesh(collarGeo, materials.metalMat));

    // Ponteira atrás da orelha
    const tipCurve = new THREE.CatmullRomCurve3([templeEar, templeTipEnd]);
    const tipGeo = trackGeo(new THREE.TubeGeometry(tipCurve, 14, armRadius + 0.01, 12, false));
    const tipMesh = new THREE.Mesh(tipGeo, materials.frameMat);
    tipMesh.castShadow = true;
    templeGroup.add(tipMesh);

    eyePivot.add(templeGroup);
    registerExplode(templeGroup, side * 0.45, 0, -0.36);

    // 6. Plaquetas nasais anatômicas (para armações metálicas / browline / wrap)
    if (spec.hasNosePads) {
      const padGroup = new THREE.Group();
      const padWireCurve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(-side * 0.36, 0.02, -0.02),
        new THREE.Vector3(-side * 0.34, -0.02, -0.10),
        new THREE.Vector3(-side * 0.38, -0.07, -0.13)
      );
      const wireGeo = trackGeo(new THREE.TubeGeometry(padWireCurve, 10, 0.011, 8, false));
      padGroup.add(new THREE.Mesh(wireGeo, materials.metalMat));

      const padGeo = trackGeo(new THREE.SphereGeometry(0.036, 12, 12));
      padGeo.scale(0.55, 1.35, 0.45);
      const padMesh = new THREE.Mesh(padGeo, materials.padMat);
      padMesh.position.set(-side * 0.38, -0.07, -0.135);
      padMesh.rotation.z = side * 0.25;
      padGroup.add(padMesh);

      eyePivot.add(padGroup);
      registerExplode(padGroup, side * 0.05, -0.14, -0.22);
    }
  }

  // 7. Ponte Nasal Central
  const bridgeGroup = new THREE.Group();
  const bw = spec.bridgeHalfWidth;
  const bridgeCurve = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(-bw - 0.04, spec.bridgeY, 0.01),
    new THREE.Vector3(0, spec.bridgeY + (isMetalPrimary ? 0.075 : 0.045), 0.04),
    new THREE.Vector3(bw + 0.04, spec.bridgeY, 0.01)
  );
  const bridgeRadius = isMetalPrimary ? 0.024 : 0.046;
  const bridgeGeo = trackGeo(new THREE.TubeGeometry(bridgeCurve, 16, bridgeRadius, 12, false));
  const bridgeMesh = new THREE.Mesh(bridgeGeo, rimMaterial);
  bridgeMesh.castShadow = true;
  bridgeGroup.add(bridgeMesh);

  if (spec.hasDoubleBrowBar) {
    const browCurve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(-bw - 0.14, 0.34, 0.015),
      new THREE.Vector3(0, 0.37, 0.035),
      new THREE.Vector3(bw + 0.14, 0.34, 0.015)
    );
    const browBarGeo = trackGeo(new THREE.TubeGeometry(browCurve, 16, 0.022, 12, false));
    const browBarMesh = new THREE.Mesh(browBarGeo, materials.metalMat);
    browBarMesh.castShadow = true;
    bridgeGroup.add(browBarMesh);
  }

  group.add(bridgeGroup);
  registerExplode(bridgeGroup, 0, 0.22, 0.35);

  return { group, explodableParts, disposableGeometries };
}
