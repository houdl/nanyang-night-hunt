import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

const { sin, cos, PI } = Math
const smooth = T.MathUtils.smoothstep

// 静止姿势的坐标就是蒙皮的绑定空间。关节、布料和武器都随同一个根骨移动。
export function makeBones(model, anchors) {
  const bones = {}
  for (const [name, [parent, x, y, z]] of Object.entries(anchors)) {
    const bone = new T.Bone()
    bone.name = name
    bone.position.set(x, y, z)
    if (parent) {
      const [, px, py, pz] = anchors[parent]
      bone.position.x -= px
      bone.position.y -= py
      bone.position.z -= pz
    }
    const parentBone = bones[parent] ?? model
    parentBone.add(bone)
    bones[name] = bone
  }
  return bones
}

function bakePart(part) {
  part.updateMatrix()
  const geo = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry
  const colors = new Float32Array(geo.attributes.position.count * 3)
  for (let i = 0; i < colors.length; i += 3) part.material.color.toArray(colors, i)
  geo.setAttribute('color', new T.BufferAttribute(colors, 3))
  geo.deleteAttribute('uv')
  return geo.applyMatrix4(part.matrix)
}

// 紧贴关节的衣料同时受相邻两骨驱动。腰布随髋部转动，剑、靴、脸和硬质金饰不拉伸。
function dress(geo, part, bones, anchors) {
  const joint = part.name
  const [parentName, , y] = anchors?.[joint] ?? []
  const id = bones.indexOf(joint)
  const parent = parentName ? bones.indexOf(parentName) : id
  const pos = geo.attributes.position
  const indices = new Uint16Array(pos.count * 4)
  const weights = new Float32Array(pos.count * 4)
  const blend = anchors && !part.userData.rigid
  const body = blend && joint === 'body'
  const soft = blend && !part.material.metalness && /^(arm|elbow|thigh|shin)/.test(joint)
  for (let i = 0; i < pos.count; i++) {
    let mix = 0
    if (body) mix = 1 - smooth(pos.getY(i) - y, -.24, .12)
    else if (soft) mix = .38 * smooth(pos.getY(i) - y, -.12, .09)
    indices[4*i] = id
    indices[4*i+1] = parent
    weights[4*i] = 1 - mix
    weights[4*i+1] = mix
  }
  geo.setAttribute('skinIndex', new T.BufferAttribute(indices, 4))
  geo.setAttribute('skinWeight', new T.BufferAttribute(weights, 4))
}

// 两片折角尾巾，共用衣服材质。每片有五根连续的骨骼，沿长边逐行混合权重。
const links = 5
const tails = ['ribbon', 'tassel']
function tailPoint(name, t) {
  const long = name === 'ribbon'
  return [ .24 + (long ? .44 : -.22)*t, 3.17 - (long ? 1.47 : 1.01)*t,
    -.44 - (long ? .31 : .21)*t - .116*sin(PI*t) ]
}

export function ribbonAnchors(anchors) {
  const all = { ...anchors }
  for (const name of tails) {
    for (let i = 0; i < links; i++) {
      all[name+i] = [i ? name+(i-1) : 'head', ...tailPoint(name, i/links)]
    }
  }
  return all
}

function makeRibbon(name, bones, cloth) {
  const pos = [], colors = [], indices = [], weights = []
  const fold = new T.Color(cloth).multiplyScalar(.58)
  const bright = new T.Color(cloth).multiplyScalar(1.22)
  const trim = new T.Color('#ffd173')
  const halfWidth = name === 'ribbon' ? .112 : .076
  function vertex(t, side, color) {
    const [x,y,z] = tailPoint(name, t)
    const dx = halfWidth * side * (.74 + .26*t)
    pos.push(x+dx, y+dx*.27+Math.abs(dx)*.89*smooth(t,.88,1), z+Math.abs(dx)*.27)
    colors.push(color.r, color.g, color.b)
    const id = Math.min(links-2, Math.floor(t*links))
    const blend = Math.min(1, t*links-id)
    indices.push(bones.indexOf(name+id), bones.indexOf(name+(id+1)), 0, 0)
    weights.push(1-blend, blend, 0, 0)
  }
  const rows = 20
  for (let i = 0; i < rows; i++) {
    for (const side of [-1, 1]) {
      const color = i === 15 || i === 17 ? trim : side < 0 ? fold : bright
      const a = i/rows, b = (i+1)/rows
      // 折痕两侧及反面的三角形一起合批，避免整套服装开启双面绘制。
      for (const edge of [0, side]) {
        const other = side-edge
        vertex(a, edge, color); vertex(b, edge, color); vertex(a, other, color)
        vertex(a, other, color); vertex(b, edge, color); vertex(b, other, color)
      }
    }
  }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  geo.setAttribute('skinIndex', new T.Uint16BufferAttribute(indices, 4))
  geo.setAttribute('skinWeight', new T.Float32BufferAttribute(weights, 4))
  geo.computeVertexNormals()
  return geo
}

// 省略 joints 生成静态模型。只提供 joints 时按关节刚性绑定，另给 anchors 时才混合衣料权重。
export function assembleOutfit(model, parts, { joints, anchors, cloth } = {}) {
  const bones = joints && Object.keys(joints)
  const batches = new Map()
  for (const part of parts) {
    const mat = part.material
    const kind = mat.name || (mat.emissive.getHex() ? 'gem' : mat.metalness ? 'metal' : 'cloth')
    if (!batches.has(kind)) {
      const material = mat.clone()
      material.color.setHex(0xffffff)
      material.vertexColors = true
      batches.set(kind, { material, pieces: [] })
    }
    const geo = bakePart(part)
    if (bones) dress(geo, part, bones, anchors)
    batches.get(kind).pieces.push(geo)
  }
  if (joints?.ribbon0) {
    for (const name of tails) batches.get('cloth').pieces.push(makeRibbon(name, bones, cloth))
  }
  model.updateMatrixWorld(true)
  const skeleton = joints && new T.Skeleton(Object.values(joints))
  const Mesh = skeleton ? T.SkinnedMesh : T.Mesh
  for (const [name, { material, pieces }] of batches) {
    const mesh = new Mesh(mergeGeometries(pieces), material)
    mesh.name = name
    if (skeleton) {
      mesh.bind(skeleton, model.matrixWorld)
      // 避免以静止状态的包围球裁掉翻滚或冲刺中的手脚。
      mesh.frustumCulled = false
    }
    model.add(mesh)
    pieces.forEach(g => g.dispose())
  }
  return model
}

export function waveRibbons(j, { action, progress: t, combo }, time, fall) {
  const sprint = action === 'run' || action === 'dash'
  const slash = action === 'attack' || action === 'counter' || action === 'draw'
  const power = sprint ? 1 : action === 'dodge' ? .15 : 0
  for (const name of tails) {
    const long = name === 'ribbon'
    for (let i = 0; i < links; i++) {
      const phase = time*(sprint ? 10 : 4.1) - i*.81 + (long ? 0 : 1)
      const lag = t - i*.042
      const trail = slash ? sin(PI*smooth(lag,.16,.76)) * (combo === 2 ? 1 : -1) : 0
      const hit = action === 'hurt' ? sin(PI*smooth(lag,0,.81)) : 0
      const lift = i ? -.033*power : .89*power
      j[name+i].rotation.set(
        (lift + .17*hit + (.035 + .1*power)*sin(phase))*(1-fall) - .095*fall,
        .1*cos(phase)*(1-fall),
        (.061*cos(phase*.73) + .26*trail)*(1-fall),
      )
    }
  }
}
