// Agrega esqueleto a los robots de assets/ (se ejecuta una sola vez por modelo).
// Uso: npm i @gltf-transform/core @gltf-transform/extensions && node rig-robots.mjs entrada.glb salida.glb home|away
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';

const [, , input, output, kind] = process.argv;
const clamp = (v) => Math.max(0, Math.min(1, v));
const smooth = (v, mid, band) => clamp((v - mid) / band + 0.5);

// Articulaciones en metros del modelo: x (lado), y (altura), z (frente)
const RIGS = {
  home: {
    head: [0, 0.885, 0], arm: [0.25, 0.71, 0.005], fore: [0.3, 0.465, 0.02],
    leg: [0.11, 0.43, 0.05], shin: [0.15, 0.315, 0.05],
    headBand: 0.02,
    isArm: (x, y) => y > 0.255 && x > (y < 0.35 ? 0.228 : 0.212),
    isLeg: (x, y) => y < 0.445 && x > 0.03
  },
  away: {
    head: [0, 0.465, 0], arm: [0.125, 0.4, 0.0], fore: [0.18, 0.24, 0.0],
    leg: [0.07, 0.165, 0.03], shin: [0.072, 0.085, 0.03],
    headBand: 0.02,
    isArm: (x, y) => y < 0.425 && y > 0.06 && x > 0.115 + (0.42 - y) * 0.15,
    isLeg: (x, y) => y < 0.15 && x < 0.15
  }
};
const rig = RIGS[kind];
const NAMES = ['hips', 'head', 'armL', 'foreL', 'armR', 'foreR', 'legL', 'shinL', 'legR', 'shinR'];

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(input);
const root = doc.getRoot();
if (root.listSkins().length) throw new Error('El modelo ya tiene esqueleto');
const node = root.listNodes().find((n) => n.getMesh());
const prim = node.getMesh().listPrimitives()[0];
const buffer = root.listBuffers()[0];

// Endereza el modelo (venía girado 90 grados) para trabajar con Y hacia arriba
for (const name of ['POSITION', 'NORMAL', 'TANGENT']) {
  const acc = prim.getAttribute(name);
  if (!acc) continue;
  const a = new Float32Array(acc.getArray());
  const s = acc.getElementSize();
  for (let i = 0; i < a.length; i += s) {
    const y = a[i + 1];
    a[i + 1] = -a[i + 2];
    a[i + 2] = y;
  }
  acc.setArray(a);
}
node.setRotation([0, 0, 0, 1]);

const pos = prim.getAttribute('POSITION').getArray();
const count = pos.length / 3;
const joints = new Uint8Array(count * 4);
const weights = new Float32Array(count * 4);
for (let i = 0; i < count; i++) {
  const sx = pos[i * 3];
  const x = Math.abs(sx);
  const y = pos[i * 3 + 1];
  const left = sx > 0;
  let a = 0;
  let b = 0;
  let w = 0; // peso de b
  if (rig.isArm(x, y)) {
    a = left ? 2 : 4;
    b = a + 1;
    w = 1 - smooth(y, rig.fore[1], 0.03);
  } else if (rig.isLeg(x, y)) {
    a = left ? 6 : 8;
    b = a + 1;
    w = 1 - smooth(y, rig.shin[1], 0.03);
  } else {
    b = 1;
    w = smooth(y, rig.head[1], rig.headBand);
  }
  joints.set([a, b, 0, 0], i * 4);
  weights.set([1 - w, w, 0, 0], i * 4);
}
const acc = (type, array) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);
prim.setAttribute('JOINTS_0', acc('VEC4', joints)).setAttribute('WEIGHTS_0', acc('VEC4', weights));

const mirror = ([x, y, z]) => [-x, y, z];
const world = {
  hips: [0, 0, 0], head: rig.head,
  armL: rig.arm, foreL: rig.fore, armR: mirror(rig.arm), foreR: mirror(rig.fore),
  legL: rig.leg, shinL: rig.shin, legR: mirror(rig.leg), shinR: mirror(rig.shin)
};
const parentOf = { head: 'hips', armL: 'hips', armR: 'hips', legL: 'hips', legR: 'hips', foreL: 'armL', foreR: 'armR', shinL: 'legL', shinR: 'legR' };
const bones = {};
const inverse = new Float32Array(NAMES.length * 16);
NAMES.forEach((n, i) => {
  const w = world[n];
  const p = parentOf[n] ? world[parentOf[n]] : [0, 0, 0];
  bones[n] = doc.createNode(`bone_${n}`).setTranslation(w.map((v, k) => v - p[k]));
  if (parentOf[n]) bones[parentOf[n]].addChild(bones[n]);
  inverse.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -w[0], -w[1], -w[2], 1], i * 16);
});
const skin = doc.createSkin('robot').setSkeleton(bones.hips).setInverseBindMatrices(acc('MAT4', inverse));
NAMES.forEach((n) => skin.addJoint(bones[n]));
node.setSkin(skin);
root.listScenes()[0].addChild(bones.hips);

await io.write(output, doc);
console.log(output, 'listo:', count, 'vértices,', NAMES.length, 'huesos');
