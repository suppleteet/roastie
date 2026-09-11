import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { SammyRig, type SammySignals } from "@/puppet/sammy/SammyRig";

interface GltfDocument {
  nodes: { name?: string; mesh?: number; skin?: number; children?: number[]; translation?: number[]; rotation?: number[]; scale?: number[] }[];
  scenes: { nodes: number[] }[];
  skins: { joints: number[]; inverseBindMatrices: number }[];
  meshes: { primitives: { attributes: Record<string, number>; indices: number }[] }[];
  accessors: { count: number; type: string; componentType: number; bufferView: number; byteOffset?: number; normalized?: boolean }[];
  bufferViews: { byteOffset?: number; byteStride?: number }[];
  materials: { name: string; alphaMode?: string; alphaCutoff?: number; normalTexture?: { index: number } }[];
  animations?: unknown[];
}
const glb = readFileSync(resolve("public/puppets/sammy/sammy.glb"));
// This checked-in asset has a JSON chunk followed by a binary glTF chunk.
const document = JSON.parse(glb.toString("utf8", 20, 20 + glb.readUInt32LE(12))) as GltfDocument;
const defaults: SammySignals = { audioAmplitude: 0, bindPose: false, animate: true, secondaryMotion: true, expression: 0 };

function accessor(index: number): number[][] {
  const a = document.accessors[index]; const view = document.bufferViews[a.bufferView];
  const widths: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
  const width = widths[a.type];
  if (!width || ![5121, 5123, 5125, 5126].includes(a.componentType)) throw new Error("Unexpected GLB accessor encoding");
  const bytes = a.componentType === 5121 ? 1 : a.componentType === 5123 ? 2 : 4;
  const start = 28 + glb.readUInt32LE(12) + (view.byteOffset ?? 0) + (a.byteOffset ?? 0);
  return Array.from({ length: a.count }, (_, row) => Array.from({ length: width }, (_, column) => {
    const at = start + row * (view.byteStride ?? bytes * width) + column * bytes;
    const value = a.componentType === 5126 ? glb.readFloatLE(at) : a.componentType === 5121 ? glb.readUInt8(at) : a.componentType === 5123 ? glb.readUInt16LE(at) : glb.readUInt32LE(at);
    return a.normalized && a.componentType !== 5126 ? value / (2 ** (bytes * 8) - 1) : value;
  }));
}

function meshData(name: string) {
  const node = document.nodes.find(n => n.name === name);
  if (node?.mesh === undefined) throw new Error(`Missing mesh ${name}`);
  const primitives = document.meshes[node.mesh].primitives;
  expect(primitives).toHaveLength(1);
  return { node, primitive: primitives[0], positions: accessor(primitives[0].attributes.POSITION), indices: accessor(primitives[0].indices).flat() };
}

function fixture() {
  const jointIds = new Set(document.skins.flatMap(skin => skin.joints));
  const nodes = document.nodes.map((data, i) => {
    const node = jointIds.has(i) ? new THREE.Bone() : new THREE.Group();
    node.name = data.name ?? "";
    if (data.translation) node.position.fromArray(data.translation);
    if (data.rotation) node.quaternion.fromArray(data.rotation);
    if (data.scale) node.scale.fromArray(data.scale);
    return node;
  });
  document.nodes.forEach((data, i) => data.children?.forEach(child => nodes[i].add(nodes[child])));
  const root = new THREE.Group();
  document.scenes[0].nodes.forEach(i => root.add(nodes[i]));
  root.updateMatrixWorld(true);
  const rig = new SammyRig(root);
  const bone = (name: string) => {
    const node = root.getObjectByName(name);
    if (!(node instanceof THREE.Bone)) throw new Error(`Missing actual exported bone ${name}`);
    return node;
  };
  return { root, rig, bone, nodes };
}

describe("Sammy real export contract", () => {
  it("keeps a bounded mobile mesh, compact skeleton and separate accessories", () => {
    expect(glb.readUInt32LE(0)).toBe(0x46546c67);
    expect(glb.byteLength).toBeLessThan(4_500_000);
    const primitives = document.meshes.flatMap(mesh => mesh.primitives);
    const triangles = primitives.reduce((sum, p) => sum + document.accessors[p.indices].count / 3, 0);
    expect(triangles).toBeLessThan(36_000);
    expect(primitives.length).toBeLessThanOrEqual(40);
    expect(new Set(document.skins.flatMap(s => s.joints)).size).toBe(26);
    expect(document.animations ?? []).toHaveLength(0);
    for (const name of ["Glasses", "Tie", "Head_skin", "Hand_mesh_L", "Hair_cards_L", "Brow_cards_R"]) {
      expect(document.nodes.some(node => node.name === name)).toBe(true);
    }
    expect(primitives.every(p => p.attributes.WEIGHTS_0 !== undefined && p.attributes.JOINTS_0 !== undefined)).toBe(true);
  });
  it("exports actual normal maps and cutout hair, not transparent solid sheets", () => {
    expect(document.materials.find(m => m.name === "Felt")?.normalTexture).toBeDefined();
    expect(document.materials.find(m => m.name === "Tweed")?.normalTexture).toBeDefined();
    const hair = document.materials.find(m => m.name === "Silver_hair_cards");
    expect(hair?.alphaMode).toBe("MASK");
    expect(hair?.alphaCutoff).toBeCloseTo(.12);
    const face = meshData("Head_skin");
    expect(face.primitive.attributes.COLOR_0).toBeDefined();
    const colors = accessor(face.primitive.attributes.COLOR_0);
    expect(colors.some(c => c[0] < .1)).toBe(true);
    expect(colors.some(c => c[0] > .95)).toBe(true);
  });
  it.each(["Head_skin", "Hand_mesh_L", "Hand_mesh_R"])("exports %s as one watertight connected surface, not joined shells", name => {
    const { positions, indices } = meshData(name);
    // glTF duplicates positions at UV seams. Weld those for the topological
    // check, without joining distinct positions or relying on the manifest.
    const keys = new Map<string, number>();
    const ids = positions.map(p => {
      const key = p.map(n => n.toFixed(6)).join(",");
      if (!keys.has(key)) keys.set(key, keys.size);
      return keys.get(key)!;
    });
    const edges = new Map<string, number>();
    const adjacent = Array.from({ length: keys.size }, () => new Set<number>());
    for (let i = 0; i < indices.length; i += 3) {
      const triangle = indices.slice(i, i + 3).map(index => ids[index]);
      expect(new Set(triangle).size).toBe(3);
      for (let j = 0; j < 3; j++) {
        const a = triangle[j]; const b = triangle[(j + 1) % 3];
        const key = a < b ? `${a},${b}` : `${b},${a}`;
        edges.set(key, (edges.get(key) ?? 0) + 1);
        adjacent[a].add(b); adjacent[b].add(a);
      }
    }
    expect([...edges.values()].every(uses => uses === 2)).toBe(true);
    const visited = new Set([0]); const stack = [0];
    while (stack.length) for (const next of adjacent[stack.pop()!]) {
      if (!visited.has(next)) { visited.add(next); stack.push(next); }
    }
    expect(visited.size).toBe(keys.size);
  });
  it("has a recessed mouth opening rather than a dark shape pasted on the head", () => {
    const { positions, indices } = meshData("Head_skin");
    const vertices = positions.map(p => new THREE.Vector3().fromArray(p));
    const firstHit = (height: number) => {
      const ray = new THREE.Ray(new THREE.Vector3(0, height, 1), new THREE.Vector3(0, 0, -1));
      const hit = new THREE.Vector3(); let nearest = Infinity;
      for (let i = 0; i < indices.length; i += 3) {
        if (ray.intersectTriangle(vertices[indices[i]], vertices[indices[i + 1]], vertices[indices[i + 2]], false, hit)) nearest = Math.min(nearest, ray.origin.distanceTo(hit));
      }
      return nearest;
    };
    expect(firstHit(1.997)).toBeGreaterThan(.93);
    expect(firstHit(2.08)).toBeLessThan(.7);
  });
});

describe("Sammy procedural controls on actual exported bone transforms", () => {
  it("deforms the connected chin while keeping the upper head independent of the jaw", () => {
    const { root, nodes, rig } = fixture();
    const { node, positions, primitive, indices } = meshData("Head_skin");
    const skin = document.skins[node.skin ?? 0];
    const bones = skin.joints.map(i => {
      if (!(nodes[i] instanceof THREE.Bone)) throw new Error("Skin joint is not a bone");
      return nodes[i];
    });
    const skeleton = new THREE.Skeleton(bones, accessor(skin.inverseBindMatrices).map(m => new THREE.Matrix4().fromArray(m)));
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions.flat(), 3));
    geometry.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(accessor(primitive.attributes.JOINTS_0).flat(), 4));
    geometry.setAttribute("skinWeight", new THREE.Float32BufferAttribute(accessor(primitive.attributes.WEIGHTS_0).flat(), 4));
    geometry.setIndex(indices);
    const mesh = new THREE.SkinnedMesh(geometry); root.add(mesh);
    mesh.bind(skeleton, new THREE.Matrix4());
    const chin = positions.findIndex(p => Math.abs(p[0]) < .04 && p[1] < 1.93 && p[2] > .19);
    const forehead = positions.findIndex(p => Math.abs(p[0]) < .04 && p[1] > 2.43 && p[2] > .1);
    expect(chin).toBeGreaterThanOrEqual(0); expect(forehead).toBeGreaterThanOrEqual(0);
    const read = (index: number) => mesh.applyBoneTransform(index, new THREE.Vector3().fromArray(positions[index]));
    const fixed = { ...defaults, animate: false, secondaryMotion: false };
    rig.tick(1 / 60, fixed); root.updateMatrixWorld(true); skeleton.update();
    const chinRest = read(chin); const foreheadRest = read(forehead);
    for (let i = 0; i < 30; i++) rig.tick(1 / 60, { ...fixed, audioAmplitude: .5 });
    root.updateMatrixWorld(true); skeleton.update();
    expect(read(chin).y).toBeLessThan(chinRest.y - .07);
    expect(read(forehead).distanceTo(foreheadRest)).toBeLessThan(.0001);
    geometry.dispose(); skeleton.dispose();
  });
  it("opens the jaw with speech and restores the exact A-pose", () => {
    const { rig, bone } = fixture();
    const jaw = bone("Jaw"); const arm = bone("UpperArm_L");
    const restJaw = jaw.quaternion.clone(); const restArm = arm.quaternion.clone();
    for (let i = 0; i < 30; i++) rig.tick(1/60, { ...defaults, audioAmplitude: .5 });
    expect(jaw.quaternion.angleTo(restJaw)).toBeGreaterThan(.35);
    expect(arm.quaternion.angleTo(restArm)).toBeGreaterThan(.1);
    rig.tick(1/60, { ...defaults, bindPose: true });
    expect(jaw.quaternion.angleTo(restJaw)).toBeLessThan(.001);
    expect(arm.quaternion.angleTo(restArm)).toBeLessThan(.001);
  });
  it("settles jaw after silence and does not accumulate transforms", () => {
    const { rig, bone, nodes } = fixture();
    const rest = bone("Jaw").quaternion.clone();
    for (let i=0;i<600;i++) rig.tick(i%20===0?.3:1/60,{...defaults,audioAmplitude:Math.max(0,Math.sin(i*.12))*.5});
    for (let i=0;i<120;i++) rig.tick(1/60,{...defaults,audioAmplitude:0});
    expect(bone("Jaw").quaternion.angleTo(rest)).toBeLessThan(.005);
    for (const node of nodes) {
      expect(node.position.toArray().every(Number.isFinite)).toBe(true);
      expect(node.quaternion.toArray().every(Number.isFinite)).toBe(true);
      expect(node.quaternion.length()).toBeCloseTo(1,4);
    }
  });
  it("moves brows independently, simulates feet, and tolerates bad signals", () => {
    const a=fixture(); const b=fixture();
    for(let i=0;i<60;i++) {
      a.rig.tick(1/60,{...defaults,expression:-1});
      b.rig.tick(1/60,{...defaults,expression:1,secondaryMotion:false});
    }
    expect(a.bone("Brow_L").quaternion.angleTo(b.bone("Brow_L").quaternion)).toBeGreaterThan(.2);
    expect(a.bone("Foot_L").quaternion.angleTo(b.bone("Foot_L").quaternion)).toBeGreaterThan(.001);
    a.rig.tick(Number.NaN,{...defaults,audioAmplitude:Number.NaN,expression:Infinity});
    expect(a.bone("Jaw").quaternion.toArray().every(Number.isFinite)).toBe(true);
  });
});
