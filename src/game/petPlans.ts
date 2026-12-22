import type { Profession } from './character'

export const petNames:Record<Profession,string>={pendekar:'赤焰',bomoh:'星翎',ranger:'翠哨',healer:'花露'}
export const petSpecies:Record<Profession,string>={pendekar:'马来虎',bomoh:'月蛾',ranger:'犀鸟',healer:'马来貘'}

// 以原始房间席位决定同职业搭档的灵宠，两侧镜头、重连和换关得到相同结果。
const alternate:Record<Profession,Profession>={pendekar:'ranger',ranger:'pendekar',healer:'bomoh',bomoh:'healer'}
export function petFor(job:Profession,ally?:Profession,seat=0):Profession {
  return seat===1 && job===ally ? alternate[job] : job
}

// 客户端与服务端共享有限的战术选项。模型只能选一条，不能向游戏发送指令或自由文本。
export const situations = {
  engage:'刚接战，双方生命充足',
  hurt:'主人生命低于四成',
  ward:'小鬼开盾，能挡住远程弹体，地面法术可穿透',
  parry:'小鬼正在蓄力扑击，剑客能在受击前使用回锋反击',
  rage:'敌人生命低于三成，进入狂暴',
} as const
export type Situation=keyof typeof situations
export type Encounter={stage:1|2|3|4, job:Profession, situation:Situation}

// 剑客单独出战时无法触发远射盾，改学如何应对扑击。
export function lessonsFor(job:Profession):Encounter[] {
  const first:Situation[]=['engage',job==='pendekar'?'parry':'ward','hurt','rage']
  const second:Situation[]=['engage','hurt','rage']
  return [...first.map(situation=>({stage:1 as const,job,situation})),
    ...second.map(situation=>({stage:2 as const,job,situation})),
    ...second.map(situation=>({stage:3 as const,job,situation})),
    ...second.map(situation=>({stage:4 as const,job,situation}))]
}

const moves={
  pendekar:{attack:'贴近打出第三刀',control:'留回锋挡扑击',survive:'先退开，等反击窗口',ward:'贴身连斩穿盾',
    slide:'等滑倒再踏影追击',escape:'回锋留给回滑',finish:'趁滑倒贴身连斩'},
  bomoh:{attack:'站稳蓄力打出第三符',control:'先缚阵再引雷',survive:'拉开距离，等缚阵',ward:'用地面法阵绕过盾',
    slide:'等滑倒再落雷',escape:'拉开后用缚阵拖慢它',finish:'趁滑倒蓄力打第三符'},
  ranger:{attack:'第三箭上毒，标记集火',control:'留藤网截住突进',survive:'换方向，再放藤网',ward:'停射，留网等扑击',
    slide:'在滑行路线上撒网',escape:'后撤撒网拦回滑',finish:'滑倒时标记弱点再集火'},
  healer:{attack:'毒雾封住敌人脚下',control:'留叶盾防突袭',survive:'退到安全处再回春',ward:'趁开盾为自己补血',
    slide:'滑行前用叶盾挡伤害',escape:'离开滑道再放回春雾',finish:'趁滑倒用毒雾封路'},
} as const
export function tactics({stage,job,situation}:Encounter) {
  const kit=moves[job]
  if(stage===4) {
    switch(situation) {
      case 'engage': return ['跟我找浪墙的缺口','集中攻击发光的龙鳞','巨龙收招时集火龙首']
      case 'hurt': return ['先避开龙息再回头','逆着水流冲出漩涡','看倒影，贴近真龙出招']
      case 'rage': return ['继续攻击，也能合击收尾','狂暴后向湖心靠拢','攻击龙珠打断灭世']
    }
  }
  if(stage===3) {
    switch(situation) {
      case 'engage': return ['带月印就引开飞头','血丝收紧后，普攻两次斩断','鬼火追来，引它撞向躯体']
      case 'hurt': return ['入夜快回灯光里','被寄生就连闪两次','被凝视时背向飞头跑']
      case 'rage': return ['血祭时用普攻打断回血','躲开行尸，别被夹击','点灯后回到躯体旁反击']
    }
  }
  if(stage===2) {
    switch(situation) {
      case 'engage': return [kit.slide,'引它滑过巷心沙地','红线锁定后再侧移']
      case 'hurt': return [kit.escape,'先躲回滑，再找机会反击','退到沙地另一侧']
      case 'rage': return [kit.finish,'留闪避应对第二段滑行','狂暴滑行更快，提前铺沙']
    }
  }
  switch(situation) {
    case 'parry': return ['临近命中再用回锋','侧闪后追上连斩','避开扑击，再用踏影']
    case 'ward': return [kit.ward,'趁开盾调整站位','贴近到 2.45 米内穿盾']
    case 'hurt': return [kit.survive,'保留闪避躲下一击','先脱离红圈再出招']
    case 'rage': return ['狂暴了，先留闪避','等扑空后再抢攻','追击加速，小心反扑']
    case 'engage': return [kit.attack,kit.control,'绕圈时记得变向']
  }
}
