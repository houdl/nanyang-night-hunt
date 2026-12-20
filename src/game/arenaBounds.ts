export const ARENA_RADIUS=11

// 沿单位方向截到圆形场地边界。滑行和潮息的判定与预警须在同一点结束。
export function distanceToEdge(p:{x:number,z:number},dx:number,dz:number) {
  const dot=p.x*dx+p.z*dz
  return Math.max(0,Math.sqrt(Math.max(0,dot*dot+ARENA_RADIUS**2-p.x*p.x-p.z*p.z))-dot)
}
