import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { RotateCcw } from 'lucide-react';

export type Optical3DMode = 'lens_physics' | 'refraction_ray' | 'frame_metrology';
export type Optical3DTreatment =
  | 'comum'
  | 'antirreflexo'
  | 'filtro_azul'
  | 'fotossensivel'
  | 'alto_indice';

interface Props {
  mode: Optical3DMode;
  treatment?: Optical3DTreatment;
  diopter?: number;
  refractiveIndex?: number;
  dnpOd?: number;
  dnpOe?: number;
  alturaCentro?: number;
  ponte?: number;
  className?: string;
}

export interface EmpiricalLensMetrics {
  diopter: number;
  refractiveIndex: number;
  centerThicknessMm: number;
  edgeThicknessMm: number;
  sagittaMm: number;
  focalLengthMm: number | null;
  volumeReductionPct: number;
}

export function calculateEmpiricalLensMetrics(
  diopter: number,
  refractiveIndex: number
): EmpiricalLensMetrics {
  const n = Math.max(1.48, Math.min(1.76, refractiveIndex));
  const semiDiameterMm = 34; // Bloco oftálmico 68 mm padrão
  const absPower = Math.abs(diopter);

  // Fórmula de sagitta oftálmica empírica: s = (r^2 * |D|) / (2000 * (n - 1))
  const sag = (semiDiameterMm * semiDiameterMm * absPower) / (2000 * (n - 1));
  const sagBaseline = (semiDiameterMm * semiDiameterMm * absPower) / (2000 * (1.5 - 1));

  let centerMm = 1.6;
  let edgeMm = 1.6;

  if (diopter < -0.05) {
    centerMm = n >= 1.67 ? 1.2 : 1.5;
    edgeMm = centerMm + sag;
  } else if (diopter > 0.05) {
    edgeMm = 1.1;
    centerMm = edgeMm + sag;
  } else {
    centerMm = 1.8;
    edgeMm = 1.8;
  }

  const baseMax = diopter < 0 ? 1.5 + sagBaseline : 1.1 + sagBaseline;
  const curMax = Math.max(centerMm, edgeMm);
  const reduction =
    baseMax > 0.1 ? Math.max(0, Math.round(((baseMax - curMax) / baseMax) * 100)) : 0;

  return {
    diopter,
    refractiveIndex: n,
    centerThicknessMm: Number(centerMm.toFixed(2)),
    edgeThicknessMm: Number(edgeMm.toFixed(2)),
    sagittaMm: Number(sag.toFixed(2)),
    focalLengthMm: absPower >= 0.25 ? Math.round(1000 / absPower) : null,
    volumeReductionPct: reduction,
  };
}

function buildLensLatheGeometry(
  diopter: number,
  refractiveIndex: number,
  radiusScale = 1.45,
  mmToScene = 0.085
): THREE.LatheGeometry {
  const metrics = calculateEmpiricalLensMetrics(diopter, refractiveIndex);
  const halfCenter = (metrics.centerThicknessMm * mmToScene) / 2;
  const halfEdge = (metrics.edgeThicknessMm * mmToScene) / 2;
  const steps = 28;
  const points: THREE.Vector2[] = [];

  // Perfil inferior (face posterior côncava/convexa)
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const r = t * radiusScale;
    const quad = t * t;
    const yHalf = halfCenter + (halfEdge - halfCenter) * quad;
    // Curvatura base oftálmica suave (+base curve)
    const baseCurve = -0.14 * (1 - quad);
    points.push(new THREE.Vector2(r, -yHalf + baseCurve));
  }

  // Perfil superior (face anterior) do aro externo até o centro óptico
  for (let i = steps; i >= 0; i--) {
    const t = i / steps;
    const r = t * radiusScale;
    const quad = t * t;
    const yHalf = halfCenter + (halfEdge - halfCenter) * quad;
    const baseCurve = -0.14 * (1 - quad);
    points.push(new THREE.Vector2(r, yHalf + baseCurve));
  }

  const geom = new THREE.LatheGeometry(points, 64);
  geom.computeVertexNormals();
  return geom;
}

export const Optical3DEmpiricalCanvas: React.FC<Props> = ({
  mode,
  treatment = 'antirreflexo',
  diopter = -3.0,
  refractiveIndex = 1.67,
  dnpOd = 31.5,
  dnpOe = 31.5,
  alturaCentro = 18,
  ponte = 18,
  className = '',
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);
  const [autoRotate, setAutoRotate] = useState(true);
  const autoRotateRef = useRef(true);
  const cameraResetRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    autoRotateRef.current = autoRotate;
  }, [autoRotate]);

  const metrics = useMemo(
    () => calculateEmpiricalLensMetrics(diopter, refractiveIndex),
    [diopter, refractiveIndex]
  );

  const baselineMetrics = useMemo(
    () => calculateEmpiricalLensMetrics(diopter, 1.5),
    [diopter]
  );

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    const width = Math.max(280, container.clientWidth);
    const height = Math.max(220, container.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;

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

    const camera = new THREE.PerspectiveCamera(36, width / height, 0.1, 60);

    // Iluminação de estúdio em 3 pontos (Key dourada, Fill suave, Rim analítica)
    const ambient = new THREE.AmbientLight(0xf5f2eb, 0.55);
    scene.add(ambient);

    const keyLight = new THREE.DirectionalLight(0xfff1a8, 2.2);
    keyLight.position.set(4.5, 6.2, 5.0);
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xd4af37, 0.9);
    fillLight.position.set(-5.0, 2.4, 3.2);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0xa5b4fc, 1.1);
    rimLight.position.set(0.5, 3.5, -6.0);
    scene.add(rimLight);

    // Base empírica calibrada em milímetros
    const grid = new THREE.GridHelper(9, 18, 0xd4af37, 0x242018);
    grid.position.y = -1.35;
    const gridMaterials = Array.isArray(grid.material) ? grid.material : [grid.material];
    gridMaterials.forEach((m) => {
      m.transparent = true;
      m.opacity = 0.28;
    });
    scene.add(grid);

    const rootGroup = new THREE.Group();
    scene.add(rootGroup);

    const disposableGeometries: THREE.BufferGeometry[] = [];
    const disposableMaterials: THREE.Material[] = [];

    const createLensMaterial = (tintHex: number, opacityFactor = 0.92) => {
      const mat = new THREE.MeshPhysicalMaterial({
        color: tintHex,
        metalness: 0.04,
        roughness: treatment === 'comum' ? 0.16 : 0.04,
        transmission: treatment === 'fotossensivel' ? 0.62 : 0.88,
        thickness: 0.85,
        ior: refractiveIndex,
        clearcoat: 1.0,
        clearcoatRoughness: treatment === 'comum' ? 0.14 : 0.03,
        reflectivity: treatment === 'comum' ? 0.95 : 0.32,
        transparent: true,
        opacity: opacityFactor,
        side: THREE.DoubleSide,
      });
      disposableMaterials.push(mat);
      return mat;
    };

    const lensTint =
      treatment === 'filtro_azul'
        ? 0xfef3c7
        : treatment === 'fotossensivel'
          ? 0x475569
          : treatment === 'alto_indice'
            ? 0xfef9e7
            : 0xe2e8f0;

    if (mode === 'lens_physics') {
      // Comparação empírica 3D: Bloco Padrão 1.50 vs Bloco Selecionado (ex.: 1.67)
      const stdGeom = buildLensLatheGeometry(diopter, 1.5, 1.28, 0.095);
      const stdMat = new THREE.MeshPhysicalMaterial({
        color: 0x94a3b8,
        roughness: 0.12,
        transmission: 0.72,
        ior: 1.5,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
      });
      disposableGeometries.push(stdGeom);
      disposableMaterials.push(stdMat);

      const stdMesh = new THREE.Mesh(stdGeom, stdMat);
      stdMesh.position.set(-1.55, 0.05, 0);
      stdMesh.rotation.x = Math.PI * 0.42;
      rootGroup.add(stdMesh);

      const activeGeom = buildLensLatheGeometry(diopter, refractiveIndex, 1.28, 0.095);
      const activeMat = createLensMaterial(lensTint, 0.94);
      disposableGeometries.push(activeGeom);

      const activeMesh = new THREE.Mesh(activeGeom, activeMat);
      activeMesh.position.set(1.55, 0.05, 0);
      activeMesh.rotation.x = Math.PI * 0.42;
      rootGroup.add(activeMesh);

      // Anéis de precisão óptica em dourado ao redor das bordas
      const ringGeom = new THREE.TorusGeometry(1.29, 0.014, 12, 64);
      const ringMat = new THREE.MeshStandardMaterial({
        color: 0xf5c451,
        metalness: 0.85,
        roughness: 0.22,
      });
      disposableGeometries.push(ringGeom);
      disposableMaterials.push(ringMat);

      const ringActive = new THREE.Mesh(ringGeom, ringMat);
      ringActive.position.copy(activeMesh.position);
      ringActive.rotation.x = Math.PI * 0.42 + Math.PI / 2;
      rootGroup.add(ringActive);
    } else if (mode === 'refraction_ray') {
      // Lente em corte lateral 3D + feixes de luz refratados empiricamente pela dioptria
      const lensGeom = buildLensLatheGeometry(diopter, refractiveIndex, 1.5, 0.11);
      const lensMat = createLensMaterial(lensTint, 0.9);
      disposableGeometries.push(lensGeom);

      const lensMesh = new THREE.Mesh(lensGeom, lensMat);
      lensMesh.rotation.z = Math.PI / 2;
      rootGroup.add(lensMesh);

      const opticalAxisGeom = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(-4.2, 0, 0),
        new THREE.Vector3(4.2, 0, 0),
      ]);
      const axisMat = new THREE.LineBasicMaterial({
        color: 0xd4af37,
        transparent: true,
        opacity: 0.45,
      });
      disposableGeometries.push(opticalAxisGeom);
      disposableMaterials.push(axisMat);
      rootGroup.add(new THREE.Line(opticalAxisGeom, axisMat));

      // 5 raios de luz paralelos incidentes da esquerda -> refração pela dioptria
      const rayOffsets = [-1.1, -0.55, 0, 0.55, 1.1];
      const convergence = Math.max(-0.55, Math.min(0.65, diopter * 0.14));
      const rayMat = new THREE.LineBasicMaterial({ color: 0xfff1a8 });
      disposableMaterials.push(rayMat);

      for (const yOff of rayOffsets) {
        const yOut = yOff * (1 - convergence * 1.45);
        const pts = [
          new THREE.Vector3(-3.8, yOff, 0),
          new THREE.Vector3(-0.08, yOff, 0),
          new THREE.Vector3(0.08, yOff * (1 - convergence * 0.12), 0),
          new THREE.Vector3(3.6, yOut, 0),
        ];
        const rGeom = new THREE.BufferGeometry().setFromPoints(pts);
        disposableGeometries.push(rGeom);
        rootGroup.add(new THREE.Line(rGeom, rayMat));
      }

      // Plano retiniano de referência (em Z/X direito)
      const retinaGeom = new THREE.PlaneGeometry(0.04, 2.8);
      const retinaMat = new THREE.MeshBasicMaterial({
        color: 0xf5c451,
        transparent: true,
        opacity: 0.22,
        side: THREE.DoubleSide,
      });
      disposableGeometries.push(retinaGeom);
      disposableMaterials.push(retinaMat);
      const retinaMesh = new THREE.Mesh(retinaGeom, retinaMat);
      retinaMesh.position.set(3.2, 0, 0);
      retinaMesh.rotation.y = Math.PI / 2;
      rootGroup.add(retinaMesh);
    } else {
      // Centragem 3D empírica: Armação Titânio Dourado + Lentes + Cruz Pupilar DNP OD/OE
      const goldMetal = new THREE.MeshStandardMaterial({
        color: 0xf5c451,
        metalness: 0.88,
        roughness: 0.2,
      });
      const lensMat = createLensMaterial(0xe2e8f0, 0.55);
      disposableMaterials.push(goldMetal);

      const bridgeUnits = Math.max(0.32, Math.min(0.75, ponte * 0.025));
      const rimRadius = 1.02;
      const centerOffset = bridgeUnits / 2 + rimRadius;

      const rimGeom = new THREE.TorusGeometry(rimRadius, 0.042, 16, 64);
      const lensDiscGeom = new THREE.CylinderGeometry(rimRadius - 0.02, rimRadius - 0.02, 0.06, 48);
      disposableGeometries.push(rimGeom, lensDiscGeom);

      const leftRim = new THREE.Mesh(rimGeom, goldMetal);
      leftRim.position.set(-centerOffset, 0, 0);
      rootGroup.add(leftRim);

      const rightRim = new THREE.Mesh(rimGeom, goldMetal);
      rightRim.position.set(centerOffset, 0, 0);
      rootGroup.add(rightRim);

      const leftLens = new THREE.Mesh(lensDiscGeom, lensMat);
      leftLens.rotation.x = Math.PI / 2;
      leftLens.position.set(-centerOffset, 0, 0);
      rootGroup.add(leftLens);

      const rightLens = new THREE.Mesh(lensDiscGeom, lensMat);
      rightLens.rotation.x = Math.PI / 2;
      rightLens.position.set(centerOffset, 0, 0);
      rootGroup.add(rightLens);

      // Ponte nasal curva
      const bridgeCurve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(-bridgeUnits / 2, 0.14, 0),
        new THREE.Vector3(0, 0.34, 0.08),
        new THREE.Vector3(bridgeUnits / 2, 0.14, 0)
      );
      const bridgeGeom = new THREE.TubeGeometry(bridgeCurve, 20, 0.036, 10, false);
      disposableGeometries.push(bridgeGeom);
      rootGroup.add(new THREE.Mesh(bridgeGeom, goldMetal));

      // Hastes laterais (140 mm escalados)
      for (const side of [-1, 1]) {
        const templeCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(side * (centerOffset + rimRadius), 0.12, 0),
          new THREE.Vector3(side * (centerOffset + rimRadius + 0.08), 0.12, -1.3),
          new THREE.Vector3(side * (centerOffset + rimRadius - 0.05), -0.18, -2.5),
        ]);
        const templeGeom = new THREE.TubeGeometry(templeCurve, 24, 0.032, 10, false);
        disposableGeometries.push(templeGeom);
        rootGroup.add(new THREE.Mesh(templeGeom, goldMetal));
      }

      // Pontos pupilares empíricos a partir de DNP OD, DNP OE e Altura Óptica
      const pupilDotGeom = new THREE.SphereGeometry(0.065, 16, 16);
      const pupilMat = new THREE.MeshBasicMaterial({ color: 0xfff1a8 });
      disposableGeometries.push(pupilDotGeom);
      disposableMaterials.push(pupilMat);

      const yCenter = Math.max(-0.55, Math.min(0.55, (alturaCentro - 18) * 0.045));
      const odX = -Math.max(0.6, Math.min(2.1, dnpOd * 0.042));
      const oeX = Math.max(0.6, Math.min(2.1, dnpOe * 0.042));

      const odDot = new THREE.Mesh(pupilDotGeom, pupilMat);
      odDot.position.set(odX, yCenter, 0.08);
      rootGroup.add(odDot);

      const oeDot = new THREE.Mesh(pupilDotGeom, pupilMat);
      oeDot.position.set(oeX, yCenter, 0.08);
      rootGroup.add(oeDot);

      const sightlineGeom = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(odX, yCenter, -1.1),
        new THREE.Vector3(odX, yCenter, 1.3),
      ]);
      const sightlineGeom2 = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(oeX, yCenter, -1.1),
        new THREE.Vector3(oeX, yCenter, 1.3),
      ]);
      const sightMat = new THREE.LineBasicMaterial({
        color: 0xf5c451,
        transparent: true,
        opacity: 0.72,
      });
      disposableGeometries.push(sightlineGeom, sightlineGeom2);
      disposableMaterials.push(sightMat);
      rootGroup.add(new THREE.Line(sightlineGeom, sightMat));
      rootGroup.add(new THREE.Line(sightlineGeom2, sightMat));
    }

    // Órbita esférica amortecida (damped drag + zoom sem dependências frágeis)
    const defaultOrbit =
      mode === 'refraction_ray'
        ? { theta: 0.18, phi: 1.34, radius: 7.1 }
        : mode === 'frame_metrology'
          ? { theta: 0.42, phi: 1.24, radius: 6.4 }
          : { theta: 0.35, phi: 1.15, radius: 6.8 };

    let targetTheta = defaultOrbit.theta;
    let targetPhi = defaultOrbit.phi;
    let targetRadius = defaultOrbit.radius;
    let curTheta = targetTheta;
    let curPhi = targetPhi;
    let curRadius = targetRadius;
    let isDragging = false;
    let lastX = 0;
    let lastY = 0;

    cameraResetRef.current = () => {
      targetTheta = defaultOrbit.theta;
      targetPhi = defaultOrbit.phi;
      targetRadius = defaultOrbit.radius;
    };

    const dom = renderer.domElement;
    const onPointerDown = (e: PointerEvent) => {
      isDragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
      dom.setPointerCapture(e.pointerId);
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!isDragging) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      targetTheta -= dx * 0.008;
      targetPhi = Math.max(0.35, Math.min(2.65, targetPhi - dy * 0.007));
    };
    const onPointerUp = (e: PointerEvent) => {
      isDragging = false;
      if (dom.hasPointerCapture(e.pointerId)) {
        dom.releasePointerCapture(e.pointerId);
      }
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      targetRadius = Math.max(4.0, Math.min(11.0, targetRadius + e.deltaY * 0.004));
    };

    dom.addEventListener('pointerdown', onPointerDown);
    dom.addEventListener('pointermove', onPointerMove);
    dom.addEventListener('pointerup', onPointerUp);
    dom.addEventListener('pointercancel', onPointerUp);
    dom.addEventListener('wheel', onWheel, { passive: false });

    const resizeObserver = new ResizeObserver(() => {
      if (!container) return;
      const w = Math.max(260, container.clientWidth);
      const h = Math.max(200, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    resizeObserver.observe(container);

    let rafId = 0;
    const animate = () => {
      rafId = window.requestAnimationFrame(animate);
      if (autoRotateRef.current && !isDragging && !prefersReducedMotion) {
        targetTheta += 0.0032;
      }
      curTheta += (targetTheta - curTheta) * 0.1;
      curPhi += (targetPhi - curPhi) * 0.1;
      curRadius += (targetRadius - curRadius) * 0.1;

      camera.position.set(
        curRadius * Math.sin(curPhi) * Math.sin(curTheta),
        curRadius * Math.cos(curPhi),
        curRadius * Math.sin(curPhi) * Math.cos(curTheta)
      );
      camera.lookAt(0, -0.05, 0);
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      window.cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      dom.removeEventListener('pointerdown', onPointerDown);
      dom.removeEventListener('pointermove', onPointerMove);
      dom.removeEventListener('pointerup', onPointerUp);
      dom.removeEventListener('pointercancel', onPointerUp);
      dom.removeEventListener('wheel', onWheel);
      dom.removeEventListener('webglcontextlost', onContextLost);
      dom.removeEventListener('webglcontextrestored', onContextRestored);

      disposableGeometries.forEach((g) => g.dispose());
      disposableMaterials.forEach((m) => m.dispose());
      grid.geometry.dispose();
      gridMaterials.forEach((m) => m.dispose());
      renderer.dispose();
    };
  }, [mode, treatment, diopter, refractiveIndex, dnpOd, dnpOe, alturaCentro, ponte]);

  return (
    <div
      className={`relative rounded-xl border border-[#D4AF37]/25 bg-[#050506] overflow-hidden empirical-3d-plate ${className}`}
    >
      {/* Telemetria empírica minimalista no topo (sem pílulas, fonte monoespaçada tabular) */}
      <div className="relative z-10 px-4 py-2.5 border-b border-[#D4AF37]/15 flex flex-wrap items-center justify-between gap-3 bg-black/55 backdrop-blur-sm text-[11px]">
        <div className="flex flex-wrap items-center gap-3 text-slate-300 font-mono tabular-nums">
          {mode === 'frame_metrology' ? (
            <>
              <span>
                DP Binocular{' '}
                <strong className="text-[#F5C451]">{(dnpOd + dnpOe).toFixed(1)} mm</strong>
              </span>
              <span className="text-slate-600">·</span>
              <span>
                Alt. Óptica <strong className="text-white">{alturaCentro.toFixed(1)} mm</strong>
              </span>
              <span className="text-slate-600">·</span>
              <span>
                Ponte <strong className="text-white">{ponte} mm</strong>
              </span>
            </>
          ) : (
            <>
              <span>
                Potência{' '}
                <strong className="text-[#F5C451]">
                  {diopter > 0 ? `+${diopter.toFixed(2)}` : diopter.toFixed(2)} D
                </strong>
              </span>
              <span className="text-slate-600">·</span>
              <span>
                Índice <strong className="text-white">{refractiveIndex.toFixed(2)}</strong>
              </span>
              <span className="text-slate-600">·</span>
              <span>
                Borda{' '}
                <strong className="text-white">{metrics.edgeThicknessMm.toFixed(2)} mm</strong>
                {mode === 'lens_physics' && baselineMetrics.edgeThicknessMm > metrics.edgeThicknessMm
                  ? ` (vs ${baselineMetrics.edgeThicknessMm.toFixed(2)} mm)`
                  : ''}
              </span>
              <span className="text-slate-600">·</span>
              <span>
                Centro{' '}
                <strong className="text-white">{metrics.centerThicknessMm.toFixed(2)} mm</strong>
              </span>
              {metrics.focalLengthMm && (
                <>
                  <span className="text-slate-600">·</span>
                  <span>
                    Focal <strong className="text-[#FFF1A8]">{metrics.focalLengthMm} mm</strong>
                  </span>
                </>
              )}
            </>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setAutoRotate((v) => !v)}
            className="px-2 py-1 text-[10px] font-medium text-slate-300 hover:text-[#F5C451] border border-[#D4AF37]/20 rounded bg-white/[0.03] cursor-pointer whitespace-nowrap"
          >
            {autoRotate ? 'Pausar órbita' : 'Girar 3D'}
          </button>
          <button
            type="button"
            onClick={() => cameraResetRef.current?.()}
            className="p-1 text-slate-400 hover:text-[#F5C451] border border-[#D4AF37]/20 rounded bg-white/[0.03] cursor-pointer"
            title="Resetar ângulo da câmera"
            aria-label="Resetar ângulo 3D"
          >
            <RotateCcw className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Palco 3D WebGL ou fallback vetorial empírico */}
      {webglFailed ? (
        <div className="h-64 sm:h-72 flex flex-col items-center justify-center p-6 text-center space-y-3 bg-[#050506]">
          <svg viewBox="0 0 360 120" className="w-full max-w-sm h-28">
            <line x1="20" y1="60" x2="340" y2="60" stroke="rgba(212,175,55,0.3)" strokeDasharray="4 4" />
            <path
              d="M 140 20 Q 158 60 140 100 L 165 100 Q 152 60 165 20 Z"
              fill="rgba(245,196,81,0.22)"
              stroke="#F5C451"
              strokeWidth="1.5"
            />
            <path
              d="M 205 28 Q 214 60 205 92 L 220 92 Q 213 60 220 28 Z"
              fill="rgba(255,241,168,0.28)"
              stroke="#FFF1A8"
              strokeWidth="1.5"
            />
          </svg>
          <p className="text-xs text-slate-400 font-mono tabular-nums">
            Perfil 1.50 ({baselineMetrics.edgeThicknessMm.toFixed(2)} mm) vs {refractiveIndex.toFixed(2)} (
            {metrics.edgeThicknessMm.toFixed(2)} mm)
          </p>
        </div>
      ) : (
        <div className="relative">
          <div
            ref={mountRef}
            className="w-full h-64 sm:h-72 cursor-grab active:cursor-grabbing select-none touch-none"
            aria-label="Visualização óptica 3D interativa"
          />
          <p className="pointer-events-none absolute bottom-2.5 right-3 text-[10px] font-mono text-slate-500">
            Arraste p/ orbitar · Scroll p/ aproximar
          </p>
          {mode === 'lens_physics' && metrics.volumeReductionPct > 0 && (
            <p className="pointer-events-none absolute bottom-2.5 left-3 text-[11px] font-mono text-[#F5C451] tabular-nums">
              Redução geométrica estimada: {metrics.volumeReductionPct}% (índice {refractiveIndex.toFixed(2)} vs 1.50)
            </p>
          )}
        </div>
      )}
    </div>
  );
};
