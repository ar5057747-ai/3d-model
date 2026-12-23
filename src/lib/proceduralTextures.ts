import * as THREE from 'three';

export interface ProceduralTextureSet {
  carbonRoughness: THREE.CanvasTexture;
  carbonBump: THREE.CanvasTexture;
  fabricBump: THREE.CanvasTexture;
  metalBump: THREE.CanvasTexture;
  uvChecker: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  dispose: () => void;
}

function makeCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not initialize 2D canvas context.');
  return [canvas, ctx];
}

export function createProceduralTextures(maxAnisotropy = 4): ProceduralTextureSet {
  // 1. Carbon composite weave (roughness + bump in linear space)
  const [cCanvas, cCtx] = makeCanvas(256);
  cCtx.fillStyle = '#555555';
  cCtx.fillRect(0, 0, 256, 256);
  const step = 16;
  for (let y = 0; y < 256; y += step) {
    for (let x = 0; x < 256; x += step) {
      const even = ((x / step) + (y / step)) % 2 === 0;
      const g = cCtx.createLinearGradient(x, y, x + step, y + step);
      if (even) {
        g.addColorStop(0, '#363636');
        g.addColorStop(0.5, '#8c8c8c');
        g.addColorStop(1, '#363636');
      } else {
        g.addColorStop(0, '#787878');
        g.addColorStop(0.5, '#2b2b2b');
        g.addColorStop(1, '#787878');
      }
      cCtx.fillStyle = g;
      cCtx.fillRect(x, y, step - 1, step - 1);
    }
  }
  const carbonBump = new THREE.CanvasTexture(cCanvas);
  carbonBump.wrapS = THREE.RepeatWrapping;
  carbonBump.wrapT = THREE.RepeatWrapping;
  carbonBump.repeat.set(5, 5);
  carbonBump.colorSpace = THREE.NoColorSpace;
  carbonBump.anisotropy = maxAnisotropy;

  const carbonRoughness = new THREE.CanvasTexture(cCanvas);
  carbonRoughness.wrapS = THREE.RepeatWrapping;
  carbonRoughness.wrapT = THREE.RepeatWrapping;
  carbonRoughness.repeat.set(5, 5);
  carbonRoughness.colorSpace = THREE.NoColorSpace;
  carbonRoughness.anisotropy = maxAnisotropy;

  // 2. Woven tactical fabric bump
  const [fCanvas, fCtx] = makeCanvas(256);
  fCtx.fillStyle = '#707070';
  fCtx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 4) {
    for (let x = 0; x < 256; x += 4) {
      const alt = ((x + y) / 4) % 2 === 0;
      fCtx.fillStyle = alt ? '#8a8a8a' : '#585858';
      fCtx.fillRect(x, y, 3, 2);
      fCtx.fillStyle = alt ? '#5c5c5c' : '#969696';
      fCtx.fillRect(x, y + 2, 2, 2);
    }
  }
  const fabricBump = new THREE.CanvasTexture(fCanvas);
  fabricBump.wrapS = THREE.RepeatWrapping;
  fabricBump.wrapT = THREE.RepeatWrapping;
  fabricBump.repeat.set(6, 6);
  fabricBump.colorSpace = THREE.NoColorSpace;
  fabricBump.anisotropy = maxAnisotropy;

  // 3. Brushed metal directional grain
  const [mCanvas, mCtx] = makeCanvas(256);
  mCtx.fillStyle = '#808080';
  mCtx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y++) {
    const shade = 105 + Math.round(Math.sin(y * 1.7) * 18 + Math.cos(y * 0.41) * 12);
    mCtx.fillStyle = `rgb(${shade},${shade},${shade})`;
    mCtx.fillRect(0, y, 256, 1);
  }
  const metalBump = new THREE.CanvasTexture(mCanvas);
  metalBump.wrapS = THREE.RepeatWrapping;
  metalBump.wrapT = THREE.RepeatWrapping;
  metalBump.repeat.set(2, 4);
  metalBump.colorSpace = THREE.NoColorSpace;
  metalBump.anisotropy = maxAnisotropy;

  // 4. Calibrated UV inspection checker (sRGB)
  const [uCanvas, uCtx] = makeCanvas(512);
  const cells = 8;
  const cellSize = 512 / cells;
  for (let row = 0; row < cells; row++) {
    for (let col = 0; col < cells; col++) {
      const dark = (row + col) % 2 === 0;
      uCtx.fillStyle = dark ? '#18202c' : '#2d3b4f';
      uCtx.fillRect(col * cellSize, row * cellSize, cellSize, cellSize);
      uCtx.strokeStyle = '#3b82f6';
      uCtx.lineWidth = 1.5;
      uCtx.strokeRect(col * cellSize + 0.75, row * cellSize + 0.75, cellSize - 1.5, cellSize - 1.5);
      uCtx.fillStyle = '#dbeafe';
      uCtx.font = '600 18px monospace';
      uCtx.textAlign = 'center';
      uCtx.textBaseline = 'middle';
      const label = `${String.fromCharCode(65 + col)}${row + 1}`;
      uCtx.fillText(label, col * cellSize + cellSize / 2, row * cellSize + cellSize / 2);
    }
  }
  const uvChecker = new THREE.CanvasTexture(uCanvas);
  uvChecker.wrapS = THREE.RepeatWrapping;
  uvChecker.wrapT = THREE.RepeatWrapping;
  uvChecker.repeat.set(2, 2);
  uvChecker.colorSpace = THREE.SRGBColorSpace;
  uvChecker.anisotropy = maxAnisotropy;

  // 5. Soft radial contact shadow
  const [sCanvas, sCtx] = makeCanvas(256);
  const grad = sCtx.createRadialGradient(128, 128, 8, 128, 128, 122);
  grad.addColorStop(0, 'rgba(0,0,0,0.68)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.28)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  sCtx.fillStyle = grad;
  sCtx.fillRect(0, 0, 256, 256);
  const contactShadow = new THREE.CanvasTexture(sCanvas);
  contactShadow.colorSpace = THREE.SRGBColorSpace;

  return {
    carbonRoughness,
    carbonBump,
    fabricBump,
    metalBump,
    uvChecker,
    contactShadow,
    dispose() {
      carbonRoughness.dispose();
      carbonBump.dispose();
      fabricBump.dispose();
      metalBump.dispose();
      uvChecker.dispose();
      contactShadow.dispose();
    },
  };
}
