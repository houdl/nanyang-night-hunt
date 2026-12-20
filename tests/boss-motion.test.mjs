import assert from 'node:assert/strict'
import test from 'node:test'
import { Box3, Scene, Vector3 } from 'three'
import { RULES } from '../src/game/combat.ts'
import { createToyol } from '../src/scene/fighters.js'
import { createMinyak, createOilTrail } from '../src/scene/minyak.js'
import { disposeModel } from '../src/scene/surfaces.js'

const pose = (model,skill,action,progress) => model.update({skill,action,progress,hp:100},2)
const point = (model,name) => model.actor.getObjectByName(name).getWorldPosition(new Vector3())
const ground = model => new Box3().setFromObject(model.actor,true).min.y

test('金瞳和紫瞳都先屈膝交臂，格挡生效后持稳，反击从守势接入挥爪',t=>{
  for(const variant of ['gold','violet']) {
    const ghost=createToyol(variant)
    t.after(()=>disposeModel(ghost.actor))
    const hands=()=>['R','L'].map(side=>point(ghost,'wrist'+side))
    pose(ghost,undefined,'guard',RULES.guardAt/2)
    const [openingR,openingL]=hands()
    assert.ok(openingR.x<0 && openingL.x>0)
    pose(ghost,undefined,'guard',RULES.guardAt)
    const [right,left]=hands()
    assert.ok(right.x>0 && left.x<0 && right.y>left.y)
    assert.ok(right.z>.4 && left.z>.4 && left.y>openingL.y)
    assert.ok(point(ghost,'hips').y<.35 && Math.abs(ground(ghost))<.02)
    pose(ghost,undefined,'guard',.96)
    assert.deepEqual(hands(),[right,left])
    ghost.update({action:'windup',skill:'claws',toyol:{response:'riposte'},progress:0,hp:100},2)
    assert.ok(hands().every((v,i)=>v.distanceTo([right,left][i])<1e-6))
  }
})

test('重砸先压腿再腾空，落地判定时双拳触地，随后撑起身体',()=>{
  const ghost=createToyol()
  pose(ghost,'slam','windup',.75)
  assert.ok(point(ghost,'hips').y<.3)
  pose(ghost,'slam','pounce',0)
  const baseline=point(ghost,'hips').y
  pose(ghost,'slam','pounce',.5)
  assert.ok(Math.abs(point(ghost,'hips').y-baseline-1.9)<1e-6)
  assert.ok(ground(ghost)>1.8)
  for (const [action,t] of [['pounce',1],['recover',0]]) {
    pose(ghost,'slam',action,t)
    for (const side of ['R','L']) {
      const hand=point(ghost,'wrist'+side)
      assert.ok(hand.y>.08 && hand.y<.14 && hand.z>.4)
    }
    assert.ok(Math.abs(ground(ghost))<.025)
  }
  pose(ghost,'slam','recover',1)
  assert.ok(point(ghost,'hips').y>.38)
  disposeModel(ghost.actor)
})

test('吸能双掌从两侧合拢，横扫利爪越过身体正前方',()=>{
  const ghost=createToyol('violet')
  const span=()=>point(ghost,'wristL').distanceTo(point(ghost,'wristR'))
  pose(ghost,'curse','windup',.79)
  assert.ok(span()>1.35 && point(ghost,'wristL').y>1)
  pose(ghost,'curse','pounce',1)
  assert.ok(span()<.5 && point(ghost,'wristL').z>.38)
  pose(ghost,'claws','pounce',0)
  assert.ok(point(ghost,'wristR').x<-.56)
  pose(ghost,'claws','pounce',.45)
  assert.ok(point(ghost,'wristR').z>.65)
  pose(ghost,'claws','pounce',1)
  assert.ok(point(ghost,'wristR').x>.49)
  disposeModel(ghost.actor)
})

test('油刃展臂转过整圈，油浪向前推掌，原地施法不产生滑行掠影',()=>{
  const oil=createMinyak()
  const hips=oil.actor.getObjectByName('hips')
  pose(oil,'spin','pounce',0)
  const begin=hips.rotation.y
  pose(oil,'spin','pounce',.5)
  assert.ok(point(oil,'wristR').distanceTo(point(oil,'wristL'))>2)
  pose(oil,'spin','pounce',1)
  assert.ok(hips.rotation.y-begin>=Math.PI*2)
  pose(oil,'jets','pounce',.88)
  for(const name of ['wristR','wristL']) assert.ok(point(oil,name).z>.8)
  const scene=new Scene(), trail=createOilTrail(scene)
  for (const skill of ['jets','spin','rush','return',undefined]){
    trail.reset()
    trail.update({x:0,z:0,action:'pounce',skill},0)
    assert.equal(scene.getObjectByName('oilWake').visible,skill!=='jets' && skill!=='spin')
  }
  disposeModel(scene)
  disposeModel(oil.actor)
})

test('折返时外层朝向已经倒转，身体接续去程姿势再转身换脚',()=>{
  const oil=createMinyak()
  pose(oil,'rush','pounce',1)
  const wrist=point(oil,'wristR'), height=point(oil,'hips').y
  oil.actor.rotation.y=Math.PI
  pose(oil,'return','windup',0)
  assert.ok(point(oil,'wristR').distanceTo(wrist)<.001)
  pose(oil,'return','pounce',.5)
  assert.ok(point(oil,'hips').y<height-.05)
  assert.ok(point(oil,'wristL').z<-.7)
  assert.ok(Math.abs(ground(oil))<.03)
  disposeModel(oil.actor)
})

test('切招不会污染普通动作，倒地和重试不会继承旋转或腾空高度',()=>{
  for (const [model,skills] of [[createToyol(),['slam','curse','claws']],[createMinyak(),['spin','jets','rush','return']]]) {
    const {actor}=model
    actor.position.set(3,0,-2)
    actor.rotation.y=.8
    const bones=actor.getObjectsByProperty('isBone',true)
    const snapshot=()=>bones.map(bone=>bone.matrixWorld.toArray())
    pose(model,undefined,'pounce',.56)
    const normal=snapshot()
    for (const skill of skills) {
      pose(model,skill,'windup',.64)
      pose(model,skill,'pounce',.56)
      assert.notDeepEqual(snapshot(),normal)
      assert.equal(actor.rotation.y,.8)
      assert.deepEqual(actor.position.toArray(),[3,0,-2])
      pose(model,undefined,'pounce',.56)
      assert.deepEqual(snapshot(),normal)
      model.update({skill,action:'dead',progress:0,hp:0},3)
      model.update({skill,action:'dead',progress:0,hp:0},3.8)
      assert.ok(new Box3().setFromObject(actor,true).max.y<1.35)
      pose(model,undefined,'pounce',.56)
      assert.deepEqual(snapshot(),normal)
    }
    disposeModel(actor)
  }
})
