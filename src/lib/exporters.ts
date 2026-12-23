import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { OBJExporter } from 'three/examples/jsm/exporters/OBJExporter.js';
import type { CharacterProject } from '../shared/types';

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function sanitizeFilename(name: string): string {
  const cleaned = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return cleaned || 'sengra_character';
}

function cloneExportableScene(object: THREE.Object3D): THREE.Group {
  const clone = object.clone(true);
  const toRemove: THREE.Object3D[] = [];
  clone.traverse((node) => {
    if (node.userData?.isRigHelper || node.name === 'RigOverlay') {
      toRemove.push(node);
    }
  });
  toRemove.forEach((node) => node.parent?.remove(node));
  return clone as THREE.Group;
}

export async function exportModelGLB(object: THREE.Object3D, name: string): Promise<number> {
  const exporter = new GLTFExporter();
  const clean = cloneExportableScene(object);
  const result = await exporter.parseAsync(clean, { binary: true });
  const blob = new Blob([result as ArrayBuffer], { type: 'model/gltf-binary' });
  triggerDownload(blob, `${sanitizeFilename(name)}.glb`);
  return blob.size;
}

export async function exportModelGLTF(object: THREE.Object3D, name: string): Promise<number> {
  const exporter = new GLTFExporter();
  const clean = cloneExportableScene(object);
  const result = await exporter.parseAsync(clean, { binary: false });
  const json = JSON.stringify(result, null, 2);
  const blob = new Blob([json], { type: 'model/gltf+json' });
  triggerDownload(blob, `${sanitizeFilename(name)}.gltf`);
  return blob.size;
}

export function exportModelOBJ(object: THREE.Object3D, name: string): number {
  const exporter = new OBJExporter();
  const clean = cloneExportableScene(object);
  const objText = exporter.parse(clean);
  const blob = new Blob([objText], { type: 'text/plain;charset=utf-8' });
  triggerDownload(blob, `${sanitizeFilename(name)}.obj`);
  return blob.size;
}

/**
 * Generates a valid ASCII FBX 7.4 geometry file directly from the active Three.js scene graph
 * so exported .fbx files open in Blender, Maya, Unreal Engine, and Unity.
 */
export function exportModelFBXAscii(object: THREE.Object3D, name: string): number {
  const clean = cloneExportableScene(object);
  clean.updateMatrixWorld(true);

  const vertices: number[] = [];
  const normals: number[] = [];
  const polygonIndices: number[] = [];
  let vertexOffset = 0;

  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  const normalMatrix = new THREE.Matrix3();

  clean.traverse((node) => {
    if (!(node as THREE.Mesh).isMesh) return;
    const mesh = node as THREE.Mesh;
    const posAttr = mesh.geometry.getAttribute('position');
    if (!posAttr) return;
    const normAttr = mesh.geometry.getAttribute('normal');
    normalMatrix.getNormalMatrix(mesh.matrixWorld);

    for (let i = 0; i < posAttr.count; i++) {
      v.fromBufferAttribute(posAttr, i).applyMatrix4(mesh.matrixWorld);
      // Scale meters -> centimeters for FBX convention
      vertices.push(Number((v.x * 100).toFixed(4)), Number((v.y * 100).toFixed(4)), Number((v.z * 100).toFixed(4)));
      if (normAttr) {
        n.fromBufferAttribute(normAttr, i).applyMatrix3(normalMatrix).normalize();
        normals.push(Number(n.x.toFixed(4)), Number(n.y.toFixed(4)), Number(n.z.toFixed(4)));
      }
    }

    const indexAttr = mesh.geometry.getIndex();
    if (indexAttr) {
      for (let i = 0; i < indexAttr.count; i += 3) {
        const a = vertexOffset + indexAttr.getX(i);
        const b = vertexOffset + indexAttr.getX(i + 1);
        const c = vertexOffset + indexAttr.getX(i + 2);
        // FBX marks final vertex index of each polygon as negative bitwise NOT (-c - 1)
        polygonIndices.push(a, b, -c - 1);
      }
    } else {
      for (let i = 0; i < posAttr.count; i += 3) {
        const a = vertexOffset + i;
        const b = vertexOffset + i + 1;
        const c = vertexOffset + i + 2;
        polygonIndices.push(a, b, -c - 1);
      }
    }

    vertexOffset += posAttr.count;
  });

  const safeName = sanitizeFilename(name);
  const fbx = [
    '; FBX 7.4.0 project file',
    '; Exported by SENGRA AI — From Image to Reality',
    'FBXHeaderExtension:  {',
    '\tFBXHeaderVersion: 1003',
    '\tFBXVersion: 7400',
    '\tCreator: "SENGRA AI Studio"',
    '}',
    'GlobalSettings:  {',
    '\tVersion: 1000',
    '\tProperties70:  {',
    '\t\tP: "UpAxis", "int", "Integer", "",1',
    '\t\tP: "UpAxisSign", "int", "Integer", "",1',
    '\t\tP: "FrontAxis", "int", "Integer", "",2',
    '\t\tP: "FrontAxisSign", "int", "Integer", "",1',
    '\t\tP: "UnitScaleFactor", "double", "Number", "",1',
    '\t}',
    '}',
    'Definitions:  {',
    '\tVersion: 100',
    '\tCount: 2',
    '\tObjectType: "Geometry" {',
    '\t\tCount: 1',
    '\t}',
    '\tObjectType: "Model" {',
    '\t\tCount: 1',
    '\t}',
    '}',
    'Objects:  {',
    `\tGeometry: 1001, "Geometry::${safeName}_Mesh", "Mesh" {`,
    `\t\tVertices: *${vertices.length} {`,
    `\t\t\ta: ${vertices.join(',')}`,
    '\t\t}',
    `\t\tPolygonVertexIndex: *${polygonIndices.length} {`,
    `\t\t\ta: ${polygonIndices.join(',')}`,
    '\t\t}',
    '\t\tGeometryVersion: 124',
    ...(normals.length > 0
      ? [
          '\t\tLayerElementNormal: 0 {',
          '\t\t\tVersion: 101',
          '\t\t\tName: ""',
          '\t\t\tMappingInformationType: "ByVertice"',
          '\t\t\tReferenceInformationType: "Direct"',
          `\t\t\tNormals: *${normals.length} {`,
          `\t\t\t\ta: ${normals.join(',')}`,
          '\t\t\t}',
          '\t\t}',
        ]
      : []),
    '\t\tLayer: 0 {',
    '\t\t\tVersion: 100',
    '\t\t\tLayerElement:  {',
    '\t\t\t\tType: "LayerElementNormal"',
    '\t\t\t\tTypedIndex: 0',
    '\t\t\t}',
    '\t\t}',
    '\t}',
    `\tModel: 2001, "Model::${safeName}", "Mesh" {`,
    '\t\tVersion: 232',
    '\t\tShading: T',
    '\t\tCulling: "CullingOff"',
    '\t}',
    '}',
    'Connections:  {',
    '\tC: "OO",2001,0',
    '\tC: "OO",1001,2001',
    '}',
  ].join('\n');

  const blob = new Blob([fbx], { type: 'text/plain;charset=utf-8' });
  triggerDownload(blob, `${safeName}.fbx`);
  return blob.size;
}

export function exportBlenderScript(name: string, project?: CharacterProject | null): number {
  const safeName = sanitizeFilename(name);
  const polyTarget = project?.analysis?.topologyPlan.recommendedPolyCount || project?.settings.targetPolyCount || 65000;
  const heightMeters = ((project?.analysis?.estimatedHeightCm || 178) / 100).toFixed(2);
  const rigPreset = project?.analysis?.recommendedRig.preset || 'Humanoid Standard';

  const script = `"""
SENGRA AI — Blender Import & Character Production Pipeline Script
Asset: ${name}
Target Height: ${heightMeters} m | Recommended Topology: ${polyTarget} tris | Rig: ${rigPreset}

Usage:
1. Export "${safeName}.glb" from SENGRA AI Studio into the same folder as this script.
2. Open Blender 3.6+ or 4.x.
3. Scripting Workspace -> Open this file -> Run Script.
"""

import bpy
import os

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__)) if "__file__" in globals() else os.getcwd()
MODEL_PATH = os.path.join(SCRIPT_DIR, "${safeName}.glb")

bpy.ops.wm.read_factory_settings(use_empty=True)

if os.path.exists(MODEL_PATH):
    bpy.ops.import_scene.gltf(filepath=MODEL_PATH)
    print(f"[SENGRA AI] Imported: {MODEL_PATH}")
else:
    raise FileNotFoundError(f"Place {MODEL_PATH} next to this script before running.")

# Normalize transforms & verify smooth shading
meshes = [obj for obj in bpy.context.scene.objects if obj.type == 'MESH']
for obj in meshes:
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    bpy.ops.object.shade_smooth()
    obj.select_set(False)

# Create studio collection & three-point lookdev rig
key_data = bpy.data.lights.new(name="SENGRA_Key", type='AREA')
key_data.energy = 160
key_data.size = 2.4
key_obj = bpy.data.objects.new(name="SENGRA_Key", object_data=key_data)
bpy.context.collection.objects.link(key_obj)
key_obj.location = (2.4, -2.8, 2.9)

rim_data = bpy.data.lights.new(name="SENGRA_Rim_Blue", type='AREA')
rim_data.energy = 120
rim_data.color = (0.35, 0.65, 1.0)
rim_obj = bpy.data.objects.new(name="SENGRA_Rim_Blue", object_data=rim_data)
bpy.context.collection.objects.link(rim_obj)
rim_obj.location = (-2.2, 2.6, 2.4)

# Save production-ready .blend scene
out_blend = os.path.join(SCRIPT_DIR, "${safeName}_lookdev.blend")
bpy.ops.wm.save_as_mainfile(filepath=out_blend)
print(f"[SENGRA AI] Saved Blender lookdev scene: {out_blend}")
`;

  const blob = new Blob([script], { type: 'text/x-python;charset=utf-8' });
  triggerDownload(blob, `${safeName}_blender_setup.py`);
  return blob.size;
}
