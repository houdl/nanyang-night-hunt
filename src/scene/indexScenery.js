import { BufferAttribute } from 'three'

// 四关街景已合并成单批三角形。相邻面常复用带烘焙颜色的顶点，保留原始绘制顺序，
// 仅在上传前压缩一次。位置相同但颜色不同的墙角、木板接缝必须各自保留。
export function indexScenery(geometry) {
  const {position,color}=geometry.attributes
  if(geometry.index || Object.keys(geometry.attributes).length!==2 ||
    position?.itemSize!==3 || color?.itemSize!==3 ||
    !(position.array instanceof Float32Array) || !(color.array instanceof Float32Array))return
  const bits=a=>new Uint32Array(a.buffer,a.byteOffset,a.length)
  const p=bits(position.array),c=bits(color.array)
  const index=new Uint32Array(position.count)
  // 小表只用于寻找候选，冲突时复核全部六个分量的原始位，绝不近似合并。
  const last=new Int32Array(2048).fill(-1)
  let used=0
  for(let i=0;i<index.length;i++) {
    const j=i*3
    const hash=Math.imul(p[j],73856093)^Math.imul(p[j+1],19349663)^
      Math.imul(p[j+2],83492791)^Math.imul(c[j],2654435761)
    const slot=(hash^(hash>>>16))&(last.length-1)
    const k=last[slot]
    if(k>=0 && p[k]===p[j] && p[k+1]===p[j+1] && p[k+2]===p[j+2] &&
        c[k]===c[j] && c[k+1]===c[j+1] && c[k+2]===c[j+2]) {
      index[i]=k/3
      continue
    }
    const dest=used*3
    p[dest]=p[j];p[dest+1]=p[j+1];p[dest+2]=p[j+2]
    c[dest]=c[j];c[dest+1]=c[j+1];c[dest+2]=c[j+2]
    last[slot]=dest
    index[i]=used++
  }
  geometry.setAttribute('position',new BufferAttribute(position.array.slice(0,used*3),3))
  geometry.setAttribute('color',new BufferAttribute(color.array.slice(0,used*3),3))
  geometry.setIndex(new BufferAttribute(used<=65535?new Uint16Array(index):index,1))
}
