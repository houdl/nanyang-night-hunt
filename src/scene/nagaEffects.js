import * as T from 'three'
import { nagaTide } from './nagaTide.js'
import { nagaSkills } from './nagaSkills.js'
import { nagaBreath } from './nagaBreath.js'
import { nagaRitual } from './nagaRitual.js'
import { rays } from './apparitionEffects.js'
export { rays }

export function nagaEffects(root,head,reduced=false,seat=0) {
  const {mesh,beam}=rays(root)
  const skills=nagaSkills(root,beam,reduced)
  const tide=nagaTide(root,reduced)
  const breath=nagaBreath(root,beam,reduced)
  const ritual=nagaRitual(root,beam,reduced,seat)
  const mouth=new T.Vector3()
  return (state,time,pose)=>{
    const {lake:h,boss:b}=state
    const casting=b.action==='windup' || b.action==='pounce'
    const attack=!pose && state.status==='playing' && casting && h.move
    const clock=reduced?0:time
    mesh.count=0
    head.localToWorld(mouth.set(0,-.683,1.861))
    tide(state,clock,attack==='wave')
    breath(state,mouth,clock,attack==='breath' && !h.success)
    skills(state,clock,attack)
    ritual(state,time,pose,mouth)
    mesh.visible=mesh.count>0
    if(mesh.visible)mesh.instanceMatrix.needsUpdate=mesh.instanceColor.needsUpdate=true
  }
}
