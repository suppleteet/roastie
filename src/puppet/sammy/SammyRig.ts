import * as THREE from "three";
import { VerletChain, DEFAULT_VERLET_CONFIG } from "@/engine/simulation/VerletChain";

export interface SammySignals {
  audioAmplitude: number;
  bindPose: boolean;
  animate: boolean;
  secondaryMotion: boolean;
  expression: number;
}

interface RestBone {
  bone: THREE.Bone;
  position: THREE.Vector3;
  rotation: THREE.Quaternion;
}
interface SimChain {
  bones: THREE.Bone[];
  targets: THREE.Vector3[];
  rotations: THREE.Quaternion[];
  solver: VerletChain;
}

/** Asset-specific procedural driver. No store, audio capture, clips, or per-frame
 * vector allocations; caller supplies the same speech envelope as live playback.
 * Keeps exported bind transforms and applies parent-space rotation deltas.
 */
export class SammyRig {
  private rest: RestBone[] = [];
  private bones = new Map<string, THREE.Bone>();
  private chains: SimChain[] = [];
  private time = 0;
  private amplitude = 0;
  private axisX = new THREE.Vector3(1, 0, 0);
  private axisY = new THREE.Vector3(0, 1, 0);
  private axisZ = new THREE.Vector3(0, 0, 1);
  private localAxis = new THREE.Vector3();
  private parentRotation = new THREE.Quaternion();
  private deltaRotation = new THREE.Quaternion();
  private desiredRotation = new THREE.Quaternion();
  private restDirection = new THREE.Vector3();
  private simDirection = new THREE.Vector3();

  constructor(private root: THREE.Object3D) {
    root.traverse(obj => {
      if (obj instanceof THREE.Bone) {
        this.bones.set(obj.name, obj);
        this.rest.push({ bone: obj, position: obj.position.clone(), rotation: obj.quaternion.clone() });
      }
    });
    root.updateMatrixWorld(true);
    for (const side of ["L", "R"]) {
      this.addChain([`UpperArm_${side}`, `Forearm_${side}`, `Hand_${side}`, `HandEnd_${side}`]);
      this.addChain([`Thigh_${side}`, `Shin_${side}`, `Foot_${side}`, `ToeEnd_${side}`]);
    }
  }

  private addChain(names: string[]): void {
    const bones = names.map(name => this.bones.get(name));
    if (bones.some(bone => !bone)) return;
    // All members were checked above; filter provides a typed non-null array.
    const chainBones = bones.filter((bone): bone is THREE.Bone => Boolean(bone));
    const targets = chainBones.map(bone => bone.getWorldPosition(new THREE.Vector3()));
    this.chains.push({
      bones: chainBones, targets,
      rotations: chainBones.map(bone => bone.getWorldQuaternion(new THREE.Quaternion())),
      solver: new VerletChain(targets, {
        ...DEFAULT_VERLET_CONFIG, gravity: [0, -1.5, 0], damping: .78,
        attachmentStiffness: .9, structuralStiffness: 1, maxStretch: 1,
        constraintIterations: 5,
      }),
    });
  }

  private rotate(name: string, axis: THREE.Vector3, angle: number): void {
    const bone = this.bones.get(name);
    if (!bone || !Number.isFinite(angle)) return;
    if (bone.parent) bone.parent.getWorldQuaternion(this.parentRotation);
    else this.parentRotation.identity();
    this.localAxis.copy(axis).applyQuaternion(this.parentRotation.invert());
    this.deltaRotation.setFromAxisAngle(this.localAxis, angle);
    bone.quaternion.premultiply(this.deltaRotation);
    bone.updateMatrixWorld(true);
  }

  tick(delta: number, signals: SammySignals): void {
    const dt = Number.isFinite(delta) ? THREE.MathUtils.clamp(delta, 0, .05) : 0;
    for (const rest of this.rest) {
      rest.bone.position.copy(rest.position);
      rest.bone.quaternion.copy(rest.rotation);
    }
    this.root.updateMatrixWorld(true);
    if (signals.bindPose) { this.amplitude = 0; return; }
    if (signals.animate) this.time += dt;
    const amp = Number.isFinite(signals.audioAmplitude) ? THREE.MathUtils.clamp(signals.audioAmplitude, 0, 1) : 0;
    this.amplitude += (amp - this.amplitude) * (1 - Math.exp(-dt / (amp > this.amplitude ? .035 : .075)));
    const speech = THREE.MathUtils.clamp(this.amplitude * 2.5, 0, 1);
    const t = this.time;
    const energy = signals.animate ? 1 : 0;
    this.rotate("Spine", this.axisZ, Math.sin(t * .85) * .025 * energy);
    this.rotate("Head", this.axisY, Math.sin(t * .67) * .12 * energy);
    this.rotate("Head", this.axisX, (.025 + Math.sin(t * 1.8) * .045 * speech) * energy);
    this.rotate("Head", this.axisZ, -.045 + Math.sin(t * .91) * .025 * energy);
    // Front is +Z after glTF conversion; positive world X lowers the mouth.
    this.rotate("Jaw", this.axisX, speech * .43);
    const expression = Number.isFinite(signals.expression) ? THREE.MathUtils.clamp(signals.expression, -1, 1) : 0;
    this.rotate("Brow_L", this.axisZ, -.10 - expression * .18 - speech * .045);
    this.rotate("Brow_R", this.axisZ, .10 - expression * .12 + speech * .035);
    // Deterministic short blink; transparent lids rotate with their own bones.
    const blinkPhase = t % 4.7;
    const blink = signals.animate && blinkPhase > 4.48 ? Math.sin((blinkPhase - 4.48) / .22 * Math.PI) : 0;
    this.rotate("Lid_L", this.axisX, blink * .85);
    this.rotate("Lid_R", this.axisX, blink * .85);
    this.rotate("UpperArm_L", this.axisZ, -.52 + Math.sin(t * 1.2) * .07 * speech * energy);
    this.rotate("UpperArm_R", this.axisZ, .52 + Math.sin(t * 1.1) * .055 * speech * energy);
    this.rotate("Forearm_L", this.axisX, -.07 - speech * .12);
    this.rotate("Forearm_R", this.axisX, -.09 - speech * .08);
    this.rotate("Tie", this.axisX, Math.sin(t * 1.8) * .018 * energy);
    this.root.updateMatrixWorld(true);
    if (!signals.secondaryMotion || !signals.animate || dt <= 0) return;
    for (const chain of this.chains) {
      for (let i = 0; i < chain.bones.length; i++) {
        chain.bones[i].getWorldPosition(chain.targets[i]);
        chain.bones[i].getWorldQuaternion(chain.rotations[i]);
      }
      chain.solver.pinRoot(chain.targets[0]);
      chain.solver.step(dt, chain.targets);
      for (let i = 0; i < chain.bones.length - 1; i++) {
        this.restDirection.copy(chain.targets[i + 1]).sub(chain.targets[i]).normalize();
        this.simDirection.copy(chain.solver.positions[i + 1]).sub(chain.solver.positions[i]).normalize();
        if (this.restDirection.lengthSq() < .1 || this.simDirection.lengthSq() < .1) continue;
        this.deltaRotation.setFromUnitVectors(this.restDirection, this.simDirection);
        this.desiredRotation.copy(this.deltaRotation).multiply(chain.rotations[i]);
        const bone = chain.bones[i];
        if (bone.parent) bone.parent.getWorldQuaternion(this.parentRotation);
        else this.parentRotation.identity();
        bone.quaternion.copy(this.parentRotation.invert()).multiply(this.desiredRotation);
        bone.updateMatrixWorld(true);
      }
    }
  }
}
