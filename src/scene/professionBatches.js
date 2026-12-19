import * as T from 'three'
import { ARENA_RADIUS } from '../game/combat.ts'

// 两个席位共用三批实例。地阵在敌方预警下方，空中粒子和叶盾保留角色深度遮挡。
function batch(scene,name,count,geometry,vertexShader,fragmentShader,additive=true) {
  const material=new T.ShaderMaterial({
    transparent:true,depthWrite:false,vertexShader,fragmentShader,
    blending:additive ? T.AdditiveBlending : T.NormalBlending,
  })
  const mesh=new T.InstancedMesh(geometry,material,count)
  mesh.name=name
  mesh.count=0
  mesh.visible=mesh.frustumCulled=false
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  const params=new T.InstancedBufferAttribute(new Float32Array(count*3),3).setUsage(T.DynamicDrawUsage)
  geometry.setAttribute('params',params)
  scene.add(mesh)
  return mesh
}

const groundVertex=`
  attribute vec3 params;
  varying vec3 data;
  varying vec2 p, world;
  void main(){
    data=params;
    p=position.xz;
    vec4 point=instanceMatrix*vec4(position,1.);
    world=point.xz;
    gl_Position=projectionMatrix*modelViewMatrix*point;
  }`

// 缚阵的交织花瓣、雷阵的倒计时、藤网的结点和回春雾的莲纹均在单位圆内绘制。
const groundFragment=`
  varying vec3 data;
  varying vec2 p, world;
  float line(float d,float width){
    return 1.-smoothstep(width,width+max(.002,.66*fwidth(d)),abs(d));
  }
  void main(){
    float r=length(p), a=atan(p.y,p.x);
    float age=data.y, phase=data.z;
    float rim=line(r-.988,.006);
    float crest=.5+.5*cos(8.*a);
    float glyph, haze=.09+.14*exp(-15.*abs(1.-r));
    vec3 tint;
    if(data.x<.5){
      tint=vec3(.016,.63,.86);
      float petal=.19*cos(6.*a+phase);
      float weave=abs(r-.69)-abs(petal);
      float gem=abs(fract(1.90986*a+.5)-.5);
      glyph=.9*line(weave,.005)+line(r-.916,.003)
        +.78*line(abs(r-.397)+gem*.32-.116,.006);
    }else if(data.x<1.5){
      tint=vec3(.055,.40,1.);
      float countdown=step(age,fract(a*.159155+.25));
      float zig=abs(fract(1.27324*a+.5)-.5);
      float converge=r-(1.-age)*.86;
      glyph=line(r-.908,.019)*countdown+line(r+.88*zig-.846,.006)
        +line(converge,.013)+.73*line(r-.34,.005);
      haze+=.25*exp(-12.*abs(converge));
    }else if(data.x<2.5){
      tint=vec3(.33,.91,.075);
      vec2 cell=fract((p+sin(8.*p.yx)*.017)*3.4+.5)-.5;
      float knot=abs(cell.x)+abs(cell.y);
      glyph=(.73*line(knot-.5,.024)+line(length(abs(cell)-vec2(0.,.5))-.071,.02))
        *(1.-smoothstep(.79,.89,r))+line(abs(r-.91)-.04*crest,.008);
    }else if(data.x<3.5){
      tint=vec3(.035,.92,.39);
      float lotus=abs(cos(4.*a));
      glyph=line(r-.22-.57*lotus,.005)+.73*line(r-.27-.59*lotus,.006)
        +.87*line(r-.91+.04*crest,.007);
      haze+=.17*(1.-r)*(.73+.27*sin(9.*r+phase));
    }else{
      // 毒雾用三股酸黄涡流与锯齿外沿，和回春雾的青绿莲纹区分。
      float spiral=abs(fract(.47746*a-r*.96+phase*.095)-.5);
      float saw=abs(fract(2.86479*a)-.5);
      glyph=line(spiral-.13,.016)*smoothstep(.12,.41,r)*(1.-smoothstep(.65,.88,r))
        +line(r-.91+.18*saw,.012)+line(r-.206,.012);
      tint=mix(vec3(.081,.18,.027),vec3(.76,.99,.013),clamp(spiral+glyph+rim,0.,1.));
      haze+=.12*(1.-r);
    }
    if(dot(world,world)>${(ARENA_RADIUS**2).toFixed(6)}) discard;
    float ink=clamp(glyph*.61+rim,0.,1.);
    gl_FragColor=vec4(mix(tint,vec3(.81,1.,.83),.45*ink),.71*ink+haze*(1.-ink));
    #include <colorspace_fragment>
  }`

// 在视空间展开线段。两端沿真实三维轨迹定位，宽度始终朝向镜头。
const sparkVertex=`
  attribute vec3 params;
  varying vec2 p;
  varying vec3 tint, data;
  void main(){
    tint=instanceColor;
    data=params;
    p=uv*2.-1.;
    vec4 center=modelViewMatrix*instanceMatrix[3];
    if(data.x==1.){
      vec3 axis=mat3(modelViewMatrix)*instanceMatrix[1].xyz;
      vec2 side=vec2(axis.y,-axis.x)/max(.0001,length(axis.xy));
      center.xyz+=p.y*axis;
      center.xy+=p.x*side*instanceMatrix[0].x;
    }else{
      center.xy+=mat2(instanceMatrix)*p;
      center.z+=data.z;
    }
    gl_Position=projectionMatrix*center;
  }`

const sparkFragment=`
  varying vec2 p;
  varying vec3 tint, data;
  float line(float d,float w){
    return 1.-smoothstep(w,w+max(.013,.49*fwidth(d)),abs(d));
  }
  void main(){
    vec2 d=abs(p);
    float r=length(d);
    float core=0., glow=0.;
    if(data.x<.5){
      glow=1.16*exp(-5.7*r*r);
      core=exp(-31.*r*r)+.82*exp(-33.*min(d.x,d.y)-5.*max(d.x,d.y));
    }else if(data.x<1.5){
      glow=.96*exp(-4.6*d.x);
      core=.67*line(d.x,.14);
    }else if(data.x<2.5){
      float vein=p.x+.37*(1.-p.y*p.y);
      float leaf=1.-smoothstep(.54,.68,abs(vein)+.64*p.y*p.y);
      glow=.78*leaf;
      core=.62*leaf*line(vein,.04);
    }else if(data.x<3.5){
      glow=.76*exp(-3.*r*r);
      core=.93*line(min(d.x,d.y),.116)*line(max(d.x,d.y),.54);
    }else if(data.x<4.5){
      // 弱点标记由四个向心箭头、靶环与中心点组成。
      float arrow=abs(max(d.x,d.y)-.55-min(d.x,d.y)*.92);
      glow=.74*line(r-.42,.027)+line(arrow,.068)*line(min(d.x,d.y),.23);
      core=.76*line(r,.115)+.39*glow;
    }else if(data.x<5.5){
      float frame=max(d.x,d.y);
      glow=line(frame,.86);
      core=.86*line(frame-.71,.035)+.95*line(d.x+abs(p.y-.1)*1.7-.56,.064)
        +.9*line(p.x,.06)*line(d.y,.56);
    }else if(data.x<6.5){
      glow=.72*exp(-5.*r*r);
    }else{
      glow=.54*line(r-.72,.069)+.28*exp(-2.8*r*r);
      core=.69*line(length(p-vec2(-.26,.31)),.13);
    }
    gl_FragColor=vec4(tint*(glow+.81*core)+vec3(.76*core),data.y);
  }`

const wardVertex=`
  attribute vec3 params;
  varying vec2 coord;
  varying vec3 eye, norm, data;
  void main(){
    data=params;
    coord=uv;
    norm=normalMatrix*normal;
    vec4 mv=modelViewMatrix*instanceMatrix*vec4(position,1.);
    eye=-mv.xyz;
    gl_Position=projectionMatrix*mv;
  }`
const wardFragment=`
  varying vec2 coord;
  varying vec3 eye, norm, data;
  void main(){
    float rim=pow(1.-max(0.,dot(normalize(eye),normalize(norm))),2.3);
    float h=coord.y;
    float mid=sin(3.14159*smoothstep(.04,.65,h));
    float leaf=abs(fract(coord.x*10.+.23*h)-.5);
    float edge=exp(-29.*abs(leaf-.44*mid));
    float vein=exp(-34.*leaf);
    float fan=(edge+.54*vein)*mid;
    float sheen=.5+.5*sin(h*8.-data.y);
    float alpha=.024+.84*rim+(.24+.16*sheen)*fan+.13*mid*mid;
    vec3 tint=mix(vec3(.065,.98,.61),vec3(.83,1.,.23),mid*fan+.24*rim);
    gl_FragColor=vec4(tint,alpha*data.x);
  }`

export const sprite={ orb:0,beam:1,leaf:2,heal:3,mark:4,charm:5,mist:6,bubble:7 }
const glyph={ bind:0,thunder:1,net:2,mist:3,venom:4 }

export function createSpellBatches(scene) {
  // 两位药师可以在上一团毒雾消散前再次触发三连击。
  const ground=batch(scene,'allyFields',10,new T.CircleGeometry(1,80).rotateX(-Math.PI/2),groundVertex,groundFragment,false)
  ground.renderOrder=-4
  const sparks=batch(scene,'allySparks',640,new T.PlaneGeometry(),sparkVertex,sparkFragment)
  sparks.renderOrder=2
  const shield=batch(scene,'leafShields',2,new T.SphereGeometry(1.24,32,20),wardVertex,wardFragment)
  const batches=[ground,sparks,shield]
  const matrix=new T.Matrix4(), tint=new T.Color()
  sparks.setColorAt(0,tint)
  sparks.instanceColor.setUsage(T.DynamicDrawUsage)
  function push(mesh,a,b,c=0) {
    mesh.setMatrixAt(mesh.count,matrix)
    mesh.geometry.attributes.params.setXYZ(mesh.count++,a,b,c)
  }
  function mote(shape,x,y,z,w,h,color,alpha=1,angle=0,bias=0) {
    if(sparks.count>=sparks.instanceMatrix.count)return
    const c=Math.cos(angle),s=Math.sin(angle)
    matrix.set(c*w,-s*h,0,x, s*w,c*h,0,y, 0,0,1,z, 0,0,0,1)
    sparks.setColorAt(sparks.count,tint.setHex(color))
    push(sparks,shape,alpha,bias)
  }
  function stroke(a,b,w,color,alpha=1) {
    if(sparks.count>=sparks.instanceMatrix.count)return
    matrix.set(w,(b.x-a.x)/2,0,(a.x+b.x)/2, 0,(b.y-a.y)/2,0,(a.y+b.y)/2,
      0,(b.z-a.z)/2,1,(a.z+b.z)/2, 0,0,0,1)
    sparks.setColorAt(sparks.count,tint.setHex(color))
    push(sparks,sprite.beam,alpha)
  }
  function field(f,age,phase) {
    if(ground.count>=ground.instanceMatrix.count)return
    matrix.makeScale(f.radius,1,f.radius).setPosition(f.x,.019,f.z)
    push(ground,glyph[f.kind],age,phase)
  }
  function ward(p,phase) {
    matrix.makeTranslation(p.x,1.13,p.z)
    push(shield,.46+.54*T.MathUtils.smoothstep(p.shieldTime,0,.8),phase)
  }
  function clear() {
    for(const mesh of batches) {
      mesh.visible=false
      mesh.count=0
    }
  }
  function finish() {
    for(const mesh of batches){
      mesh.visible=mesh.count>0
      if(!mesh.visible)continue
      // 常态下仅少量粒子存活，只更新使用中的实例数据。
      for(const attribute of [mesh.instanceMatrix,mesh.geometry.attributes.params,mesh.instanceColor]){
        if(!attribute)continue
        attribute.clearUpdateRanges()
        attribute.addUpdateRange(0,mesh.count*attribute.itemSize)
        attribute.needsUpdate=true
      }
    }
  }
  return { mote,stroke,field,ward,clear,finish }
}
