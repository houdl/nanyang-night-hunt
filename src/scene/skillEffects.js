import * as T from 'three'
import { ARENA_RADIUS, SKILLS as S, isAreaSkill } from '../game/combat.ts'

const { PI, sin, cos } = Math
const tau = PI*2
const shapes = {
  slam:  { kind:0, outer:S.slamRadius },
  curse: { kind:1, outer:S.curseOuter, inner:S.curseInner },
  claws: { kind:2, outer:S.clawRange },
  spin:  { kind:3, outer:S.spinRadius },
  jets:  { kind:4, outer:S.jetLength },
  blink: { kind:5, outer:S.blinkRadius },
}

// 局部 +Z 是施招方向。直接用战斗判定的轮廓建面，镂空部分没有像素和深度。
function footprint(skill) {
  if (skill==='jets') {
    const vertices=[]
    for(const x of [-S.jetOffset,0,S.jetOffset]) {
      const l=x-S.jetWidth/2, r=x+S.jetWidth/2, z=S.jetLength
      vertices.push(l,0,0,l,0,z,r,0,z, l,0,0,r,0,z,r,0,0)
    }
    const geometry=new T.BufferGeometry()
    geometry.setAttribute('position',new T.Float32BufferAttribute(vertices,3))
    return geometry
  }
  const { outer, inner } = shapes[skill]
  const arc=skill==='claws' ? S.clawHalf : PI
  // 外沿采用外切多边形，片元阶段再按精确半径裁掉弦与圆之间的余量。
  const geometry=inner ? new T.RingGeometry(inner,outer/cos(PI/160),160) :
    new T.CircleGeometry(outer/cos(arc/112),112,-PI/2-arc,2*arc)
  return geometry.rotateX(-PI/2)
}

function warningMaterial(uniforms) {
  return new T.ShaderMaterial({
    uniforms, transparent:true, depthWrite:false,
    vertexShader:`
      varying vec2 p, world;
      void main(){
        p=position.xz;
        world=(modelMatrix*vec4(position,1.)).xz;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      varying vec2 p, world;
      uniform vec3 base, tip;
      uniform float outerRadius, innerRadius, charge, release, fade;
      uniform int kind;
      uniform vec2 lane, arc;
      float line(float d,float width,float aa) {
        return 1.-smoothstep(width,width+aa,abs(d));
      }
      void main(){
        float aa=clamp(.46*length(fwidth(p)),.006,.067);
        float r=length(p);
        float angle=atan(p.x,p.y);
        float edge=outerRadius-r;
        float marks=0., scan=0.;
        float phase=mix(charge,release,step(.0,release));
        if(kind==4) {
          // 三道油浪之间的空隙始终可见，箭簇向施招方向汇流。
          float across=min(abs(p.x),abs(abs(p.x)-lane.x));
          edge=min(lane.y-across,min(p.y,outerRadius-p.y));
          float chevron=abs(fract(.55*(p.y+.84*across)-phase*2.)-.5);
          marks=line(chevron,.034,aa*.49)*(1.-smoothstep(.43,.68,across));
          scan=p.y-outerRadius*phase;
        } else {
          if(kind==1) edge=min(edge,r-innerRadius);
          if(kind==2) edge=min(edge,p.y*arc.x-abs(p.x)*arc.y);
          // 边界不随时间缩小。收束的内线与竹笋纹提示出手时机。
          float sweep=release>=0. && kind!=1 ? release : 1.-phase;
          scan=r-mix(innerRadius,outerRadius,sweep);
          float teeth=abs(fract(angle*2.54648+.5)-.5);
          float diamond=2.1*teeth+3.72*abs(edge-.235);
          marks=line(diamond-.47,.075,aa*3.);
          if(kind==0) {
            float crosshair=min(abs(p.x),abs(p.y));
            marks+=line(crosshair,.022,aa)*smoothstep(.32,.69,r);
            marks+=line(r-.32,.023,aa);
          } else if(kind==1) {
            float arrows=abs(fract((r-teeth*.91)*.84+phase*1.54)-.5);
            marks+=.65*line(arrows,.031,aa)*smoothstep(.45,.83,edge);
          } else if(kind==2) {
            float claw=abs(abs(angle+.22*(r/outerRadius-.5))-.47);
            marks+=line(min(claw,abs(angle+.22*(r/outerRadius-.5)))*r,.049,aa)*smoothstep(.51,1.58,r);
          } else if(kind==5) {
            // 瞳孔固定在瞬移落点。弯曲的六道倒钩向内收，外沿和安全边界始终不动。
            vec2 q=p/outerRadius;
            float eye=abs(q.y)+1.05*q.x*q.x;
            float pupil=length(q*vec2(2.25,1.));
            float hooks=abs(fract(.95493*angle+.21*r+phase*.57)-.5);
            marks+=line(eye-.272,.019,aa*.42)+line(pupil-.162,.037,aa*.49);
            marks+=line(r-outerRadius*.614,.026,aa)*.78;
            marks+=line(edge+.96*hooks-.894,.052,aa)+.63*line(edge+1.36*hooks-.61,.041,aa);
          } else {
            float blade=fract(1.27324*angle-.31*r+phase);
            marks+=smoothstep(.62,1.,blade)*smoothstep(.45,2.,r);
          }
        }
        if(edge<0. || dot(world,world)>${ARENA_RADIUS**2}.) discard;
        float rim=line(edge-.049,.038,aa);
        float trim=.55*line(edge-.177,.009,aa);
        float pulse=exp(-6.*abs(scan));
        float ink=clamp(rim+trim+.8*marks+.69*pulse,0.,1.);
        vec3 color=mix(base,tip,ink)+.33*rim+.13*pulse;
        if(kind==5)color=mix(vec3(.135,.003,.20),color,smoothstep(.0,.64,ink+.25));
        float alpha=max(.29+.17*charge+.19*exp(-4.*edge),ink*.97);
        gl_FragColor=vec4(color,alpha*fade);
        #include <colorspace_fragment>
      }`,
  })
}

// 六条连续曲面共用一组动态顶点，预警时只升起低矮的边沿，释放时扫出立体斩痕。
function ribbons(uniforms) {
  const count=6, steps=48, size=2*(steps+1)*count
  const position=new T.BufferAttribute(new Float32Array(size*3),3).setUsage(T.DynamicDrawUsage)
  const uv=[], indices=[]
  for(let i=0;i<count;i++) {
    for(let j=0;j<=steps;j++) {
      const first=uv.length/2
      uv.push(j/steps,0,j/steps,1)
      if(j<steps) indices.push(first,first+1,first+2, first+1,first+3,first+2)
    }
  }
  const geometry=new T.BufferGeometry()
  geometry.setAttribute('position',position)
  geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
  geometry.setIndex(indices)
  const material=new T.ShaderMaterial({
    uniforms, transparent:true, blending:T.AdditiveBlending, side:T.DoubleSide,
    forceSinglePass:true, depthWrite:false,
    vertexShader:`
      varying vec2 st, world;
      void main() {
        st=uv;
        world=(modelMatrix*vec4(position,1.)).xz;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      uniform vec3 base, tip;
      uniform float release, fade;
      varying vec2 st, world;
      void main(){
        if(dot(world,world)>${ARENA_RADIUS**2}.) discard;
        float v=st.y;
        float core=exp(-14.*abs(v-.31));
        float light=(1.-v)*(.46+.54*sin(st.x*3.14159));
        vec3 rgb=mix(base,tip,light)+core*vec3(.91,.91,.74);
        float alpha=release<0. ? .54 : .92;
        gl_FragColor=vec4(rgb,(light+core)*alpha*fade);
        #include <colorspace_fragment>
      }`,
  })
  const mesh=new T.Mesh(geometry,material)
  mesh.frustumCulled=false

  function draw(skill,t,burst) {
    let n=0
    const eased=1-(1-t)**2
    for(let i=0;i<count;i++) {
      const side=i%2 ? 1 : -1
      const track=Math.floor(i/2)-1
      for(let j=0;j<=steps;j++) {
        const u=j/steps, crest=sin(PI*u)
        let angle=0,r=0,y=.038,h=.14+.23*t
        if(skill==='jets') {
          const width=S.jetWidth*.5
          const x=track*S.jetOffset+side*width
          const z=S.jetLength*u
          const wave=sin(32*u-t*7+track)**2
          const power=burst ? Math.exp(-7*Math.abs(u-eased)) : .2
          const slope=burst ? width*(.44+.38*wave) : .09
          position.setXYZ(n++,x,y,z)
          position.setXYZ(n++,x-side*slope,y+crest*(.18+wave*.36+power*1.2),z)
          continue
        }
        if(skill==='blink') {
          const sweep=burst ? eased : 1-t
          angle=(i+u*.95)*tau/count+sweep*1.32
          r=S.blinkRadius*(burst ? .24+.75*eased : .88+.12*u)
          // 先收成低矮门扉，闪现帧从落点拔起六道向外张开的光刃。
          h=burst ? .23+(1-eased)*(1.8+1.16*u) : .08+.48*t
          y+=burst ? .8*t : 0
        } else if(!burst) {
          const half=skill==='claws' ? S.clawHalf : PI
          angle=((i+u)/3-1)*half
          r=shapes[skill].outer
          if(skill==='curse') {
            angle=(track+u)*tau/3
            if(i%2) r=S.curseInner
          }
          h*=.5+.5*sin(u*PI*2+t*5)**2
        } else if(skill==='slam') {
          angle=(i+u)*tau/count
          r=S.slamRadius*(.18+.82*eased)
          h=.48+1.41*(1-t)*sin(PI*u*3)**6
        } else if(skill==='curse') {
          angle=(i+u*1.3)*tau/count-t*1.5
          r=S.curseInner+(S.curseOuter-S.curseInner)*(1-eased)*(.25+.75*u)
          y+=.86*eased*(1-u)
          h=.66+.55*crest
        } else if(skill==='claws') {
          angle=(2*u-1)*S.clawHalf
          r=S.clawRange*(.6+track*.16+.05*side+.17*eased)
          y+=.22+.76*(1-u)+.32*eased+.08*side
          h=.16+.51*Math.exp(-5*Math.abs(u-eased))
        } else {
          angle=(i+u*2.16)*tau/count+t*tau*1.14
          r=S.spinRadius*(.48+.46*u+.046*side)
          y+=.23+.29*(1+side)+.111*sin(angle)
          h=.43+.33*u
        }
        const x=r*sin(angle),z=r*cos(angle)
        const taper=skill==='blink' ? (burst ? 1.52-.52*eased : .96-.48*t) : burst && skill!=='curse' ? .91 : 1
        position.setXYZ(n++,x,y,z)
        position.setXYZ(n++,x*taper,y+h*crest,z*taper)
      }
    }
    position.needsUpdate=true
  }
  return {mesh,draw}
}

export function createSkillEffects(scene,style,reduced,alley) {
  const group=new T.Group()
  group.name=style.key+'Skill'
  const violet=style.variant==='violet'
  const uniforms={
    base:{value:new T.Color(alley ? 0xd42271 : violet ? 0xa82aff : 0xff381a)},
    tip:{value:new T.Color(alley ? 0xff96e4 : violet ? 0xe997ff : 0xffcb56)},
    kind:{value:0}, outerRadius:{value:0}, innerRadius:{value:0},
    lane:{value:new T.Vector2(S.jetOffset,S.jetWidth/2)}, arc:{value:new T.Vector2(sin(S.clawHalf),cos(S.clawHalf))},
    charge:{value:0}, release:{value:-1}, fade:{value:1},
  }
  const material=warningMaterial(uniforms)
  const zones=alley ? ['spin','jets'] : ['slam','curse','claws','blink']
  for(const skill of zones) {
    const zone=new T.Mesh(footprint(skill),material)
    zone.name=skill
    zone.renderOrder=-2
    zone.position.y=.029
    group.add(zone)
  }
  const sweep=!reduced && ribbons(uniforms)
  if(sweep) {
    sweep.mesh.name='ribbons'
    group.add(sweep.mesh)
  }
  group.visible=false
  scene.add(group)

  return b=>{
    const skill=b?.skill, slam=skill==='slam'
    const airborne=slam && b.action==='pounce'
    const landing=slam && b.action==='recover' && b.progress*b.duration<.39
    group.visible=isAreaSkill(skill) && (b.action==='windup' || b.action==='pounce' || landing)
    if(!group.visible) return
    const atTarget=slam || skill==='blink'
    group.position.set(atTarget ? b.targetX : b.x,0,atTarget ? b.targetZ : b.z)
    group.rotation.y=skill==='blink' ? 0 : b.yaw
    const burst=landing || (!slam && b.action==='pounce')
    const t=landing ? b.progress*b.duration/.39 : airborne ? .74+.26*b.progress :
      slam ? .74*b.progress : b.progress
    const { kind, outer, inner=0 }=shapes[skill]
    uniforms.kind.value=kind
    uniforms.outerRadius.value=outer
    uniforms.innerRadius.value=inner
    uniforms.charge.value=burst ? 1 : reduced ? .6 : t
    uniforms.release.value=burst ? reduced ? .5 : t : -1
    uniforms.fade.value=burst ? 1-T.MathUtils.smoothstep(t,.12,1) : 1
    for(let i=0;i<zones.length;i++) group.children[i].visible=zones[i]===skill
    if(sweep) sweep.draw(skill,t,burst)
  }
}
