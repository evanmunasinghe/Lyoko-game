import * as THREE from 'three'

// ---------- Two-bone IK ----------
const _s = new THREE.Vector3(), _t = new THREE.Vector3(), _p = new THREE.Vector3(), _e = new THREE.Vector3()
const _dir = new THREE.Vector3(), _perp = new THREE.Vector3(), _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3()
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion()
const _bendQ = new THREE.Quaternion(), _xAxis = new THREE.Vector3(1, 0, 0)

/**
 * Bones hang along their local -Y and the lower joint bends about local X.
 * Points the upper bone and bends the lower one so the chain's end reaches
 * `target` (world space), with the middle joint pushed toward `pole` (world).
 * weight < 1 blends from the current (FK) rotations.
 */
export function solveIK(upper: THREE.Object3D, lower: THREE.Object3D, l1: number, l2: number, target: THREE.Vector3, pole: THREE.Vector3, weight = 1) {
  if (weight <= 0.001) return
  const parent = upper.parent!
  _s.copy(upper.position)
  _t.copy(target); parent.worldToLocal(_t)
  _p.copy(pole); parent.worldToLocal(_p)

  _dir.subVectors(_t, _s)
  const d = THREE.MathUtils.clamp(_dir.length(), 1e-4, (l1 + l2) * 0.999)
  _dir.normalize()
  // Law of cosines: angle at the root, and the bend at the middle joint.
  const a = Math.acos(THREE.MathUtils.clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1))
  const bend = Math.PI - Math.acos(THREE.MathUtils.clamp((l1 * l1 + l2 * l2 - d * d) / (2 * l1 * l2), -1, 1))

  _perp.subVectors(_p, _s)
  _perp.addScaledVector(_dir, -_perp.dot(_dir))
  if (_perp.lengthSq() < 1e-8) _perp.set(0, 0, 1).addScaledVector(_dir, -_dir.z)
  _perp.normalize()

  // Middle joint position, then a frame for the upper bone: -Y along the bone, +Z toward the bend.
  _e.copy(_s).addScaledVector(_dir, Math.cos(a) * l1).addScaledVector(_perp, Math.sin(a) * l1)
  _y.subVectors(_s, _e).normalize()
  _z.copy(_s).addScaledVector(_dir, d).sub(_e) // lower bone direction
  _z.addScaledVector(_y, -_z.dot(_y))
  if (_z.lengthSq() < 1e-8) _z.copy(_perp)
  _z.normalize()
  _x.crossVectors(_y, _z)
  _q.setFromRotationMatrix(_m.makeBasis(_x, _y, _z))
  _bendQ.setFromAxisAngle(_xAxis, -bend)

  if (weight >= 0.999) { upper.quaternion.copy(_q); lower.quaternion.copy(_bendQ) }
  else { upper.quaternion.slerp(_q, weight); lower.quaternion.slerp(_bendQ, weight) }
  upper.updateWorldMatrix(false, true)
}

/** Give `obj` the same world orientation as `ref` (feet flat, fists along the hilt). */
export function matchWorldRotation(obj: THREE.Object3D, ref: THREE.Object3D) {
  obj.parent!.getWorldQuaternion(_q2).invert()
  ref.getWorldQuaternion(_q)
  obj.quaternion.copy(_q2.multiply(_q))
}

