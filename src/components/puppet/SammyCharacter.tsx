"use client";
import { useEffect, useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { clone as cloneSkeleton } from "three/examples/jsm/utils/SkeletonUtils.js";
import { SammyRig, type SammySignals } from "@/puppet/sammy/SammyRig";
import { useSessionStore } from "@/store/useSessionStore";

interface Props {
  controls?: React.RefObject<SammySignals>;
  wireframe?: boolean;
}

/** glTF PBR maps and MASK hair stay authored in the Blender asset. The only
 * material override is developer wireframe, on private clones, never loader cache.
 */
export default function SammyCharacter({ controls, wireframe = false }: Props) {
  const gltf = useGLTF("/puppets/sammy/sammy.glb");
  const instance = useMemo(() => {
    const scene = cloneSkeleton(gltf.scene);
    const materials = new Set<THREE.Material>();
    const skeletons = new Set<THREE.Skeleton>();
    scene.traverse(obj => {
      if (!(obj instanceof THREE.Mesh)) return;
      if (obj instanceof THREE.SkinnedMesh) {
        skeletons.add(obj.skeleton);
        // One small character: don't reskin thousands of vertices every frame
        // just to refresh the bind-pose culling sphere during close inspection.
        obj.frustumCulled = false;
      }
      const cloneMaterial = (material: THREE.Material) => {
        const copy = material.clone();
        materials.add(copy);
        return copy;
      };
      obj.material = Array.isArray(obj.material) ? obj.material.map(cloneMaterial) : cloneMaterial(obj.material);
      obj.castShadow = false;
      obj.receiveShadow = false;
    });
    const jaw = scene.getObjectByName("Jaw");
    return { scene, materials, skeletons, rig: new SammyRig(scene), jaw, jawRest: jaw?.quaternion.clone(), lastReport: 0, signals: { audioAmplitude: 0, bindPose: false, animate: true, secondaryMotion: true, expression: 0 } satisfies SammySignals };
  }, [gltf.scene]);
  useEffect(() => () => {
    for (const mat of instance.materials) mat.dispose();
    for (const skeleton of instance.skeletons) skeleton.dispose();
  }, [instance]);
  useEffect(() => {
    for (const mat of instance.materials) {
      if (mat instanceof THREE.MeshStandardMaterial) mat.wireframe = wireframe;
    }
  }, [instance, wireframe]);
  useFrame(({ gl, clock }, delta) => {
    const signals = controls?.current ?? instance.signals;
    // Same post-playback envelope as the current mouth, not microphone level.
    if (!controls) signals.audioAmplitude = useSessionStore.getState().audioAmplitude;
    instance.rig.tick(delta, signals);
    // Low-frequency workshop diagnostics also make automated visual checks
    // observe the real exported jaw bone, rather than merely a UI toggle.
    if (clock.elapsedTime - instance.lastReport > .25) {
      instance.lastReport = clock.elapsedTime;
      gl.domElement.dataset.sammyLoaded = "true";
      gl.domElement.dataset.sammyJaw = String(instance.jaw && instance.jawRest ? instance.jaw.quaternion.angleTo(instance.jawRest) : 0);
      gl.domElement.dataset.sammyTriangles = String(gl.info.render.triangles);
      gl.domElement.dataset.sammyDrawCalls = String(gl.info.render.calls);
    }
  });
  return <primitive object={instance.scene} dispose={null} />;
}
