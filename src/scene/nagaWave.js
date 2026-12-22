import * as T from 'three'

// 径向截面从波背抬升，在最高点向前卷下，再折回波腹。两排网格共用一个绘制批次。
// 两层浪从巨龙实际入水点向外扩，前景和猎人脚边的水墙自动压低。
function breakers() {
  const section=[
    [3.9,-.09],[2.72,.06],[1.8,.23],[1.12,.58],[.76,.81],[.32,.96],
    [-.12,1],[-.45,.96],[-.71,.83],[-.86,.63],[-.7,.52],[-.5,.67],
    [-.28,.72],[.01,.65],[.16,.49],[.09,.31],[-.34,.14],[-1.52,-.04],
  ]
  const pos=[],uv=[],faces=[]
  const slices=192, stride=section.length
  for(const row of [1,0]){
    for(let i=0;i<=slices;i++) {
      const a=i*Math.PI*2/slices
      for(const [j,[offset,height]] of section.entries()){
        const p=pos.length/3
        pos.push(a,offset,height)
        uv.push(row,j/(stride-1))
        if(j && i)faces.push(p-stride-1,p-stride,p,p,p-1,p-stride-1)
      }
    }
  }
  const geometry=new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
  geometry.setIndex(faces)
  return geometry
}

const shared=`
  uniform float clock,eruption,power,level;
  uniform vec2 origin;
  uniform vec4 hunters;
  // 与浪花粒子共享同一条动态波脊，沿周向组合整数波数，避免接缝。
  vec3 ridge(float a,float back,float offset){
    vec2 dir=vec2(sin(a),cos(a));
    float t=clock;
    float first=sin(7.*a-1.8*t)+.43*sin(17.*a+2.64*t);
    float second=sin(23.*a+3.8*t)+.54*sin(38.*a-5.25*t);
    float arc=.42*first+.16*second;
    float r=(1.45+5.1*eruption+back*2.1)*power;
    vec2 p=origin+dir*max(.06,r+(arc-offset)*power);
    float front=dot(dir,normalize(cameraPosition.xz-origin));
    float crest=1.+.158*first+.088*second+.041*sin(59.*a+6.4*t);
    float open=mix(1.,.16,smoothstep(-.12,.83,front));
    float spike=pow(.5+.5*sin(13.*a+.65*sin(39.*a)+3.*t),4.);
    float height=(3.45+2.42*spike)*mix(1.,.53,back)*open*sin(eruption*3.141593);
    float nearest=min(distance(p,hunters.xy),distance(p,hunters.zw));
    height*=mix(.18,1.,smoothstep(.42,2.68,nearest));
    return vec3(p,max(0.,height*crest)*power*power);
  }
  float surface(vec2 p){return mix(.016,level,smoothstep(11.1,11.83,length(p)));}
`

const sprayVertex=shared+`
  varying float strength;
  void main(){
    float age=clamp(eruption*1.49-.51*position.x,0.,1.);
    float a=position.y;
    vec3 v=ridge(a,step(.68,position.z),-.27);
    float wave=sin(3.141593*age);
    float peak=fract(position.z*39.71);
    float throwDist=power*age*(.47+2.34*peak);
    vec2 loc=v.xy+throwDist*vec2(sin(a),cos(a));
    float height=v.z*(.91-age*.87)+wave*power*(.29+3.78*peak);
    strength=smoothstep(.04,.38,v.z)*wave;
    vec4 eye=modelViewMatrix*vec4(loc.x,height+surface(loc),loc.y,1.);
    gl_Position=projectionMatrix*eye;
    gl_PointSize=clamp((25.+peak*peak*129.)*strength/max(1.,-eye.z),1.,18.);
  }
`

const sprayFragment=`
  varying float strength;
  void main(){
    vec2 xy=gl_PointCoord-.5;
    float d=length(xy*vec2(1.38,.94));
    gl_FragColor=vec4(vec3(.67,.96,1.),strength*(1.-smoothstep(.12,.51,d)));
    #include <colorspace_fragment>
  }
`

export function nagaWave(scene,reduced,clock,noise,level) {
  const uniforms={
    clock,level,eruption:{value:-1},power:{value:1},origin:{value:new T.Vector2()},
    hunters:{value:new T.Vector4()},
  }
  const body=new T.Mesh(breakers(),new T.ShaderMaterial({
    uniforms,transparent:true,depthWrite:false,side:T.DoubleSide,
    vertexShader:shared+`
      varying vec3 world;
      varying vec3 flow;
      void main(){
        vec3 wave=ridge(position.x,uv.x,position.y);
        float y=surface(wave.xy)+position.z*wave.z;
        world=vec3(wave.x,y,wave.y);
        flow=vec3(position.z,uv.y,wave.z);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(world,1.);
      }
    `,
    fragmentShader:noise+`
      uniform float clock;
      varying vec3 world;
      varying vec3 flow;
      void main(){
        vec2 p=world.xz;
        if(flow.z<.042)discard;
        vec3 eye=normalize(cameraPosition-world);
        vec3 normal=normalize(cross(dFdx(world),dFdy(world)));
        float rim=pow(clamp(1.-abs(dot(eye,normal)),0.,1.),2.);
        vec2 q=p*1.62+vec2(.31,-.23)*clock+vec2(.23,.52)*flow.y;
        float swirl=pattern(q+clock*.48);
        float foam=pattern(q*2.9+swirl*2.22)+.52*pattern(q*8.4+swirl*2.7-clock);
        float fold=1.-smoothstep(.52,.77,flow.y);
        float white=smoothstep(1.27,1.62,foam+.69*fold*flow.x+.12*rim);
        float shine=pow(max(.0,dot(normal,normalize(eye+vec3(-.41,.6,-.66)))),9.);
        vec3 c=mix(vec3(.003,.041,.173),vec3(.015,.34,.463),clamp(.63*flow.x+.38*rim+.26*swirl,0.,1.));
        c+=vec3(.195,.377,.52)*shine+vec3(.016,.073,.11)*rim;
        c=mix(c,vec3(.59,.88,.98),white);
        float alpha=smoothstep(.0,.28,flow.x)*smoothstep(.04,.58,flow.z);
        gl_FragColor=vec4(c,alpha*(.57+.33*white+.08*rim));
        #include <colorspace_fragment>
      }
    `,
  }))
  body.material.forceSinglePass=true
  body.name='chiniBreaker'
  const seeds=[]
  for(let i=1;i<=1536;i++)seeds.push(i*.618034%1,i*2.399963%6.283185,i*.754877%1)
  const particles=new T.BufferGeometry()
  particles.setAttribute('position',new T.Float32BufferAttribute(seeds,3))
  const spray=new T.Points(particles,new T.ShaderMaterial({
    uniforms,transparent:true,depthWrite:false,vertexShader:sprayVertex,fragmentShader:sprayFragment,
  }))
  spray.name='chiniSpray'
  body.frustumCulled=spray.frustumCulled=false
  body.renderOrder=-3
  spray.renderOrder=-2

  const shadow=new T.Mesh(new T.PlaneGeometry(11,16).rotateX(-Math.PI/2),new T.ShaderMaterial({
    uniforms:{clock,fade:{value:0}},transparent:true,depthWrite:false,
    vertexShader:`
      varying vec2 uvLocal;
      void main(){
        uvLocal=position.xz;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      uniform float clock,fade;
      varying vec2 uvLocal;
      void main(){
        vec2 p=uvLocal;
        float radius=length(p*vec2(1.,.74));
        float wake=sin(radius*9.+sin(p.y*3.+clock)-clock*11.);
        float spine=abs(p.x+.96*sin(p.y*.8+clock*3.));
        float width=1.05+.59*sin(p.y*.55);
        float snake=(1.-smoothstep(width-.62,width+.62,spine))*(1.-smoothstep(3.,6.,abs(p.y)));
        float head=1.-smoothstep(1.21,1.91,length(p-vec2(0.,2.7)));
        vec2 gaze=vec2(abs(p.x)-.78,p.y-3.11);
        float eyes=exp(-length(gaze*vec2(.71,1.36))*6.);
        float froth=smoothstep(.57,1.,wake)*(1.-smoothstep(1.6,5.,radius));
        vec3 color=mix(vec3(.0,.002,.009),vec3(.11,.73,.87),froth*.64);
        color+=vec3(2.,1.02,.087)*eyes;
        gl_FragColor=vec4(color,fade*max(max(snake,head)*.94,froth*.42));
        #include <colorspace_fragment>
      }`,
  }))
  shadow.name='chiniUndertow'
  shadow.renderOrder=-4
  scene.add(body,spray,shadow)
  return (state,pose)=>{
    const {boss:b,lake:h,player,partner=player}=state
    const burst=pose && pose.descent>.135 && pose.descent<1
    const impact=!pose && state.status==='playing' && b.action==='pounce' &&
      (h.move==='mirror'||h.move==='doom'||h.move==='coil')
    // 破阵后以真身、逆鳞或龙珠投影为中心，直接用动作进度，暂停和中途重连无需补播。
    if(burst)uniforms.origin.value.set(0,-14.7)
    if(impact)uniforms.origin.value.set(b.x,b.z)
    const age=burst?(pose.descent-.135)/.865:impact?b.progress:-1
    // 着色器取两个遮罩的并集，独行时复用同一猎人的位置。
    uniforms.hunters.value.set(player.x,player.z,partner.x,partner.z)
    uniforms.power.value=burst?1:h.success?.53:h.move==='doom'?.93:.69
    uniforms.eruption.value=age
    body.visible=spray.visible=!reduced && age>=0 && age<1
    shadow.visible=!!pose && pose.descent<.38
    if(!shadow.visible)return
    shadow.material.uniforms.fade.value=1-T.MathUtils.smoothstep(pose.descent,.04,.38)
    shadow.rotation.y=.85
    shadow.position.set(0,level.value+.01,-15.6)
  }
}
