export const ARENA_RADIUS=11

// 沿单位方向截到圆形场地边界。滑行和潮息的判定与预警须在同一点结束。
export function distanceToEdge(p:{x:number,z:number},dx:number,dz:number) {
  const dot=p.x*dx+p.z*dz
  return Math.max(0,Math.sqrt(Math.max(0,dot*dot+ARENA_RADIUS**2-p.x*p.x-p.z*p.z))-dot)
}

type Point={x:number,z:number}
// 线段首次进入圆的比例。滑行每步都扫过整段距离，也用于伙伴判断预警线。
export function crossing(from: Point, toX: number, toZ: number, point: Point, radius: number) {
  const x = from.x - point.x, z = from.z - point.z
  const outside = x*x + z*z - radius*radius
  if (outside <= 0) return 0
  const dx = toX - from.x, dz = toZ - from.z
  const ahead = -x*dx - z*dz, length2 = dx*dx + dz*dz
  const discriminant = ahead*ahead - length2*outside
  if (ahead <= 0 || discriminant < 0) return Infinity
  const fraction = (ahead - Math.sqrt(discriminant)) / length2
  return fraction <= 1 ? fraction : Infinity
}
