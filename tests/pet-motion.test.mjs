import test from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera, Vector3 } from 'three'
import { createBattle } from '../src/game/combat.ts'
import { petMoves,petSkills,petImpactAt } from '../src/game/petCombat.ts'
import { createSpirit } from '../src/scene/spirit.js'
import { disposeModel } from '../src/scene/surfaces.js'

function setup(t,job,reduced=false) {
  const {player}=createBattle({job})
  const camera=new PerspectiveCamera(52,16/9,.08,130)
  camera.position.set(0,5,11)
  camera.lookAt(0,1,0)
  camera.updateMatrixWorld()
  const spirit=createSpirit(job),{actor}=spirit
  t.after(()=>disposeModel(actor))
  const draw=time=>spirit.update(player,null,camera,time,1/60,reduced)
  draw(0)
  const home=actor.position.clone()
  function pose(move,progress) {
    player.petAttack=Object.freeze({move,progress,id:1,bossId:0,x:0,z:-1.5,
      originX:0,originZ:4,duration:petSkills[move].duration,
      hitMask:progress>=petImpactAt(petSkills[move],0)?1:0})
    draw(progress)
  }
  return {player,actor,spirit,camera,home,draw,pose}
}

test('四只灵宠的十二招都离开待命位，命中时近战贴近、远程留距，结束时回到主人侧面',t=>{
  for(const [job,moves] of Object.entries(petMoves)) {
    const {actor,pose,home,camera,spirit}=setup(t,job)
    for(const move of moves) {
      const spec=petSkills[move]
      const hit=Math.round(100*petImpactAt(spec,0))
      const before=home.clone()
      for(let i=0;i<=100;i++){
        pose(move,i/100)
        const pos=actor.position
        const frame=pos.clone().project(camera)
        assert.ok(Math.abs(frame.x)<1 && Math.abs(frame.y)<1,move)
        assert.ok(pos.distanceTo(before)<.48,move)
        before.copy(pos)
        if(i!==hit)continue
        assert.ok(pos.distanceTo(home)>1.55,move)
        const gap=Math.hypot(pos.x,pos.z+1.5)
        assert.ok(spec.kind==='projectile' ? gap>3 : gap<spec.radius,move)
        assert.ok(actor.getObjectByName('petEffects').visible,move)
      }
      assert.ok(actor.position.distanceTo(home)<.01,move)
      assert.equal(actor.getObjectByName('petEffects').visible,false)
      spirit.reset()
    }
  }
})

test('地面灵宠腾空时投影留在地上，重击时落地，虎爪交替伸出',t=>{
  for(const [job,move] of [['pendekar','pounce'],['healer','stomp']]) {
    const {actor,pose}=setup(t,job)
    const shadow=actor.children.find(child=>child.material?.uniforms?.strength)
    const sample=job==='pendekar' ? .31 : .38
    pose(move,sample)
    assert.ok(actor.position.y>.8)
    assert.ok(Math.abs(shadow.getWorldPosition(new Vector3()).y)<.03)
    assert.ok(shadow.material.uniforms.strength.value<.4)
    pose(move,petImpactAt(petSkills[move],0))
    assert.equal(actor.position.y,0)
    assert.equal(shadow.material.uniforms.strength.value,1)
  }
  const {actor,pose}=setup(t,'pendekar')
  const height=side=>actor.getObjectByName('fore'+side+'Paw').getWorldPosition(new Vector3()).y
  pose('claw',.5)
  assert.ok(height('L')>height('R')+.07)
  pose('claw',.62)
  assert.ok(height('R')>height('L')+.07)
})

test('犀鸟先拔高后俯冲，月蛾在上方盘旋，减弱动态时收敛振幅',t=>{
  const bird=setup(t,'ranger')
  bird.pose('dive',.25)
  assert.ok(bird.actor.position.y>2.4)
  bird.pose('dive',.5)
  assert.ok(bird.actor.position.y<.9)
  assert.ok(bird.actor.getObjectByName('hornbillHead').rotation.x>.25)
  const moth=setup(t,'bomoh')
  moth.pose('dust',.5)
  const first=moth.actor.position.clone()
  moth.pose('dust',.74)
  assert.ok(moth.actor.position.distanceTo(first)>.95)
  assert.ok(first.y>2 && moth.actor.position.y>2)
  const quiet=setup(t,'ranger',true)
  quiet.pose('dive',.25)
  assert.ok(quiet.actor.position.y<2)
  quiet.pose('dive',.5)
  assert.ok(quiet.actor.getObjectByName('hornbillHead').rotation.x<.1)
})

test('拾球打断出击，倒地、重新出战或返回营地时不残留特效及投影偏移',t=>{
  const {player,spirit,actor,draw,pose,home}=setup(t,'pendekar')
  pose('pounce',.31)
  const fx=actor.getObjectByName('petEffects')
  assert.ok(fx.visible)
  player.petTarget={key:'orb',progress:1,x:2,z:4}
  draw(.75)
  assert.equal(fx.visible,false)
  assert.ok(actor.position.distanceTo(new Vector3(2,0,4))<.01)
  delete player.petTarget
  delete player.petAttack
  for(let i=0;i<28;i++)draw(.75+i/60)
  assert.ok(actor.position.distanceTo(home)<.01)
  pose('pounce',.31)
  player.hp=0
  draw(.4)
  assert.ok(!actor.visible && !fx.visible)
  player.hp=100
  delete player.petAttack
  draw(0)
  assert.ok(actor.position.distanceTo(home)<.01)
  pose('pounce',.31)
  spirit.preview(0,false,3.4)
  assert.ok(actor.visible && !fx.visible)
  assert.ok(actor.children.find(child=>child.material?.uniforms?.strength).position.y>0)
})

test('锁定前小鬼闪现，灵宠逐步转向并在命中帧追上目标',t=>{
  const {actor,player,draw,pose}=setup(t,'ranger')
  pose('dive',.36)
  const last=actor.position.clone()
  for(let i=37;i<=50;i++) {
    player.petAttack={...player.petAttack,progress:i/100,x:3.2}
    draw(i/100)
    assert.ok(actor.position.distanceTo(last)<.55)
    last.copy(actor.position)
  }
  assert.ok(Math.hypot(actor.position.x-3.2,actor.position.z+1.5)<.6)
})
