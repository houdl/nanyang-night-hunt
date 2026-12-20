// stage 只对应已接入战斗与战绩的关卡。island 依次是海图中心 x、z 和两个半径。
export const nightRoute = [
  {
    stage:1, landmark:'market', island:[-4.65,2.8,2.5,1.95],
    name:'村口夜市', boss:'小鬼', english:'Toyol', slots:'独行 · 可双人协战',
    brief:'单人迎战一只小鬼，双人迎战金瞳与紫瞳。',
  },
  {
    stage:2, landmark:'alley', island:[1.65,2.4,2.65,2.08],
    name:'雨后巷道', boss:'油鬼仔', english:'Orang Minyak', slots:'双人 · 可带 AI 伙伴',
    brief:'靠近金色绳索，',
  },
  {
    stage:3, landmark:'stilts', island:[4.65,-2.25,2.4,1.92],
    name:'高脚屋', boss:'飞头降', english:'Penanggal', slots:'双人 · 可带 AI 伙伴',
    brief:'带月印的人沿栈桥引开飞头，搭档靠近躯体旁的引魂灯，',
  },
  {
    stage:null, landmark:'lake', island:[-2.6,-2.55,3.2,2.38],
    name:'珍尼湖', boss:'珍尼湖巨龙', english:'Naga Tasik Chini', slots:'双人猎龙',
    brief:'看湖面涟漪，登上安全石台躲避浪潮。两人各击碎一枚发光鳞片，护盾破裂时集火龙首。',
  },
] as const
