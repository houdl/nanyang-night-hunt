// stage 对应战斗与战绩的关卡。island 依次是海图中心 x、z 和两个半径。
export const nightRoute = [
  {
    stage:1, landmark:'market', island:[-4.65,2.8,2.5,1.95],
    name:'村口夜市', boss:'小鬼', english:'Toyol', slots:'独行 / 携 AI 队友',
    brief:'独行迎战一只小鬼，携 AI 队友迎战金瞳与紫瞳。',
  },
  {
    stage:2, landmark:'alley', island:[1.65,2.4,2.65,2.08],
    name:'雨后巷道', boss:'油鬼仔', english:'Orang Minyak', slots:'独行 / 携 AI 队友',
    brief:'靠近金色绳索，',
  },
  {
    stage:3, landmark:'stilts', island:[4.65,-2.25,2.4,1.92],
    name:'高脚屋', boss:'飞头降', english:'Penanggal', slots:'独行 / 携 AI 队友',
    brief:'沿栈桥将飞头引离躯体，独行时折返灯旁，有搭档时分工，',
  },
  {
    stage:4, landmark:'lake', island:[-2.6,-2.55,3.2,2.38],
    name:'珍尼湖', boss:'珍尼湖巨龙', english:'Naga Tasik Chini', slots:'独行 / 携 AI 队友',
    brief:'穿过浪墙缺口，击碎发光龙鳞。',
  },
] as const
