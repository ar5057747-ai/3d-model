import * as THREE from 'three';
import type { RefinementSettings } from '../shared/types';
import type { ProceduralTextureSet } from './proceduralTextures';

export type AnimationClipName = 'a-pose' | 'idle' | 'walk' | 'run';

export interface CharacterRig {
  root: THREE.Group;
  skeletonGroup: THREE.Group;
  bones: Record<string, THREE.Object3D>;
  materials: {
    skin: THREE.MeshPhysicalMaterial;
    hair: THREE.MeshStandardMaterial;
    primary: THREE.MeshPhysicalMaterial;
    secondary: THREE.MeshStandardMaterial;
    metal: THREE.MeshPhysicalMaterial;
    accent: THREE.MeshStandardMaterial;
    visor: THREE.MeshPhysicalMaterial;
  };
  updatePose: (clip: AnimationClipName, timeSec: number) => void;
  dispose: () => void;
}

function makeLathePart(
  points: Array<[number, number]>,
  segments = 24,
  scaleX = 1,
  scaleZ = 1
): THREE.BufferGeometry {
  const vecs = points.map(([r, y]) => new THREE.Vector2(r, y));
  const geo = new THREE.LatheGeometry(vecs, segments);
  if (scaleX !== 1 || scaleZ !== 1) {
    geo.scale(scaleX, 1, scaleZ);
  }
  geo.computeVertexNormals();
  return geo;
}

function addMesh(
  parent: THREE.Object3D,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  name: string,
  pos: [number, number, number] = [0, 0, 0],
  rot: [number, number, number] = [0, 0, 0]
): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  mesh.position.set(pos[0], pos[1], pos[2]);
  mesh.rotation.set(rot[0], rot[1], rot[2]);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function buildRigDebugLines(bones: Record<string, THREE.Object3D>): THREE.Group {
  const group = new THREE.Group();
  group.name = 'RigOverlay';
  const jointGeo = new THREE.SphereGeometry(0.022, 10, 10);
  const jointMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    depthTest: false,
    transparent: true,
    opacity: 0.92,
  });
  const lineMat = new THREE.LineBasicMaterial({
    color: 0x60a5fa,
    depthTest: false,
    transparent: true,
    opacity: 0.9,
  });

  const pairs: Array<[string, string]> = [
    ['Hips', 'Spine'],
    ['Spine', 'Chest'],
    ['Chest', 'Neck'],
    ['Neck', 'Head'],
    ['Chest', 'LeftShoulder'],
    ['LeftShoulder', 'LeftUpperArm'],
    ['LeftUpperArm', 'LeftLowerArm'],
    ['LeftLowerArm', 'LeftHand'],
    ['Chest', 'RightShoulder'],
    ['RightShoulder', 'RightUpperArm'],
    ['RightUpperArm', 'RightLowerArm'],
    ['RightLowerArm', 'RightHand'],
    ['Hips', 'LeftUpperLeg'],
    ['LeftUpperLeg', 'LeftLowerLeg'],
    ['LeftLowerLeg', 'LeftFoot'],
    ['Hips', 'RightUpperLeg'],
    ['RightUpperLeg', 'RightLowerLeg'],
    ['RightLowerLeg', 'RightFoot'],
  ];

  // Put lightweight joint markers on each bone pivot
  for (const [name, obj] of Object.entries(bones)) {
    const marker = new THREE.Mesh(jointGeo, jointMat);
    marker.name = `Joint_${name}`;
    marker.renderOrder = 20;
    marker.userData.isRigHelper = true;
    obj.add(marker);
  }

  // Create line segments updated dynamically via bone local offsets
  const linePositions = new Float32Array(pairs.length * 2 * 3);
  const lineGeo = new THREE.BufferGeometry();
  lineGeo.setAttribute('position', new THREE.BufferAttribute(linePositions, 3));
  const lines = new THREE.LineSegments(lineGeo, lineMat);
  lines.renderOrder = 19;
  lines.frustumCulled = false;
  lines.userData.isRigHelper = true;
  lines.userData.pairs = pairs;
  group.add(lines);
  return group;
}

const _pA = new THREE.Vector3();
const _pB = new THREE.Vector3();

export function buildCharacterBlockout(
  refinement: RefinementSettings,
  textures: ProceduralTextureSet,
  isSoftwareGl = false
): CharacterRig {
  const root = new THREE.Group();
  root.name = 'SengraCharacter';

  const geometries: THREE.BufferGeometry[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };

  // Physically calibrated materials with clear roughness/metalness contrast
  const skin = new THREE.MeshPhysicalMaterial({
    name: 'Mat_Skin',
    color: new THREE.Color(refinement.skinColor),
    roughness: refinement.skinRoughness,
    metalness: 0.0,
    sheen: 0.22,
    sheenRoughness: 0.65,
    sheenColor: new THREE.Color('#ffd9c2'),
  });

  const hair = new THREE.MeshStandardMaterial({
    name: 'Mat_Hair',
    color: new THREE.Color(refinement.hairColor),
    roughness: refinement.hairRoughness,
    metalness: 0.08,
    bumpMap: textures.fabricBump,
    bumpScale: 0.008,
  });

  const primary = new THREE.MeshPhysicalMaterial({
    name: 'Mat_Armor_Primary',
    color: new THREE.Color(refinement.primaryColor),
    roughness: refinement.primaryRoughness,
    metalness: refinement.primaryMetalness,
    clearcoat: refinement.clearcoat,
    clearcoatRoughness: 0.3,
    bumpMap: textures.carbonBump,
    bumpScale: 0.012,
    roughnessMap: textures.carbonRoughness,
  });

  const secondary = new THREE.MeshStandardMaterial({
    name: 'Mat_Undersuit_Fabric',
    color: new THREE.Color(refinement.secondaryColor),
    roughness: refinement.secondaryRoughness,
    metalness: refinement.secondaryMetalness,
    bumpMap: textures.fabricBump,
    bumpScale: 0.014,
  });

  const metal = new THREE.MeshPhysicalMaterial({
    name: 'Mat_Hardware_Metal',
    color: new THREE.Color(refinement.metalColor),
    roughness: refinement.metalRoughness,
    metalness: refinement.metalMetalness,
    anisotropy: isSoftwareGl ? 0 : 0.65,
    bumpMap: textures.metalBump,
    bumpScale: 0.008,
  });

  const accent = new THREE.MeshStandardMaterial({
    name: 'Mat_Emissive_Accent',
    color: new THREE.Color(refinement.accentColor),
    emissive: new THREE.Color(refinement.accentColor),
    emissiveIntensity: 0.9,
    roughness: 0.25,
    metalness: 0.3,
  });

  const visor = new THREE.MeshPhysicalMaterial({
    name: 'Mat_Optical_Visor',
    color: new THREE.Color('#132238'),
    roughness: 0.08,
    metalness: 0.35,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    transparent: true,
    opacity: isSoftwareGl ? 0.58 : 0.85,
  });

  const bw = refinement.buildWidth;
  const sw = refinement.shoulderScale;
  const hs = refinement.headScale;
  const hv = refinement.hairVolume;

  // Named skeletal pivot hierarchy (matches standard humanoid game rigs)
  const hips = new THREE.Group();
  hips.name = 'Hips';
  hips.position.set(0, 0.98, 0);
  root.add(hips);

  const spine = new THREE.Group();
  spine.name = 'Spine';
  spine.position.set(0, 0.14, 0);
  hips.add(spine);

  const chest = new THREE.Group();
  chest.name = 'Chest';
  chest.position.set(0, 0.18, 0);
  spine.add(chest);

  const neck = new THREE.Group();
  neck.name = 'Neck';
  neck.position.set(0, 0.24, 0);
  chest.add(neck);

  const head = new THREE.Group();
  head.name = 'Head';
  head.position.set(0, 0.09, 0);
  head.scale.setScalar(hs);
  neck.add(head);

  // --- Pelvis / Hips Assembly ---
  const pelvisGeo = trackGeo(
    makeLathePart(
      [
        [0.01, -0.11],
        [0.145 * bw, -0.09],
        [0.165 * bw, -0.01],
        [0.155 * bw, 0.08],
        [0.125 * bw, 0.13],
      ],
      28,
      1.08,
      0.74
    )
  );
  addMesh(hips, pelvisGeo, secondary, 'Pelvis_Base');

  // Tactical belt + buckle
  const beltGeo = trackGeo(new THREE.TorusGeometry(0.156 * bw, 0.024, 12, 32));
  beltGeo.scale(1.06, 0.72, 1.0);
  addMesh(hips, beltGeo, primary, 'Tactical_Belt', [0, 0.055, 0], [Math.PI / 2, 0, 0]);
  addMesh(hips, trackGeo(new THREE.BoxGeometry(0.08, 0.055, 0.026)), metal, 'Belt_Buckle', [
    0,
    0.055,
    0.118 * bw,
  ]);

  if (refinement.hasBeltPack) {
    const pouchGeo = trackGeo(new THREE.BoxGeometry(0.068, 0.095, 0.052));
    addMesh(hips, pouchGeo, primary, 'Belt_Pouch_L', [0.165 * bw, 0.02, 0.03], [0, 0.3, -0.1]);
    addMesh(hips, pouchGeo, primary, 'Belt_Pouch_R', [-0.165 * bw, 0.02, 0.03], [0, -0.3, 0.1]);
    addMesh(
      hips,
      trackGeo(new THREE.BoxGeometry(0.05, 0.02, 0.056)),
      metal,
      'Belt_Clasp_L',
      [0.165 * bw, 0.04, 0.034],
      [0, 0.3, -0.1]
    );
    addMesh(
      hips,
      trackGeo(new THREE.BoxGeometry(0.05, 0.02, 0.056)),
      metal,
      'Belt_Clasp_R',
      [-0.165 * bw, 0.04, 0.034],
      [0, -0.3, 0.1]
    );
    // Holster accent on right thigh side
    addMesh(
      hips,
      trackGeo(new THREE.BoxGeometry(0.055, 0.14, 0.08)),
      secondary,
      'Hip_Holster',
      [-0.18 * bw, -0.12, 0.0],
      [0.08, 0, 0.06]
    );
  }

  // --- Abdomen / Waist ---
  const waistGeo = trackGeo(
    makeLathePart(
      [
        [0.122 * bw, -0.04],
        [0.132 * bw, 0.04],
        [0.146 * bw, 0.12],
        [0.158 * bw, 0.2],
      ],
      26,
      1.08,
      0.73
    )
  );
  addMesh(spine, waistGeo, secondary, 'Torso_Abdomen');
  // Segmented abdominal armor ribs
  for (let i = 0; i < 3; i++) {
    const ribGeo = trackGeo(new THREE.BoxGeometry(0.145 * bw - i * 0.008, 0.036, 0.035));
    addMesh(spine, ribGeo, primary, `Ab_Plate_${i}`, [0, 0.02 + i * 0.048, 0.092 * bw], [-0.08, 0, 0]);
  }

  // --- Chest / Upper Torso Armor ---
  const chestGeo = trackGeo(
    makeLathePart(
      [
        [0.148 * bw, -0.04],
        [0.178 * bw * sw, 0.05],
        [0.194 * bw * sw, 0.14],
        [0.166 * bw * sw, 0.22],
        [0.08 * bw, 0.26],
      ],
      28,
      1.1,
      0.74
    )
  );
  addMesh(chest, chestGeo, primary, 'Torso_Chestplate');

  // Sculpted pectoral beveled armor panels
  const pecShape = new THREE.Shape();
  pecShape.moveTo(0, 0);
  pecShape.lineTo(0.115 * bw * sw, 0.015);
  pecShape.lineTo(0.105 * bw * sw, 0.105);
  pecShape.lineTo(0.015, 0.09);
  pecShape.closePath();
  const pecGeo = trackGeo(
    new THREE.ExtrudeGeometry(pecShape, {
      depth: 0.026,
      bevelEnabled: true,
      bevelSegments: 3,
      steps: 1,
      bevelSize: 0.009,
      bevelThickness: 0.009,
    })
  );
  addMesh(chest, pecGeo, primary, 'Pectoral_Plate_L', [0.008, 0.06, 0.118 * bw], [-0.14, 0.18, 0]);
  const pecGeoR = pecGeo.clone();
  trackGeo(pecGeoR);
  pecGeoR.scale(-1, 1, 1);
  pecGeoR.computeVertexNormals();
  addMesh(chest, pecGeoR, primary, 'Pectoral_Plate_R', [-0.008, 0.06, 0.118 * bw], [-0.14, -0.18, 0]);

  // Collar ring & electric accent seam channels
  const collarGeo = trackGeo(new THREE.TorusGeometry(0.098 * bw, 0.022, 12, 28));
  addMesh(chest, collarGeo, metal, 'GorGet_Collar', [0, 0.235, 0.006], [Math.PI / 2 + 0.1, 0, 0]);

  const seamGeo = trackGeo(new THREE.BoxGeometry(0.012, 0.16, 0.012));
  addMesh(chest, seamGeo, accent, 'Chest_Seam_L', [0.062 * bw, 0.1, 0.142 * bw], [-0.12, 0.12, 0.2]);
  addMesh(chest, seamGeo, accent, 'Chest_Seam_R', [-0.062 * bw, 0.1, 0.142 * bw], [-0.12, -0.12, -0.2]);
  addMesh(chest, trackGeo(new THREE.BoxGeometry(0.048, 0.048, 0.018)), accent, 'Core_Node', [
    0,
    0.135,
    0.148 * bw,
  ]);

  // Back tactical pack / spine unit
  const packGeo = trackGeo(new THREE.BoxGeometry(0.2 * bw, 0.22, 0.085));
  addMesh(chest, packGeo, secondary, 'Back_Pack', [0, 0.105, -0.148 * bw]);
  addMesh(chest, trackGeo(new THREE.BoxGeometry(0.032, 0.24, 0.035)), metal, 'Spine_Rail', [
    0,
    0.1,
    -0.185 * bw,
  ]);
  addMesh(chest, trackGeo(new THREE.CylinderGeometry(0.022, 0.022, 0.18, 12)), metal, 'Pack_Can_L', [
    0.072 * bw,
    0.11,
    -0.188 * bw,
  ]);
  addMesh(chest, trackGeo(new THREE.CylinderGeometry(0.022, 0.022, 0.18, 12)), metal, 'Pack_Can_R', [
    -0.072 * bw,
    0.11,
    -0.188 * bw,
  ]);

  // Optional flowing cloak/cape
  if (refinement.hasCape) {
    const capeShape = new THREE.Shape();
    capeShape.moveTo(-0.22 * sw, 0);
    capeShape.lineTo(0.22 * sw, 0);
    capeShape.lineTo(0.32 * sw, -1.08);
    capeShape.quadraticCurveTo(0, -1.16, -0.32 * sw, -1.08);
    capeShape.closePath();
    const capeGeo = trackGeo(
      new THREE.ExtrudeGeometry(capeShape, {
        depth: 0.012,
        bevelEnabled: true,
        bevelSegments: 2,
        bevelSize: 0.004,
        bevelThickness: 0.004,
      })
    );
    addMesh(chest, capeGeo, secondary, 'Cape_Drape', [0, 0.21, -0.165 * bw], [0.11, 0, 0]);
  }

  // --- Neck & Head ---
  const neckGeo = trackGeo(new THREE.CylinderGeometry(0.056, 0.068, 0.12, 18));
  addMesh(neck, neckGeo, skin, 'Neck_Mesh', [0, 0.04, 0]);

  const headGeo = trackGeo(
    makeLathePart(
      [
        [0.01, -0.025],
        [0.052, -0.015],
        [0.088, 0.04],
        [0.098, 0.12],
        [0.096, 0.18],
        [0.078, 0.225],
        [0.008, 0.245],
      ],
      28,
      0.92,
      1.04
    )
  );
  addMesh(head, headGeo, skin, 'Head_Base', [0, 0, 0.01]);

  // Subtle nose bridge, brow ridge & eyes for readable facial silhouette
  addMesh(head, trackGeo(new THREE.BoxGeometry(0.022, 0.044, 0.03)), skin, 'Nose_Bridge', [
    0,
    0.095,
    0.105,
  ], [-0.22, 0, 0]);
  addMesh(head, trackGeo(new THREE.BoxGeometry(0.112, 0.016, 0.028)), skin, 'Brow_Ridge', [
    0,
    0.132,
    0.094,
  ]);
  const eyeGeo = trackGeo(new THREE.SphereGeometry(0.011, 12, 12));
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0x0b0f17, roughness: 0.1, metalness: 0.2 });
  addMesh(head, eyeGeo, eyeMat, 'Eye_L', [0.032, 0.112, 0.094]);
  addMesh(head, eyeGeo, eyeMat, 'Eye_R', [-0.032, 0.112, 0.094]);

  // Hair / Helmet geometry variants
  if (refinement.hairStyle === 'armored_helm') {
    const helmGeo = trackGeo(
      makeLathePart(
        [
          [0.095 * hv, 0.02],
          [0.118 * hv, 0.09],
          [0.12 * hv, 0.175],
          [0.095 * hv, 0.24],
          [0.01, 0.268],
        ],
        28,
        0.97,
        1.08
      )
    );
    addMesh(head, helmGeo, primary, 'Helmet_Shell', [0, 0.004, -0.004]);
    addMesh(head, trackGeo(new THREE.BoxGeometry(0.022, 0.16, 0.19)), metal, 'Helmet_Crest', [
      0,
      0.215,
      -0.01,
    ], [-0.18, 0, 0]);
    // Lower faceguard / respirator collar
    const maskGeo = trackGeo(
      new THREE.CylinderGeometry(0.098, 0.088, 0.08, 18, 1, false, -Math.PI * 0.45, Math.PI * 0.9)
    );
    addMesh(head, maskGeo, metal, 'Faceguard_Mask', [0, 0.04, 0.02], [0.1, Math.PI * 0.0, 0]);
  } else if (refinement.hairStyle !== 'bald') {
    const capGeo = trackGeo(
      new THREE.SphereGeometry(0.106 * hv, 22, 16, 0, Math.PI * 2, 0, Math.PI * 0.62)
    );
    capGeo.scale(0.95, 1.12, 1.07);
    addMesh(head, capGeo, hair, 'Hair_Crown', [0, 0.128, -0.008], [-0.12, 0, 0]);

    if (refinement.hairStyle === 'slick' || refinement.hairStyle === 'short') {
      const tuftGeo = trackGeo(new THREE.BoxGeometry(0.11, 0.036 * hv, 0.11));
      addMesh(head, tuftGeo, hair, 'Hair_Top', [0, 0.228, 0.012], [-0.18, 0, 0]);
    }
    if (refinement.hairStyle === 'ponytail') {
      const tailGeo = trackGeo(new THREE.ConeGeometry(0.042 * hv, 0.26, 12));
      addMesh(head, tailGeo, hair, 'Hair_Ponytail', [0, 0.08, -0.145], [0.35, 0, Math.PI]);
    }
    if (refinement.hairStyle === 'long' || refinement.hairStyle === 'bob') {
      const len = refinement.hairStyle === 'long' ? 0.34 : 0.17;
      const curtainGeo = trackGeo(new THREE.CylinderGeometry(0.105 * hv, 0.125 * hv, len, 18, 1, true, Math.PI * 0.25, Math.PI * 1.5));
      addMesh(head, curtainGeo, hair, 'Hair_Drape', [0, 0.12 - len * 0.45, -0.02]);
    }
  }

  // Optional optical visor
  if (refinement.hasVisor) {
    const visorGeo = trackGeo(
      new THREE.CylinderGeometry(0.112, 0.108, 0.068, 24, 1, true, -Math.PI * 0.38, Math.PI * 0.76)
    );
    addMesh(head, visorGeo, visor, 'Optical_Visor', [0, 0.115, 0.018]);
    addMesh(head, trackGeo(new THREE.BoxGeometry(0.17, 0.008, 0.02)), accent, 'Visor_Trim', [
      0,
      0.15,
      0.11,
    ]);
  }

  // --- Arms & Shoulders ---
  const bones: Record<string, THREE.Object3D> = {
    Hips: hips,
    Spine: spine,
    Chest: chest,
    Neck: neck,
    Head: head,
  };

  for (const side of ['Left', 'Right'] as const) {
    const sign = side === 'Left' ? 1 : -1;

    const shoulder = new THREE.Group();
    shoulder.name = `${side}Shoulder`;
    shoulder.position.set(sign * 0.185 * bw * sw, 0.2, 0);
    chest.add(shoulder);

    const upperArm = new THREE.Group();
    upperArm.name = `${side}UpperArm`;
    upperArm.position.set(sign * 0.06, -0.02, 0);
    upperArm.rotation.z = sign * 0.26; // Natural A-pose
    shoulder.add(upperArm);

    const lowerArm = new THREE.Group();
    lowerArm.name = `${side}LowerArm`;
    lowerArm.position.set(0, -0.29, 0);
    lowerArm.rotation.x = -0.14;
    upperArm.add(lowerArm);

    const hand = new THREE.Group();
    hand.name = `${side}Hand`;
    hand.position.set(0, -0.265, 0);
    lowerArm.add(hand);

    bones[`${side}Shoulder`] = shoulder;
    bones[`${side}UpperArm`] = upperArm;
    bones[`${side}LowerArm`] = lowerArm;
    bones[`${side}Hand`] = hand;

    if (refinement.hasPauldrons) {
      const pGeo = trackGeo(
        new THREE.SphereGeometry(0.088 * bw, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.58)
      );
      pGeo.scale(1.15, 0.9, 1.08);
      addMesh(shoulder, pGeo, primary, `Pauldron_${side}`, [sign * 0.055, 0.025, 0], [
        0,
        0,
        -sign * 0.42,
      ]);
      addMesh(
        shoulder,
        trackGeo(new THREE.TorusGeometry(0.075 * bw, 0.011, 8, 22, Math.PI)),
        metal,
        `Pauldron_Trim_${side}`,
        [sign * 0.07, -0.015, 0],
        [Math.PI / 2, sign * 0.3, 0]
      );
    }

    // Upper arm sleeve & bicep guard
    addMesh(
      upperArm,
      trackGeo(new THREE.CylinderGeometry(0.056 * bw, 0.048 * bw, 0.28, 18)),
      secondary,
      `UpperArm_${side}`,
      [0, -0.14, 0]
    );
    addMesh(
      upperArm,
      trackGeo(new THREE.CylinderGeometry(0.062 * bw, 0.054 * bw, 0.14, 16)),
      primary,
      `Arm_Guard_${side}`,
      [0, -0.12, 0]
    );

    // Elbow joint + forearm gauntlet
    addMesh(upperArm, trackGeo(new THREE.SphereGeometry(0.048 * bw, 14, 14)), metal, `Elbow_${side}`, [
      0,
      -0.29,
      0,
    ]);
    addMesh(
      lowerArm,
      trackGeo(new THREE.CylinderGeometry(0.05 * bw, 0.036 * bw, 0.25, 18)),
      primary,
      `Forearm_Gauntlet_${side}`,
      [0, -0.125, 0]
    );
    addMesh(lowerArm, trackGeo(new THREE.BoxGeometry(0.012, 0.14, 0.014)), accent, `Gauntlet_Seam_${side}`, [
      sign * 0.044 * bw,
      -0.12,
      0.01,
    ]);

    // Glove palm & fingers blockout
    addMesh(hand, trackGeo(new THREE.BoxGeometry(0.066, 0.088, 0.036)), secondary, `Hand_Palm_${side}`, [
      0,
      -0.042,
      0,
    ]);
    addMesh(hand, trackGeo(new THREE.BoxGeometry(0.062, 0.058, 0.024)), primary, `Hand_Fingers_${side}`, [
      0,
      -0.1,
      0.008,
    ], [0.18, 0, 0]);
    addMesh(hand, trackGeo(new THREE.BoxGeometry(0.022, 0.052, 0.022)), secondary, `Thumb_${side}`, [
      -sign * 0.036,
      -0.055,
      0.018,
    ], [0.25, 0, -sign * 0.32]);
  }

  // --- Legs & Boots ---
  for (const side of ['Left', 'Right'] as const) {
    const sign = side === 'Left' ? 1 : -1;

    const upperLeg = new THREE.Group();
    upperLeg.name = `${side}UpperLeg`;
    upperLeg.position.set(sign * 0.105 * bw, -0.06, 0);
    hips.add(upperLeg);

    const lowerLeg = new THREE.Group();
    lowerLeg.name = `${side}LowerLeg`;
    lowerLeg.position.set(0, -0.42, 0);
    upperLeg.add(lowerLeg);

    const foot = new THREE.Group();
    foot.name = `${side}Foot`;
    foot.position.set(0, -0.41, 0.02);
    lowerLeg.add(foot);

    bones[`${side}UpperLeg`] = upperLeg;
    bones[`${side}LowerLeg`] = lowerLeg;
    bones[`${side}Foot`] = foot;

    // Thigh
    addMesh(
      upperLeg,
      trackGeo(new THREE.CylinderGeometry(0.088 * bw, 0.064 * bw, 0.42, 20)),
      secondary,
      `Thigh_${side}`,
      [0, -0.21, 0]
    );
    addMesh(
      upperLeg,
      trackGeo(new THREE.BoxGeometry(0.085 * bw, 0.24, 0.04)),
      primary,
      `Thigh_Plate_${side}`,
      [sign * 0.015, -0.2, 0.065 * bw],
      [0.06, sign * 0.15, 0]
    );
    // Straps
    addMesh(
      upperLeg,
      trackGeo(new THREE.TorusGeometry(0.08 * bw, 0.011, 8, 22)),
      metal,
      `Thigh_Strap_${side}`,
      [0, -0.15, 0],
      [Math.PI / 2, 0, 0]
    );

    // Knee pad
    addMesh(lowerLeg, trackGeo(new THREE.BoxGeometry(0.078, 0.09, 0.056)), metal, `Knee_Guard_${side}`, [
      0,
      0.01,
      0.058 * bw,
    ]);

    // Calf / armored greave
    addMesh(
      lowerLeg,
      trackGeo(new THREE.CylinderGeometry(0.064 * bw, 0.048 * bw, 0.4, 20)),
      primary,
      `Shin_Greave_${side}`,
      [0, -0.2, 0]
    );
    addMesh(lowerLeg, trackGeo(new THREE.BoxGeometry(0.012, 0.26, 0.014)), accent, `Greave_Seam_${side}`, [
      sign * 0.054 * bw,
      -0.19,
      0.025,
    ]);

    // Tactical boot (grounded flush at y = 0!)
    // Hips is 0.98, upperLeg -0.06 (0.92), lowerLeg -0.42 (0.50), foot -0.41 (0.09)
    // Boot sole bottom sits at foot local y = -0.09 -> world y = 0.00!
    addMesh(foot, trackGeo(new THREE.BoxGeometry(0.098, 0.09, 0.185)), primary, `Boot_Upper_${side}`, [
      0,
      -0.025,
      0.032,
    ]);
    addMesh(foot, trackGeo(new THREE.BoxGeometry(0.106, 0.032, 0.225)), metal, `Boot_Sole_${side}`, [
      0,
      -0.074,
      0.046,
    ]);
    addMesh(foot, trackGeo(new THREE.BoxGeometry(0.094, 0.048, 0.07)), metal, `Boot_Toe_${side}`, [
      0,
      -0.046,
      0.132,
    ], [0.22, 0, 0]);
  }

  root.scale.setScalar(refinement.heightScale);

  const skeletonGroup = buildRigDebugLines(bones);
  skeletonGroup.visible = false;
  root.add(skeletonGroup);

  const baseHipsY = 0.98;
  const resetPose = () => {
    hips.position.set(0, baseHipsY, 0);
    hips.rotation.set(0, 0, 0);
    spine.rotation.set(0, 0, 0);
    chest.rotation.set(0, 0, 0);
    neck.rotation.set(0, 0, 0);
    head.rotation.set(0, 0, 0);
    for (const side of ['Left', 'Right'] as const) {
      const sign = side === 'Left' ? 1 : -1;
      bones[`${side}UpperArm`].rotation.set(0, 0, sign * 0.26);
      bones[`${side}LowerArm`].rotation.set(-0.14, 0, 0);
      bones[`${side}UpperLeg`].rotation.set(0, 0, 0);
      bones[`${side}LowerLeg`].rotation.set(0, 0, 0);
      bones[`${side}Foot`].rotation.set(0, 0, 0);
    }
  };

  const updateSkeletonLines = () => {
    if (!skeletonGroup.visible) return;
    const lines = skeletonGroup.children[0] as THREE.LineSegments | undefined;
    if (!lines) return;
    const pairs = lines.userData.pairs as Array<[string, string]>;
    const attr = lines.geometry.getAttribute('position') as THREE.BufferAttribute;
    root.updateMatrixWorld(true);
    const invRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
    for (let i = 0; i < pairs.length; i++) {
      const [a, b] = pairs[i];
      bones[a].getWorldPosition(_pA).applyMatrix4(invRoot);
      bones[b].getWorldPosition(_pB).applyMatrix4(invRoot);
      attr.setXYZ(i * 2, _pA.x, _pA.y, _pA.z);
      attr.setXYZ(i * 2 + 1, _pB.x, _pB.y, _pB.z);
    }
    attr.needsUpdate = true;
  };

  const updatePose = (clip: AnimationClipName, timeSec: number) => {
    resetPose();
    if (clip === 'idle') {
      const breath = Math.sin(timeSec * 1.9);
      hips.position.y = baseHipsY + breath * 0.008;
      spine.rotation.x = breath * 0.025;
      chest.rotation.x = breath * 0.03;
      head.rotation.y = Math.sin(timeSec * 0.7) * 0.14;
      head.rotation.x = Math.cos(timeSec * 0.9) * 0.04;
      bones.LeftUpperArm.rotation.z = 0.22 + breath * 0.025;
      bones.RightUpperArm.rotation.z = -0.22 - breath * 0.025;
    } else if (clip === 'walk') {
      const t = timeSec * 4.2;
      const swing = Math.sin(t);
      hips.position.y = baseHipsY + Math.abs(Math.cos(t)) * 0.028 - 0.015;
      hips.rotation.y = swing * 0.08;
      chest.rotation.y = -swing * 0.12;
      spine.rotation.x = 0.05;
      bones.LeftUpperLeg.rotation.x = swing * 0.48;
      bones.RightUpperLeg.rotation.x = -swing * 0.48;
      bones.LeftLowerLeg.rotation.x = Math.max(0, -swing) * 0.55;
      bones.RightLowerLeg.rotation.x = Math.max(0, swing) * 0.55;
      bones.LeftFoot.rotation.x = -bones.LeftLowerLeg.rotation.x * 0.4;
      bones.RightFoot.rotation.x = -bones.RightLowerLeg.rotation.x * 0.4;
      bones.LeftUpperArm.rotation.set(-swing * 0.4, 0, 0.2);
      bones.RightUpperArm.rotation.set(swing * 0.4, 0, -0.2);
      bones.LeftLowerArm.rotation.x = -0.3 - Math.max(0, swing) * 0.25;
      bones.RightLowerArm.rotation.x = -0.3 - Math.max(0, -swing) * 0.25;
    } else if (clip === 'run') {
      const t = timeSec * 7.6;
      const swing = Math.sin(t);
      hips.position.y = baseHipsY + Math.abs(Math.cos(t)) * 0.075 - 0.035;
      hips.rotation.y = swing * 0.14;
      chest.rotation.y = -swing * 0.19;
      spine.rotation.x = 0.22;
      head.rotation.x = -0.15;
      bones.LeftUpperLeg.rotation.x = swing * 0.88;
      bones.RightUpperLeg.rotation.x = -swing * 0.88;
      bones.LeftLowerLeg.rotation.x = Math.max(0, -swing) * 1.05 + 0.18;
      bones.RightLowerLeg.rotation.x = Math.max(0, swing) * 1.05 + 0.18;
      bones.LeftUpperArm.rotation.set(-swing * 0.78, 0, 0.22);
      bones.RightUpperArm.rotation.set(swing * 0.78, 0, -0.22);
      bones.LeftLowerArm.rotation.x = -1.05;
      bones.RightLowerArm.rotation.x = -1.05;
    }
    updateSkeletonLines();
  };

  return {
    root,
    skeletonGroup,
    bones,
    materials: { skin, hair, primary, secondary, metal, accent, visor },
    updatePose,
    dispose() {
      geometries.forEach((g) => g.dispose());
      skin.dispose();
      hair.dispose();
      primary.dispose();
      secondary.dispose();
      metal.dispose();
      accent.dispose();
      visor.dispose();
      eyeMat.dispose();
      skeletonGroup.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          const m = child as THREE.Mesh;
          m.geometry.dispose();
          if (Array.isArray(m.material)) m.material.forEach((mat) => mat.dispose());
          else m.material.dispose();
        } else if ((child as THREE.LineSegments).isLineSegments) {
          const l = child as THREE.LineSegments;
          l.geometry.dispose();
          (l.material as THREE.Material).dispose();
        }
      });
    },
  };
}
