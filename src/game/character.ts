export const professions = [
  { id: 'pendekar', name: '马来剑客', title: 'Pendekar', role: '近战', cloth: 0,
    description: '挥动马来短剑，格挡后迅速反击，突进斩破敌人的防守。' },
  { id: 'bomoh', name: '南洋咒师', title: 'Bomoh', role: '控场', cloth: 3,
    description: '以火符和阵法牵制敌人，引落雷霆，重创阵中的目标。' },
  { id: 'ranger', name: '婆罗洲游侠', title: 'Borneo Ranger', role: '远程', cloth: 1,
    description: '从林间射出吹箭，布下藤网拦截猎物，为队友标记弱点。' },
  { id: 'healer', name: '娘惹药师', title: 'Nyonya Herbalist', role: '支援', cloth: 4,
    description: '调制热带草药，唤起疗愈薄雾，用叶盾护住身边的队友。' },
] as const

export const palettes = {
  cloth: [['朱砂', '#b83930'], ['孔雀绿', '#187871'], ['靛蓝', '#315b99'], ['紫檀', '#7f508b'], ['姜黄', '#e19b3c']],
  skin: [['浅杏', '#ffdbb2'], ['蜜桃', '#edb082'], ['小麦', '#c48050'], ['古铜', '#965734'], ['深棕', '#653828']],
  weapon: [['鎏金', '#f4bd5c'], ['月银', '#d2e3eb'], ['碧玉', '#48d2b4'], ['琉璃', '#61acf2'], ['赤铜', '#df7350']],
} as const

export type Appearance = keyof typeof palettes
export type Profession = typeof professions[number]['id']
export type Character = { profession: Profession } & Record<Appearance, number>
export const defaultCharacter: Character = { profession: 'pendekar', cloth: 0, skin: 2, weapon: 0 }
export const saveKey = 'nanyang-night-hunt.character.v1'

export function getProfession(id: Profession) {
  return professions.find(job => job.id === id)!
}

// 用户存档可能来自早期版本。仅恢复有效的职业和色号。
export function restore(raw: string | null): Character {
  const result = { ...defaultCharacter }
  if (!raw) return result
  try {
    const data = JSON.parse(raw)
    const job = professions.find(item => item.id === data?.profession)
    if (job) {
      result.profession = job.id
      result.cloth = job.cloth
    }
    for (const key of Object.keys(palettes) as Appearance[]) {
      const index = data?.[key]
      if (Number.isInteger(index) && index >= 0 && index < palettes[key].length) result[key] = index
    }
  } catch {
    // 损坏的存档不应阻塞预览。
  }
  return result
}

export function appearance(character: Character) {
  return {
    job: character.profession,
    cloth: palettes.cloth[character.cloth][1],
    skin: palettes.skin[character.skin][1],
    weapon: palettes.weapon[character.weapon][1],
  }
}
