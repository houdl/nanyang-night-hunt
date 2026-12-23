// stage 对应战斗与战绩的关卡。island 依次是海图中心 x、z 和两个半径。
export const mainRoute = [
  {
    stage:1, landmark:'market', island:[-5.12,2.74,2.16,1.95],
    name:'村口夜市', boss:'小鬼', english:'Toyol', slots:'独行 / 携 AI 队友',
    brief:'独行迎战一只小鬼，携 AI 队友迎战金瞳与紫瞳。',
  },
  {
    stage:2, landmark:'alley', island:[-.18,2.15,2.16,2.05],
    name:'雨后巷道', boss:'油鬼仔', english:'Orang Minyak', slots:'独行 / 携 AI 队友',
    brief:'靠近金色绳索，',
  },
  {
    stage:3, landmark:'stilts', island:[.24,-2.48,2.03,1.85],
    name:'高脚屋', boss:'飞头降', english:'Penanggal', slots:'独行 / 携 AI 队友',
    brief:'沿栈桥将飞头引离躯体，独行时折返灯旁，有搭档时分工，',
  },
  {
    stage:4, landmark:'lake', island:[-5.03,-2.18,2.27,2.15],
    name:'珍尼湖', boss:'珍尼湖巨龙', english:'Naga Tasik Chini', slots:'独行 / 携 AI 队友',
    brief:'穿过浪墙缺口，击碎发光龙鳞。',
  },
] as const

// 番外可从地图直达，不接入主线航路。编号只用于查找资源和保存单关成绩。
export const nightRoute = [
  ...mainRoute,
  {
    stage:5, landmark:'grove', island:[5.08,-2.64,2.02,1.9],
    name:'芭蕉林', boss:'芭蕉女鬼', english:'Pontianak', slots:'独行 / 携 AI 队友',
    brief:'花瓣引向幻影，真身旁的蕉叶逆风摇动。',
  },
  {
    stage:6, landmark:'ridge', island:[4.93,2.79,2.17,1.97],
    name:'月下山径', boss:'虎人', english:'Harimau Jadian', slots:'独行 / 携 AI 队友',
    brief:'满月下，虎人化形，三道爪痕依次亮起。',
  },
] as const
