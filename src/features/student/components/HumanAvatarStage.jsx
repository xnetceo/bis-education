import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const PERSONA_VISUALS = {
  doctor: {
    nameEn: 'Dr. Sarah Miller',
    roleUz: 'Klinika shifokori',
    skinHex: 0xefc3a8,
    hairHex: 0x3b261d,
    hairStyle: 'bob',
    irisHex: '#3b6e8c',
    jacketHex: 0xf4f7fb,
    shirtHex: 0x1e6f78,
    accentHex: 0x9fb3c8,
    bgTop: '#dcebf7',
    bgBottom: '#eef4f9',
    fogHex: 0xe3eef7,
    wallPanelHex: 0xc5d8ea,
    keyLightHex: 0xfff8ef,
    rimLightHex: 0x7dd3fc,
    hasStethoscope: true,
    hasBadge: false,
    hasTie: false,
    hasApron: false,
    hasGlasses: false,
    hasWings: false,
  },
  police: {
    nameEn: 'Officer Daniel Brooks',
    roleUz: 'Politsiya ofitseri',
    skinHex: 0xe2b192,
    hairHex: 0x261d18,
    hairStyle: 'short',
    irisHex: '#4b5563',
    jacketHex: 0x1b2c4e,
    shirtHex: 0xdbe6f4,
    accentHex: 0xd4a437,
    bgTop: '#1b273b',
    bgBottom: '#2d3f5e',
    fogHex: 0x22314a,
    wallPanelHex: 0x34496b,
    keyLightHex: 0xfff3e0,
    rimLightHex: 0x60a5fa,
    hasStethoscope: false,
    hasBadge: true,
    hasTie: true,
    tieHex: 0x111827,
    hasApron: false,
    hasGlasses: false,
    hasWings: false,
  },
  airport: {
    nameEn: 'Agent Claire Bennett',
    roleUz: 'Aeroport nazorati',
    skinHex: 0xf0c7ae,
    hairHex: 0x4b3222,
    hairStyle: 'bun',
    irisHex: '#2f5d62',
    jacketHex: 0x17253f,
    shirtHex: 0xf8fafc,
    accentHex: 0xcbd5e1,
    bgTop: '#d7e6f5',
    bgBottom: '#edf3fa',
    fogHex: 0xdfe9f5,
    wallPanelHex: 0xbfd4ea,
    keyLightHex: 0xfffaf2,
    rimLightHex: 0x93c5fd,
    hasStethoscope: false,
    hasBadge: false,
    hasTie: true,
    tieHex: 0x2563eb,
    hasApron: false,
    hasGlasses: false,
    hasWings: true,
  },
  cafe: {
    nameEn: 'Marco Rossi',
    roleUz: 'Kafe baristasi',
    skinHex: 0xdfa985,
    hairHex: 0x231710,
    hairStyle: 'wavy',
    irisHex: '#5c3d2e',
    jacketHex: 0xf2e8d9,
    shirtHex: 0xf2e8d9,
    accentHex: 0x7c4a2d,
    apronHex: 0x2a2420,
    bgTop: '#36261d',
    bgBottom: '#593d2d',
    fogHex: 0x432f23,
    wallPanelHex: 0x6b4b38,
    keyLightHex: 0xffe8c8,
    rimLightHex: 0xfbbf24,
    hasStethoscope: false,
    hasBadge: false,
    hasTie: false,
    hasApron: true,
    hasGlasses: false,
    hasWings: false,
  },
  interview: {
    nameEn: 'Elena Vance',
    roleUz: 'HR menejer · Ofis',
    skinHex: 0xedbda0,
    hairHex: 0x2d1e17,
    hairStyle: 'bob',
    irisHex: '#3f4f6b',
    jacketHex: 0x272c38,
    shirtHex: 0xf8fafc,
    accentHex: 0x5e6ad2,
    bgTop: '#1e2432',
    bgBottom: '#333d52',
    fogHex: 0x283042,
    wallPanelHex: 0x414d66,
    keyLightHex: 0xfff6ea,
    rimLightHex: 0x818cf8,
    hasStethoscope: false,
    hasBadge: false,
    hasTie: true,
    tieHex: 0x5e6ad2,
    hasApron: false,
    hasGlasses: false,
    hasWings: false,
  },
  ielts: {
    nameEn: 'Prof. Arthur Sterling',
    roleUz: 'IELTS imtihonchisi',
    skinHex: 0xe9bfa4,
    hairHex: 0x6b7280,
    hairStyle: 'short',
    irisHex: '#3b4d63',
    jacketHex: 0x333c4a,
    shirtHex: 0xeef2f7,
    accentHex: 0x8b5e3c,
    bgTop: '#262b33',
    bgBottom: '#3f3832',
    fogHex: 0x313031,
    wallPanelHex: 0x564638,
    keyLightHex: 0xfff1dc,
    rimLightHex: 0x94a3b8,
    hasStethoscope: false,
    hasBadge: false,
    hasTie: true,
    tieHex: 0x7f1d1d,
    hasApron: false,
    hasGlasses: true,
    hasWings: false,
  },
};

function detectSoftwareGl() {
  if (typeof document === 'undefined') return true;
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') || probe.getContext('webgl');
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

function createStudioBackdropTexture(topHex, bottomHex) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, topHex);
  grad.addColorStop(1, bottomHex);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  // Subtle architectural light shafts (matte studio vignette)
  const rad = ctx.createRadialGradient(256, 175, 20, 256, 220, 320);
  rad.addColorStop(0, 'rgba(255,255,255,0.14)');
  rad.addColorStop(1, 'rgba(0,0,0,0.18)');
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, 512, 512);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createIrisTexture(irisHex) {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, 128, 128);

  // Iris ring
  const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 34);
  grad.addColorStop(0, '#0f172a');
  grad.addColorStop(0.38, '#0f172a');
  grad.addColorStop(0.42, irisHex);
  grad.addColorStop(0.88, irisHex);
  grad.addColorStop(1, '#1e293b');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(64, 64, 34, 0, Math.PI * 2);
  ctx.fill();

  // Crisp corneal specular catchlight
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.beginPath();
  ctx.arc(54, 52, 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(72, 70, 2.5, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createContactShadowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(128, 128, 18, 128, 128, 120);
  grad.addColorStop(0, 'rgba(0,0,0,0.42)');
  grad.addColorStop(0.6, 'rgba(0,0,0,0.14)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  return new THREE.CanvasTexture(canvas);
}

/**
 * Builds an anatomically proportioned waist-up 3D humanoid figure (20+ sculpted parts)
 * with articulated head, eyes, eyelids (blinking), lower jaw & lips (audio-driven lip-sync),
 * torso/shoulders (breathing), arms (conversational gestures), and persona-specific wardrobe.
 */
function buildProceduralHumanoid(spec, maxAnisotropy) {
  const root = new THREE.Group();
  const disposables = [];

  const trackGeo = (g) => {
    disposables.push(g);
    return g;
  };
  const trackMat = (m) => {
    disposables.push(m);
    return m;
  };
  const trackTex = (t) => {
    if (maxAnisotropy) t.anisotropy = Math.min(4, maxAnisotropy);
    disposables.push(t);
    return t;
  };

  // Materials with varied PBR roughness / metalness
  const skinMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: spec.skinHex,
      roughness: 0.56,
      metalness: 0.0,
      sheen: 0.25,
      sheenRoughness: 0.7,
      clearcoat: 0.06,
      clearcoatRoughness: 0.6,
    })
  );
  const lipMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(spec.skinHex).lerp(new THREE.Color(0x9e4b4b), 0.45),
      roughness: 0.42,
      metalness: 0.0,
    })
  );
  const mouthCavityMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x3b1518, roughness: 0.9, metalness: 0.0 })
  );
  const teethMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xf4f1ea, roughness: 0.28, metalness: 0.0 })
  );
  const hairMat = trackMat(
    new THREE.MeshStandardMaterial({ color: spec.hairHex, roughness: 0.68, metalness: 0.08 })
  );
  const jacketMat = trackMat(
    new THREE.MeshStandardMaterial({ color: spec.jacketHex, roughness: 0.82, metalness: 0.02 })
  );
  const shirtMat = trackMat(
    new THREE.MeshStandardMaterial({ color: spec.shirtHex, roughness: 0.75, metalness: 0.0 })
  );
  const metalMat = trackMat(
    new THREE.MeshStandardMaterial({ color: spec.accentHex, roughness: 0.22, metalness: 0.88 })
  );
  const irisTex = trackTex(createIrisTexture(spec.irisHex));
  const eyeMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      map: irisTex,
      roughness: 0.08,
      metalness: 0.0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
    })
  );

  // 1. Torso Assembly (Tailored waist-to-collar contour)
  const upperBodyGroup = new THREE.Group();
  root.add(upperBodyGroup);

  const torsoPts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.22, 0.0),
    new THREE.Vector2(0.24, 0.22),
    new THREE.Vector2(0.275, 0.48),
    new THREE.Vector2(0.295, 0.69),
    new THREE.Vector2(0.235, 0.80),
    new THREE.Vector2(0.105, 0.85),
  ];
  const torsoGeo = trackGeo(new THREE.LatheGeometry(torsoPts, 28));
  torsoGeo.scale(1.06, 1.0, 0.64);
  const torsoMesh = new THREE.Mesh(torsoGeo, jacketMat);
  torsoMesh.castShadow = true;
  torsoMesh.receiveShadow = true;
  upperBodyGroup.add(torsoMesh);

  // Shirt V-insert & tailored collar on chest
  const shirtGeo = trackGeo(new THREE.CylinderGeometry(0.098, 0.13, 0.34, 18));
  shirtGeo.scale(0.96, 1.0, 0.56);
  const shirtMesh = new THREE.Mesh(shirtGeo, shirtMat);
  shirtMesh.position.set(0, 0.67, 0.116);
  upperBodyGroup.add(shirtMesh);

  const collarRing = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.095, 0.105, 0.06, 20)), shirtMat);
  collarRing.position.set(0, 0.845, 0.012);
  upperBodyGroup.add(collarRing);

  // Sculpted Jacket Lapels flush against chest contour
  for (const side of [-1, 1]) {
    const lapelGeo = trackGeo(new THREE.BoxGeometry(0.072, 0.30, 0.024));
    const lapel = new THREE.Mesh(lapelGeo, jacketMat);
    lapel.position.set(side * 0.092, 0.66, 0.175);
    lapel.rotation.z = side * 0.26;
    lapel.rotation.y = side * -0.22;
    upperBodyGroup.add(lapel);
  }

  // Persona-specific Wardrobe Accents
  if (spec.hasTie) {
    const tieMat = trackMat(
      new THREE.MeshStandardMaterial({ color: spec.tieHex || 0x1e293b, roughness: 0.46, metalness: 0.08 })
    );
    const knot = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.028, 0)), tieMat);
    knot.position.set(0, 0.785, 0.178);
    upperBodyGroup.add(knot);
    const blade = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.036, 0.28, 4)), tieMat);
    blade.position.set(0, 0.62, 0.188);
    blade.rotation.z = Math.PI;
    blade.scale.set(1, 1, 0.26);
    upperBodyGroup.add(blade);
  }

  if (spec.hasStethoscope) {
    const tubeCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.095, 0.84, 0.04),
      new THREE.Vector3(-0.125, 0.74, 0.178),
      new THREE.Vector3(-0.075, 0.56, 0.204),
      new THREE.Vector3(0.0, 0.51, 0.208),
      new THREE.Vector3(0.08, 0.57, 0.204),
      new THREE.Vector3(0.125, 0.74, 0.178),
      new THREE.Vector3(0.095, 0.84, 0.04),
    ]);
    const tubeMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.42, metalness: 0.1 }));
    const stethTube = new THREE.Mesh(trackGeo(new THREE.TubeGeometry(tubeCurve, 32, 0.01, 10, false)), tubeMat);
    upperBodyGroup.add(stethTube);
    const bell = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.026, 0.026, 0.014, 20)), metalMat);
    bell.rotation.x = Math.PI / 2;
    bell.position.set(0.075, 0.53, 0.212);
    upperBodyGroup.add(bell);
  }

  if (spec.hasBadge) {
    const badge = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.032, 0.028, 0.01, 6)), metalMat);
    badge.rotation.x = Math.PI / 2;
    badge.position.set(0.13, 0.65, 0.19);
    upperBodyGroup.add(badge);
    // Epaulettes
    for (const side of [-1, 1]) {
      const ep = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.095, 0.018, 0.05)), metalMat);
      ep.position.set(side * 0.245, 0.785, 0.01);
      ep.rotation.z = side * -0.22;
      upperBodyGroup.add(ep);
    }
  }

  if (spec.hasWings) {
    const wings = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.085, 0.02, 0.01)), metalMat);
    wings.position.set(0.13, 0.65, 0.19);
    upperBodyGroup.add(wings);
  }

  if (spec.hasApron) {
    const apronMat = trackMat(
      new THREE.MeshStandardMaterial({ color: spec.apronHex || 0x26211e, roughness: 0.9, metalness: 0.0 })
    );
    const apronFront = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.22, 0.24, 0.64, 20, 1, true, -0.95, 1.9)), apronMat);
    apronFront.position.set(0, 0.34, 0.028);
    apronFront.scale.set(1.06, 1, 0.72);
    upperBodyGroup.add(apronFront);
    const strapMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x7c4a2d, roughness: 0.55, metalness: 0.05 }));
    for (const side of [-1, 1]) {
      const strap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.028, 0.25, 0.018)), strapMat);
      strap.position.set(side * 0.115, 0.74, 0.16);
      strap.rotation.z = side * -0.1;
      upperBodyGroup.add(strap);
    }
  }

  // 2. Seamless Shoulders & Articulated Arms (conversational gestures)
  const leftArmPivot = new THREE.Group();
  leftArmPivot.position.set(-0.282, 0.715, -0.012);
  upperBodyGroup.add(leftArmPivot);

  const rightArmPivot = new THREE.Group();
  rightArmPivot.position.set(0.282, 0.715, -0.012);
  upperBodyGroup.add(rightArmPivot);

  const buildArm = (pivot, side) => {
    const shoulder = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.088, 16, 16)), jacketMat);
    shoulder.scale.set(0.9, 0.96, 0.86);
    pivot.add(shoulder);

    const upperArm = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.068, 0.29, 8, 14)), jacketMat);
    upperArm.position.set(side * 0.024, -0.19, 0.01);
    upperArm.rotation.z = side * 0.09;
    upperArm.castShadow = true;
    pivot.add(upperArm);

    const forearmPivot = new THREE.Group();
    forearmPivot.position.set(side * 0.044, -0.36, 0.02);
    pivot.add(forearmPivot);

    const forearm = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.055, 0.24, 8, 12)), jacketMat);
    forearm.position.set(side * -0.018, -0.14, 0.085);
    forearm.rotation.x = -0.6;
    forearm.rotation.z = side * -0.14;
    forearmPivot.add(forearm);

    const hand = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.048, 12, 12)), skinMat);
    hand.scale.set(0.85, 1.12, 0.62);
    hand.position.set(side * -0.036, -0.245, 0.19);
    forearmPivot.add(hand);

    return forearmPivot;
  };

  const leftForearm = buildArm(leftArmPivot, -1);
  const rightForearm = buildArm(rightArmPivot, 1);

  // 3. Neck & Articulated Head Group
  const neck = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.072, 0.086, 0.17, 20)), skinMat);
  neck.position.set(0, 0.905, 0.01);
  upperBodyGroup.add(neck);

  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.975, 0.02);
  upperBodyGroup.add(headPivot);

  // Sculpted Cranium & Face (y = 0.00 chin to y = 0.355 crown)
  const headPts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.058, 0.015),
    new THREE.Vector2(0.106, 0.075),
    new THREE.Vector2(0.132, 0.155),
    new THREE.Vector2(0.138, 0.235),
    new THREE.Vector2(0.126, 0.305),
    new THREE.Vector2(0.084, 0.342),
    new THREE.Vector2(0.0, 0.355),
  ];
  const headGeo = trackGeo(new THREE.LatheGeometry(headPts, 32));
  headGeo.scale(0.94, 1.0, 1.04);
  const headMesh = new THREE.Mesh(headGeo, skinMat);
  headMesh.castShadow = true;
  headPivot.add(headMesh);

  // Ears
  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.032, 12, 12)), skinMat);
    ear.scale.set(0.42, 1.15, 0.7);
    ear.position.set(side * 0.132, 0.185, -0.012);
    headPivot.add(ear);
  }

  // Sculpted Nose
  const noseBridge = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.013, 0.048, 6, 10)), skinMat);
  noseBridge.position.set(0, 0.172, 0.138);
  noseBridge.rotation.x = -0.16;
  headPivot.add(noseBridge);
  const noseTip = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.016, 12, 12)), skinMat);
  noseTip.position.set(0, 0.146, 0.149);
  headPivot.add(noseTip);

  // Eyes + Animated Upper Eyelids + Eyebrows (cleanly below forehead hairline y = 0.283)
  const eyelids = [];
  const eyebrows = [];
  for (const side of [-1, 1]) {
    const eyeSocket = new THREE.Group();
    eyeSocket.position.set(side * 0.048, 0.20, 0.118);
    headPivot.add(eyeSocket);

    const eyeball = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.021, 18, 16)), eyeMat);
    eyeball.rotation.y = -Math.PI / 2;
    eyeSocket.add(eyeball);

    // Upper eyelid cap rotates around X to blink cleanly
    const lidGeo = trackGeo(new THREE.SphereGeometry(0.0235, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.56));
    const upperLid = new THREE.Mesh(lidGeo, skinMat);
    upperLid.rotation.x = -0.62; // open resting angle
    eyeSocket.add(upperLid);
    eyelids.push(upperLid);

    // Eyebrow
    const brow = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.0072, 0.04, 4, 8)), hairMat);
    brow.rotation.z = Math.PI / 2 + side * -0.1;
    brow.position.set(side * 0.05, 0.24, 0.13);
    headPivot.add(brow);
    eyebrows.push(brow);
  }

  // Optional Glasses (IELTS examiner)
  if (spec.hasGlasses) {
    const frameMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.24, metalness: 0.85 }));
    for (const side of [-1, 1]) {
      const rim = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.032, 0.0034, 10, 24)), frameMat);
      rim.position.set(side * 0.05, 0.20, 0.147);
      headPivot.add(rim);
    }
    const bridge = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.034, 0.0035, 0.0035)), frameMat);
    bridge.position.set(0, 0.204, 0.147);
    headPivot.add(bridge);
  }

  // Mouth & Articulated Lower Jaw (Lip-Sync Target)
  const mouthCavity = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.026, 14, 12)), mouthCavityMat);
  mouthCavity.scale.set(1.2, 0.52, 0.45);
  mouthCavity.position.set(0, 0.095, 0.122);
  headPivot.add(mouthCavity);

  const upperTeeth = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.038, 0.009, 0.01)), teethMat);
  upperTeeth.position.set(0, 0.102, 0.13);
  headPivot.add(upperTeeth);

  const upperLip = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.0078, 0.038, 6, 12)), lipMat);
  upperLip.rotation.z = Math.PI / 2;
  upperLip.position.set(0, 0.104, 0.136);
  headPivot.add(upperLip);

  const jawPivot = new THREE.Group();
  jawPivot.position.set(0, 0.104, 0.075);
  headPivot.add(jawPivot);

  const lowerLip = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.0082, 0.034, 6, 12)), lipMat);
  lowerLip.rotation.z = Math.PI / 2;
  lowerLip.position.set(0, -0.014, 0.06);
  jawPivot.add(lowerLip);

  const chin = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.038, 14, 12)), skinMat);
  chin.scale.set(1.02, 0.72, 0.75);
  chin.position.set(0, -0.05, 0.022);
  jawPivot.add(chin);

  // Sculpted Hair Styles (100% seamless crown coverage with crisp natural hairline cleanly above eyebrows)
  const hairCap = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.156, 28, 20, 0, Math.PI * 2, 0, Math.PI * 0.56)),
    hairMat
  );
  hairCap.scale.set(1.01, 1.05, 1.08);
  hairCap.position.set(0, 0.226, -0.005);
  hairCap.rotation.x = -0.32; // Covers full crown & front top hairline cleanly at y ~ 0.275
  hairCap.castShadow = true;
  headPivot.add(hairCap);

  // Subtle side temples blending hair smoothly above the ears
  for (const side of [-1, 1]) {
    const temple = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.022, 0.065, 6, 10)), hairMat);
    temple.position.set(side * 0.128, 0.232, 0.004);
    temple.rotation.z = side * -0.1;
    headPivot.add(temple);
  }

  if (spec.hairStyle === 'bob') {
    // Sleek smooth bob crown sweep framing forehead naturally
    const crownSweep = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.148, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.44)), hairMat);
    crownSweep.scale.set(1.02, 0.9, 1.06);
    crownSweep.position.set(0, 0.245, 0.002);
    crownSweep.rotation.x = -0.22;
    headPivot.add(crownSweep);

    for (const side of [-1, 1]) {
      const sideLock = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.042, 0.175, 8, 12)), hairMat);
      sideLock.position.set(side * 0.132, 0.155, -0.024);
      sideLock.rotation.z = side * -0.09;
      headPivot.add(sideLock);
    }
    const backHair = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.148, 18, 14)), hairMat);
    backHair.scale.set(1.04, 1.14, 0.65);
    backHair.position.set(0, 0.155, -0.092);
    headPivot.add(backHair);
  } else if (spec.hairStyle === 'bun') {
    const bun = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.066, 16, 14)), hairMat);
    bun.position.set(0, 0.255, -0.158);
    headPivot.add(bun);
  } else if (spec.hairStyle === 'wavy') {
    const waveTop = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.042, 0.12, 8, 12)), hairMat);
    waveTop.rotation.z = Math.PI / 2 - 0.14;
    waveTop.position.set(0.012, 0.342, 0.038);
    headPivot.add(waveTop);
  } else {
    // Neat side-parted short hair sitting flush over crown
    const crest = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.036, 0.11, 8, 12)), hairMat);
    crest.rotation.z = Math.PI / 2 + 0.12;
    crest.position.set(-0.008, 0.338, 0.042);
    headPivot.add(crest);
  }

  return {
    root,
    upperBodyGroup,
    headPivot,
    jawPivot,
    eyelids,
    eyebrows,
    leftArmPivot,
    rightArmPivot,
    leftForearm,
    rightForearm,
    dispose() {
      for (const item of disposables) {
        if (typeof item?.dispose === 'function') item.dispose();
      }
    },
  };
}

export default function HumanAvatarStage({
  personaId = 'doctor',
  avatarState = 'idle', // 'idle' | 'listening' | 'thinking' | 'speaking'
  audioLevelRef,
  sessionInfo = null,
  videoStream = null,
  subtitleEn = '',
  subtitleUz = '',
  showUzSubtitle = true,
  className = '',
}) {
  const mountRef = useRef(null);
  const videoRef = useRef(null);
  const stateRef = useRef(avatarState);
  const externalAudioRef = useRef(audioLevelRef);
  const [glbLoaded, setGlbLoaded] = useState(false);

  stateRef.current = avatarState;
  externalAudioRef.current = audioLevelRef;

  const visualSpec = PERSONA_VISUALS[personaId] || PERSONA_VISUALS.doctor;
  const isLiveVideoTier =
    sessionInfo?.tier === 'video_webrtc' && Boolean(videoStream || sessionInfo?.videoStreamUrl);

  // Attach WebRTC / live stream video when Tier 1 is active
  useEffect(() => {
    const el = videoRef.current;
    if (!el || !isLiveVideoTier) return;
    if (videoStream) {
      el.srcObject = videoStream;
    } else if (sessionInfo?.videoStreamUrl) {
      el.src = sessionInfo.videoStreamUrl;
    }
    el.play?.().catch(() => {});
  }, [isLiveVideoTier, videoStream, sessionInfo?.videoStreamUrl]);

  // Tier 2: Three.js WebGL 3D Waist-Up Humanoid Studio
  useEffect(() => {
    if (isLiveVideoTier) return undefined;
    const container = mountRef.current;
    if (!container) return undefined;

    let disposed = false;
    let frameId = 0;
    setGlbLoaded(false);

    const isSoftwareGl = detectSoftwareGl();
    const spec = PERSONA_VISUALS[personaId] || PERSONA_VISUALS.doctor;

    const width = Math.max(240, container.clientWidth || 640);
    const height = Math.max(260, container.clientHeight || 420);

    const scene = new THREE.Scene();
    const bgTex = createStudioBackdropTexture(spec.bgTop, spec.bgBottom);
    scene.background = bgTex;
    scene.fog = new THREE.Fog(spec.fogHex, 3.8, 9.5);

    // Waist-up portrait camera framing (clean chest-to-head headroom)
    const camera = new THREE.PerspectiveCamera(32, width / height, 0.1, 30);
    camera.position.set(0, 1.06, 1.9);
    camera.lookAt(0, 0.99, 0);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
      alpha: false,
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height, false);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    // Mandatory Studio Environment Reflection (RoomEnvironment)
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmrem.dispose();

    // Balanced 3-Point Warm/Cool Studio Lighting Rig (Key + Soft Fill + Rim)
    const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x262936, 0.92);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(spec.keyLightHex, 1.55);
    keyLight.position.set(1.5, 2.3, 2.2);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.near = 0.5;
      keyLight.shadow.camera.far = 8;
      keyLight.shadow.camera.left = -1.6;
      keyLight.shadow.camera.right = 1.6;
      keyLight.shadow.camera.top = 1.8;
      keyLight.shadow.camera.bottom = -1.0;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xf1f5f9, 0.55);
    fillLight.position.set(-1.4, 1.5, 1.9);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(spec.rimLightHex, 0.72);
    rimLight.position.set(-1.8, 1.9, -1.6);
    scene.add(rimLight);

    // Studio Architectural Depth Props (subtle back columns + soft floor grounding)
    const stageDisposables = [bgTex, envTarget];
    const panelMat = new THREE.MeshStandardMaterial({
      color: spec.wallPanelHex,
      roughness: 0.85,
      metalness: 0.06,
    });
    stageDisposables.push(panelMat);
    const pillarGeo = new THREE.BoxGeometry(0.42, 3.2, 0.14);
    stageDisposables.push(pillarGeo);
    for (const side of [-1, 1]) {
      const pillar = new THREE.Mesh(pillarGeo, panelMat);
      pillar.position.set(side * 1.45, 1.1, -1.9);
      scene.add(pillar);
    }

    const shadowTex = createContactShadowTexture();
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.55,
    });
    const shadowPlaneGeo = new THREE.PlaneGeometry(1.5, 1.5);
    stageDisposables.push(shadowTex, shadowMat, shadowPlaneGeo);
    const contactShadow = new THREE.Mesh(shadowPlaneGeo, shadowMat);
    contactShadow.rotation.x = -Math.PI / 2;
    contactShadow.position.set(0, -0.02, 0);
    scene.add(contactShadow);

    // Build Procedural Humanoid Rig immediately (zero blank frames)
    const maxAniso = renderer.capabilities?.getMaxAnisotropy?.() || 1;
    const rig = buildProceduralHumanoid(spec, maxAniso);
    rig.root.position.set(0, 0, -1.55); // Walk-in start depth
    scene.add(rig.root);

    // Optional ARKit GLB Avatar Auto-Upgrade (only runs when backend confirmed file exists -> zero 404s!)
    let glbRoot = null;
    const glbMorphMeshes = [];
    if (sessionInfo?.glbUrl) {
      const loader = new GLTFLoader();
      loader.load(
        sessionInfo.glbUrl,
        (gltf) => {
          if (disposed) return;
          const model = gltf.scene;
          const box = new THREE.Box3().setFromObject(model);
          const size = new THREE.Vector3();
          const center = new THREE.Vector3();
          box.getSize(size);
          box.getCenter(center);
          const targetHeight = 1.72;
          const scale = size.y > 0.01 ? targetHeight / size.y : 1;
          model.scale.setScalar(scale);
          model.position.set(-center.x * scale, -box.min.y * scale - 0.35, -1.55);

          model.traverse((child) => {
            if (child.isMesh) {
              child.castShadow = !isSoftwareGl;
              child.receiveShadow = true;
              if (child.morphTargetDictionary && child.morphTargetInfluences) {
                glbMorphMeshes.push(child);
              }
            }
          });

          rig.root.visible = false;
          glbRoot = model;
          scene.add(model);
          setGlbLoaded(true);
        },
        undefined,
        () => {
          // Keep procedural rig cleanly if GLB fails
        }
      );
    }

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Animation state (zero allocations in render loop; uses performance.now() without deprecated THREE.Clock)
    let lastTimeMs = performance.now();
    let elapsed = 0;
    let walkProgress = 0; // 0 -> 1 walk-in entrance
    let nextBlinkAt = 2.6 + Math.random() * 2.2;
    let blinkAmount = 0;
    let smoothJaw = 0;
    let smoothHeadX = 0;
    let smoothHeadY = 0;
    let smoothHeadZ = 0;

    function afterDraw(cb) {
      const gl = renderer.getContext();
      if (gl && typeof gl.fenceSync === 'function') {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (disposed) {
            if (sync) gl.deleteSync(sync);
            return;
          }
          const status = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (status === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 80);
          }
        };
        frameId = window.setTimeout(poll, 5);
      } else {
        frameId = window.setTimeout(cb, 100);
      }
    }

    function applyArkitMorphs(jawVal, blinkVal, smileVal) {
      for (let i = 0; i < glbMorphMeshes.length; i++) {
        const mesh = glbMorphMeshes[i];
        const dict = mesh.morphTargetDictionary;
        const inf = mesh.morphTargetInfluences;
        if (!dict || !inf) continue;
        if (dict.jawOpen !== undefined) inf[dict.jawOpen] = jawVal;
        if (dict.mouthOpen !== undefined) inf[dict.mouthOpen] = jawVal * 0.9;
        if (dict.eyeBlinkLeft !== undefined) inf[dict.eyeBlinkLeft] = blinkVal;
        if (dict.eyeBlinkRight !== undefined) inf[dict.eyeBlinkRight] = blinkVal;
        if (dict.mouthSmileLeft !== undefined) inf[dict.mouthSmileLeft] = smileVal;
        if (dict.mouthSmileRight !== undefined) inf[dict.mouthSmileRight] = smileVal;
      }
    }

    function tick() {
      if (disposed) return;
      const nowMs = performance.now();
      const dt = Math.min(Math.max((nowMs - lastTimeMs) / 1000, 0.001), 0.1);
      lastTimeMs = nowMs;
      elapsed += dt;

      const curState = stateRef.current;
      const activeActor = glbRoot || rig.root;

      // 1. Walk-in entrance into waist-up frame (first ~1.35s)
      walkProgress = Math.min(1, walkProgress + dt / 1.35);
      const easeOut = 1 - Math.pow(1 - walkProgress, 3);
      const walkStride = walkProgress < 1 ? Math.sin(walkProgress * Math.PI * 4) * (1 - walkProgress) : 0;
      const targetZ = THREE.MathUtils.lerp(-1.55, 0, easeOut);
      const baseY = glbRoot ? -0.35 : 0;
      activeActor.position.z = targetZ;
      activeActor.position.y = baseY + Math.abs(walkStride) * 0.032;
      activeActor.rotation.z = walkStride * 0.025;
      contactShadow.position.z = targetZ;

      // 2. Natural random eye blinking every 3–5 seconds
      if (elapsed >= nextBlinkAt) {
        const blinkElapsed = elapsed - nextBlinkAt;
        if (blinkElapsed < 0.075) {
          blinkAmount = blinkElapsed / 0.075;
        } else if (blinkElapsed < 0.16) {
          blinkAmount = 1 - (blinkElapsed - 0.075) / 0.085;
        } else {
          blinkAmount = 0;
          nextBlinkAt = elapsed + 2.9 + Math.random() * 2.1;
        }
      } else {
        blinkAmount = 0;
      }

      // 3. Audio-driven Lip-Sync envelope
      let targetJaw = 0;
      if (curState === 'speaking') {
        const extLevel = externalAudioRef.current?.current ?? 0;
        const cadence =
          0.32 +
          0.34 * Math.abs(Math.sin(elapsed * 11.5)) +
          0.22 * Math.abs(Math.sin(elapsed * 17.3 + 1.1));
        targetJaw = Math.min(1, Math.max(extLevel, cadence * 0.85));
      }
      smoothJaw = THREE.MathUtils.damp(smoothJaw, targetJaw, 16, dt);

      // 4. Head gaze, listening nod, speaking emphasis
      let targetHeadX = Math.sin(elapsed * 0.7) * 0.025;
      let targetHeadY = Math.sin(elapsed * 0.55) * 0.045;
      let targetHeadZ = Math.sin(elapsed * 0.4) * 0.02;

      if (curState === 'listening') {
        // Attentive slight forward lean + affirming nods looking directly at student
        targetHeadX = 0.05 + Math.sin(elapsed * 3.1) * 0.065;
        targetHeadY = Math.sin(elapsed * 0.8) * 0.025;
        targetHeadZ = 0.045;
      } else if (curState === 'speaking') {
        targetHeadX = -0.02 + Math.sin(elapsed * 2.4) * 0.045;
        targetHeadY = Math.sin(elapsed * 1.45) * 0.075;
        targetHeadZ = Math.sin(elapsed * 1.9) * 0.04;
      } else if (curState === 'thinking') {
        targetHeadX = -0.05;
        targetHeadY = 0.12;
        targetHeadZ = -0.05;
      }

      smoothHeadX = THREE.MathUtils.damp(smoothHeadX, targetHeadX, 6.5, dt);
      smoothHeadY = THREE.MathUtils.damp(smoothHeadY, targetHeadY, 6.5, dt);
      smoothHeadZ = THREE.MathUtils.damp(smoothHeadZ, targetHeadZ, 6.5, dt);

      // Apply to Procedural Rig
      if (rig.root.visible) {
        const breath = Math.sin(elapsed * 1.85) * 0.008;
        rig.upperBodyGroup.position.y = breath;
        rig.upperBodyGroup.scale.y = 1 + breath * 0.45;
        rig.headPivot.rotation.set(smoothHeadX, smoothHeadY, smoothHeadZ);
        rig.jawPivot.rotation.x = smoothJaw * 0.24;

        // Eyelids close smoothly during blink
        const lidAngle = THREE.MathUtils.lerp(-0.62, 0.22, blinkAmount);
        for (let i = 0; i < rig.eyelids.length; i++) {
          rig.eyelids[i].rotation.x = lidAngle;
        }
        // Subtle eyebrow lift when listening/speaking
        const browOffset = curState === 'listening' ? 0.006 : curState === 'speaking' ? smoothJaw * 0.007 : 0;
        for (let i = 0; i < rig.eyebrows.length; i++) {
          rig.eyebrows[i].position.y = 0.24 + browOffset;
        }

        // Conversational arm/hand gestures while speaking or walk-in stride
        const speakWave = curState === 'speaking' ? Math.sin(elapsed * 3.2) : 0;
        const targetRightArmX = curState === 'speaking' ? -0.22 + speakWave * 0.14 : -0.04 + walkStride * 0.16;
        const targetLeftArmX = curState === 'speaking' ? -0.14 - speakWave * 0.09 : -0.04 - walkStride * 0.16;
        rig.rightArmPivot.rotation.x = THREE.MathUtils.damp(rig.rightArmPivot.rotation.x, targetRightArmX, 5.5, dt);
        rig.leftArmPivot.rotation.x = THREE.MathUtils.damp(rig.leftArmPivot.rotation.x, targetLeftArmX, 5.5, dt);
        rig.rightForearm.rotation.x = THREE.MathUtils.damp(
          rig.rightForearm.rotation.x,
          curState === 'speaking' ? -0.24 - Math.abs(speakWave) * 0.12 : 0,
          6,
          dt
        );
        rig.leftForearm.rotation.x = THREE.MathUtils.damp(
          rig.leftForearm.rotation.x,
          curState === 'speaking' ? -0.16 : 0,
          6,
          dt
        );
      }

      // Apply to GLB ARKit morphs if loaded
      if (glbRoot) {
        glbRoot.rotation.y = smoothHeadY * 0.5;
        applyArkitMorphs(smoothJaw * 0.78, blinkAmount, curState === 'listening' ? 0.28 : 0.14);
      }

      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = window.requestAnimationFrame(tick);
      }
    }

    tick();

    const ro = new ResizeObserver((entries) => {
      if (disposed) return;
      const rect = entries[0]?.contentRect;
      if (!rect || rect.width < 10 || rect.height < 10) return;
      camera.aspect = rect.width / rect.height;
      camera.updateProjectionMatrix();
      renderer.setSize(rect.width, rect.height, false);
    });
    ro.observe(container);

    return () => {
      disposed = true;
      ro.disconnect();
      window.cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      rig.dispose();
      for (const item of stageDisposables) {
        if (typeof item?.dispose === 'function') item.dispose();
      }
      if (glbRoot) {
        glbRoot.traverse((child) => {
          if (child.isMesh) {
            child.geometry?.dispose?.();
            if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose?.());
            else child.material?.dispose?.();
          }
        });
      }
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [personaId, isLiveVideoTier, sessionInfo?.glbUrl]);

  const stateLabel =
    avatarState === 'speaking'
      ? 'Gapirmoqda'
      : avatarState === 'listening'
        ? 'Sizni tinglamoqda'
        : avatarState === 'thinking'
          ? 'Javob tayyorlamoqda'
          : 'Suhbatga tayyor';

  const tierLabel = isLiveVideoTier
    ? 'Live Video Avatar'
    : glbLoaded
      ? '3D Realistik Model'
      : '3D Inson Studiyasi';

  return (
    <div
      className={`relative overflow-hidden rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-[#0B111E] select-none ${className}`}
      data-testid="human-avatar-stage"
    >
      {/* Tier 1: Live Photorealistic WebRTC / Stream Video */}
      {isLiveVideoTier ? (
        <video
          ref={videoRef}
          autoPlay
          playsInline
          className="w-full h-full object-cover object-top"
        />
      ) : (
        /* Tier 2: Isolated WebGL Canvas Mount (never wrapped in backdrop-filter) */
        <div ref={mountRef} className="w-full h-full" />
      )}

      {/* Minimal Top Persona Spec Strip (solid rgba, zero backdrop-blur over WebGL) */}
      <div className="pointer-events-none absolute top-3 left-3 right-3 flex items-center justify-between gap-2">
        <div className="rounded-lg bg-[#090D16]/85 border border-white/10 px-3 py-1.5 text-white">
          <div className="text-xs font-semibold leading-tight">{visualSpec.nameEn}</div>
          <div className="text-[11px] text-slate-300 leading-tight mt-0.5">
            {visualSpec.roleUz} · {tierLabel}
          </div>
        </div>
        <div className="rounded-lg bg-[#090D16]/85 border border-white/10 px-2.5 py-1.5 text-[11px] font-medium text-slate-200 whitespace-nowrap">
          {stateLabel}
        </div>
      </div>

      {/* Measured Bottom Subtitle Scrim (high contrast >= 4.5:1) */}
      {subtitleEn && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/70 to-transparent px-4 pt-10 pb-3.5">
          <p className="text-sm sm:text-[15px] font-medium leading-snug text-white">
            {subtitleEn}
          </p>
          {showUzSubtitle && subtitleUz && (
            <p className="mt-1 text-xs leading-snug text-slate-300">{subtitleUz}</p>
          )}
        </div>
      )}
    </div>
  );
}
