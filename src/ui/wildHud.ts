import type { Battle } from '../game/combat.ts'
import { GROVE, groveSafe, nearestSpirit } from '../game/grove.ts'
import { RIDGE } from '../game/ridge.ts'

export function wildIntent(s:Battle) {
  const {grove:g,ridge:r,boss:b}=s
  if(!b.hp)return ''
  const left=' · '+Math.max(.1,b.duration*(1-b.progress)).toFixed(1)+' 秒'
  if(g) {
    const name={chant:'三影吟唱',gather:g.broken?'吟唱已断 · 集合':'吟唱完成 · 避开红心',
      burst:'幻影爆发',exposed:'真身失衡',recover:'移形换位'}
    return (g.phase==='chant' && g.shifted?'变阵 · ': '')+name[g.phase]+left
  }
  if(r) {
    const count='第'+'一二三'[r.strike-1]+'扑'
    const target=b.targetSeat?'队友':'你'
    if(r.phase==='windup')return count+' · '+(b.progress<RIDGE.lockAt?r.intercept?'预判':'追踪':'锁定')+target+left
    if(r.phase==='pounce')return count+' · 猛扑'
    if(r.phase==='exposed')return (r.pillar===null?'藤网截停':'撞柱失衡')+left
    return (r.phase==='transform'?'月下化形':'收招')+left
  }
  return ''
}

export function wildHint(s:Battle,hold:string,dodge:string,attack:string,notice:string) {
  const {grove:g,ridge:r,boss:b,player:p}=s
  if(s.status!=='playing')return ''
  if(!p.hp)return '已倒地，观战队友'
  if(g) {
    if(g.phase==='chant') {
      const near=nearestSpirit(g,p)
      if(notice.includes('幻影'))return notice
      return Math.hypot(near.x-p.x,near.z-p.z)<=GROVE.reach?
        hold+'辨真身，打断吟唱':'找逆风蕉叶，靠近后'+hold
    }
    if(g.phase==='gather') {
      if(!groveSafe(g,p))return g.broken?'快回到真身旁的安全圈':'走进亮环，避开红色圆心'
      return g.broken?'集合成功，留在圈内继续攻击':'守在亮环内，等幻影爆发'
    }
    if(g.phase==='burst')return g.broken?'幻影已散，准备进攻':'避开红圈，准备再辨真身'
    if(g.phase==='recover')return '真身即将换位，留意蕉叶'
  }
  if(r) {
    if(r.phase==='transform')return '侧闪前两扑，第三扑引向石柱'
    if(r.phase==='windup' || r.phase==='pounce') {
      if(b.targetSeat)return '队友引敌，避开爪痕'
      if(b.progress>=RIDGE.lockAt || r.phase==='pounce')return '方向已锁定，'+dodge
      if(r.strike===3)return r.pillar===null?'站到虎人与石柱之间':'已对准石柱，等锁定再闪'
      if(r.intercept)return '它在封你的惯用侧，等锁定后反向闪'
      return '等爪痕锁定，再'+dodge
    }
    if(r.phase==='recover' && r.strike===2)return b.targetSeat?'让队友引虎撞柱':'准备引扑，背靠石柱'
  }
  return b.action==='stunned'?'趁失衡，'+hold:notice || attack
}

export function wildStrategy(s:Battle) {
  const {grove:g,ridge:r,boss:b}=s
  if(!g && !r)return
  if(!b.hp)return {status:'已击败',note:g?'林风渐息':'山径重归宁静'}
  if(b.action==='stunned')return {status:'失衡',note:'破绽期间受到额外伤害'}
  if(g)return {status:'第 '+g.cycle+' 轮',note:g.phase==='chant'?'花瓣引向幻影 · 蕉叶逆风':
    g.phase==='recover'?'真身即将换位':g.broken?'真身旁可躲避爆发':'真身脚下也有危险'}
  if(r)return {status:'第 '+r.cycle+' 轮',note:r.strike===3?'裂石猛扑 · 撞柱后失衡':'连环扑击 · 第三扑可撞柱'}
}
