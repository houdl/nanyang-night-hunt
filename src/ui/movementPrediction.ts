import { ARENA_RADIUS, previewMovement, type Battle, type BattleInput } from '../game/combat.ts'
import { boundByThread } from '../game/haunt.ts'

type Direction = {x:number,z:number}
type Command = Direction & {seq:number,at:number,dodge:boolean}
const horizon = 500 // 和服务器松手保护相同，长时间收不到回执时不能无限跑远。
const stepMs = 1000/60
function canMove(s:Battle) {
  const p=s.player
  return s.status==='playing' && p.hp>0 && !boundByThread(s,p) &&
    (p.action==='idle' || p.action==='run' || p.action==='attack' || p.action==='dodge')
}

export function movementPrediction() {
  const queue:Command[]=[]
  let base:Battle|undefined, drawn:Direction|undefined
  let held:Command|undefined
  let ack=-1, changed=false, lastFrame=0, offsetX=0, offsetZ=0

  function reset() {
    queue.length=0
    held=undefined
    base=drawn=undefined
    ack=-1
    lastFrame=offsetX=offsetZ=0
    changed=false
  }

  function sent(seq:number,input:BattleInput,now:number) {
    if(!base || seq<=(queue.at(-1)?.seq ?? ack))return
    // 备战时房间尚未推进，空输入没有回执，不能把第一步挤出预测窗口。
    if(!held && !queue.length && base.player.action==='idle' && !input.x && !input.z && !input.dodge)return
    // 保留最早一段历史。极端卡顿时等回执前移再恢复，不按不断增长的队列推算。
    if(queue.length>=48)return
    queue.push({seq,at:now,x:input.x,z:input.z,dodge:input.dodge})
  }

  function receive(state:Battle,confirmed:number|undefined,now:number) {
    // 老服务器没有回执时沿用原来的快照插值。
    if(confirmed===undefined || !canMove(state))return reset()
    if(base && (state.time<base.time || confirmed<ack || now<lastFrame ||
      !!state.alley!==!!base.alley || !!state.stilts!==!!base.stilts || !!state.lake!==!!base.lake))reset()
    ack=confirmed
    let consumed:Command|undefined
    while(queue.length && queue[0].seq<=confirmed)consumed=queue.shift()
    // 在低延迟局域网，回执可能比下一次输入采样更早。仅延续已按住的方向，
    // 不重复已确认的闪避，避免每收到一包就原地停一帧。
    if(consumed) {
      held={...consumed,at:Math.min(now,consumed.at+stepMs),dodge:false}
    } else if(held && base) {
      held.at+=Math.max(0,state.time-base.time)*1000
    }
    if(state.player.action==='idle' && !queue.length)held=undefined
    base=state
    changed=true
  }

  // 每次从原始快照出发，只回放尚未确认的方向和闪避，绝不重跑攻击、伤害或 AI。
  function replay(s:Battle,now:number,slow:boolean) {
    const p={...s.player}
    const start=held ?? queue[0]
    if(!start)return p
    const until=Math.min(now,start.at+horizon)
    for(let i=held ? -1 : 0;i<queue.length;i++){
      const command=i<0 ? held! : queue[i]
      if(command.at>until)break
      let ms=Math.max(0,Math.min(until,queue[i+1]?.at ?? until)-command.at)*(slow ? .28 : 1)
      let dodge=command.dodge
      do {
        const dt=Math.min(stepMs,ms)
        previewMovement(s,p,command,dodge,dt/1000)
        dodge=false
        ms-=dt
      } while(ms>1e-6)
    }
    return p
  }

  function visual(frame:Battle,direction:Direction,now:number,slow=false):Battle {
    if(!base || frame.status!=='playing' || !frame.player.hp)return frame
    if(!drawn && !held && !queue.length && base.player.action!=='dodge')return frame
    const p=replay(base,now,slow)
    // 新快照带来的位置偏差在接下来几帧消化，正常走位和反向本身不经过低通滤波。
    if(changed && drawn && now>=lastFrame && now-lastFrame<200) {
      const prior=replay(base,lastFrame,slow)
      offsetX=drawn.x-prior.x
      offsetZ=drawn.z-prior.z
      if(Math.hypot(offsetX,offsetZ)>3.5)offsetX=offsetZ=0
    }
    changed=false
    const decay=Math.exp(-Math.max(0,now-lastFrame)/65)
    offsetX*=decay
    offsetZ*=decay
    if(Math.abs(offsetX)+Math.abs(offsetZ)<.003)offsetX=offsetZ=0
    const scale=Math.max(1,Math.hypot(p.x+offsetX,p.z+offsetZ)/ARENA_RADIUS)
    p.x=(p.x+offsetX)/scale
    p.z=(p.z+offsetZ)/scale
    drawn=p
    lastFrame=now
    if(p.action==='idle'||p.action==='run') {
      const moving=(direction.x || direction.z) && (!queue.length || now-queue[0].at<horizon)
      p.action=moving?'run':'idle'
      if(moving)p.yaw=Math.atan2(direction.x,direction.z)
    }
    // 只覆盖本人的画面字段。冷却、生命、能量、攻击进度和所有其他实体保留原值。
    const player={...frame.player,x:p.x,z:p.z,yaw:p.yaw,action:p.action}
    if(p.action==='dodge')player.progress=p.progress
    return {...frame,player}
  }
  return {sent,receive,visual,reset}
}
