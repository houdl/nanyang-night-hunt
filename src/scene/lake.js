// 使用固定种子，让每次调整画布大小时的星空和岛屿保持稳定。
export function drawLake(canvas) {
  const ctx = canvas.getContext('2d')
  const { clientWidth: w, clientHeight: h } = canvas
  const ratio = Math.min(devicePixelRatio, 2)
  const width=Math.floor(w*ratio), height=Math.floor(h*ratio)
  if(!width || !height || (canvas.width===width && canvas.height===height && canvas.dataset.drawn))return
  canvas.width=width
  canvas.height=height
  canvas.dataset.drawn='true'
  ctx.scale(ratio, ratio)
  let seed = 8133
  function rand() {
    seed = seed * 16807 % 2147483647
    return seed / 2147483647
  }
  function circle(x, y, r, color) {
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
  }
  function wash(x, y, r, color) {
    const glow = ctx.createRadialGradient(x,y,0,x,y,r)
    glow.addColorStop(0,color)
    glow.addColorStop(1,'transparent')
    circle(x,y,r,glow)
  }
  const sky = ctx.createLinearGradient(0,0,0,h)
  for (const [k,v] of [[0,'#051527'],[.28,'#155462'],[.54,'#65b3ad'],[.64,'#c4dcaf'],[.65,'#408581'],[.85,'#0a3741'],[1,'#04121d']]) sky.addColorStop(k,v)
  ctx.fillStyle=sky
  ctx.fillRect(0,0,w,h)
  for(let i=0;i<480;i++) circle(rand()*w,rand()*h*.54,rand()**3*1.45,'#d3ede4aa')

  const mx=w*.5, my=h*.311, mr=h*.202
  wash(mx,my,h*.52,'#80fff877')
  wash(mx,my,mr*1.32,'#ffe99eca')
  circle(mx,my,mr,'#ffedbf')
  ctx.save()
  ctx.clip()
  for (let i=0;i<160;i++) circle(mx+(rand()-.5)*mr*2, my+(rand()-.5)*mr*2, mr*.27*rand(),'#e6ac6810')
  ctx.restore()

  for (let i=0;i<60;i++) {
    const x=rand()*w,y=(.22+rand()*.354)*h
    ctx.fillStyle='#b1f8ed1c'
    ctx.beginPath()
    ctx.ellipse(x,y,rand()*.18*w,rand()*.009*h,0,0,Math.PI*2)
    ctx.fill()
  }
  for (let layer=0;layer<4;layer++) {
    ctx.fillStyle=['#357678','#215861','#12404d','#0c303c'][layer]
    ctx.beginPath()
    ctx.moveTo(0,h*.65)
    for(let x=0;x<=w+3;x+=3) {
      const u=(x-w*.5)/h
      const y=.544+layer*.033-.12*Math.min(1,Math.abs(u*2))+.046*Math.sin(12*u+layer*7)+.022*Math.cos(29*u+layer*3)+rand()*.012
      ctx.lineTo(x,h*y)
    }
    ctx.lineTo(w,h*.65)
    ctx.fill()
  }

  function palm(x,y,size,lean,color) {
    ctx.save()
    ctx.translate(x,y)
    ctx.scale(size,size)
    ctx.rotate(lean)
    ctx.fillStyle=color
    ctx.beginPath()
    ctx.moveTo(-.046,0)
    ctx.quadraticCurveTo(.078,-.62,0,-1)
    ctx.quadraticCurveTo(.117,-.63,.047,0)
    ctx.fill()
    ctx.translate(0,-1)
    for(let i=0;i<12;i++) {
      ctx.rotate(.524)
      const len=.27+rand()*.29
      ctx.beginPath()
      ctx.moveTo(0,0)
      ctx.quadraticCurveTo(len*.61,-.138,len,.092)
      for(let j=10;j>=0;j--){
        const f=j*.091, b=.55*f*f-.43*f+.024
        ctx.lineTo(len*f,b+(j%3===1?-.041:rand()*.041))
      }
      ctx.fill()
    }
    ctx.restore()
  }
  // 岸边高脚屋与灯火
  for(const sign of [-1,1]){
    for(let i=0;i<11;i++) palm(mx+sign*h*(.255+.48*rand()),h*.65,h*(.064+.124*rand()),rand()-.5,'#082630')
    for(let i=0;i<6;i++){
      const x=mx+sign*h*(.212+i*.087), y=h*(.624+rand()*.014), unit=(.021+rand()*.032)*h
      ctx.save()
      ctx.translate(x,y)
      ctx.scale(unit,unit)
      ctx.fillStyle='#081923'
      ctx.fillRect(-1,-.6,2,.77)
      for (const a of [-.92,0,.92])ctx.fillRect(a,.1,.058,1.1)
      ctx.beginPath()
      ctx.moveTo(-1.36,-.54)
      ctx.lineTo(0,-1.5)
      ctx.lineTo(1.36,-.54)
      ctx.fill()
      for(let j=0;j<4;j++){
        if(rand()<.27)continue
        ctx.fillStyle='#ffc674'
        ctx.fillRect(-.72+j*.396,-.36,.16,.316)
        wash(-.67+j*.396,-.242,.42,'#ff98275e')
      }
      ctx.restore()
    }
  }
  // 水面倒影
  ctx.save()
  ctx.translate(0,1.3*h)
  ctx.scale(1,-1)
  ctx.globalAlpha=.38
  ctx.drawImage(canvas,0,0,w,h*.65)
  ctx.restore()
  for(let i=0;i<1800;i++){
    const x=rand()*w,y=(.651+rand()*.35)*h
    ctx.fillStyle=Math.abs(x-mx)<rand()*h*.24?'#ffde9e63':rand()>.5?'#081c2b77':'#7dbdbf3f'
    ctx.fillRect(x,y,rand()*h*.064,rand()*2)
  }
  for(const s of [-1,1]){
    palm(mx+s*w*.504,h*.75,h*.735,-s*.34,'#041926')
    palm(mx+s*w*.45,h*1.11,h*.376,-s*.33,'#041621')
  }
  const edge = ctx.createLinearGradient(0,0,w,0)
  for(const [k,c] of [[0,.92],[.25,.7],[.395,.05],[.605,.05],[.75,.74],[1,.93]])edge.addColorStop(k,'rgba(2,13,23,'+c+')')
  ctx.fillStyle=edge
  ctx.fillRect(0,0,w,h)
  const fade=ctx.createLinearGradient(0,.7*h,0,h)
  fade.addColorStop(0,'transparent')
  fade.addColorStop(1,'#03101bed')
  ctx.fillStyle=fade
  ctx.fillRect(0,.7*h,w,.3*h)
  for(let i=0;i<73;i++){
    const x=rand()*w,y=(.45+rand()*.45)*h
    wash(x,y,rand()*13,'#ffb52844')
    circle(x,y,rand()*1.85,'#ffe592c4')
  }
}
