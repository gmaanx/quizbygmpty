import {letters, sample, template, makeQuestion, normalizeImage, parseQuiz, decodeTable, startSession, tally} from './quiz.js'
import {icon} from './icons.js'
import {readStoredState, writeStoredState} from './storage.js'

const $ = q=>document.querySelector(q)
const escapeText = text=>String(text).replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]))
const shareAlphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const shareCodeRe=new RegExp(`^[${shareAlphabet}]{6}$`)
const shareTtlOptions=[1,3,7,14,30]
const shareMaxBytes=3_800_000
const maxImageDim=1400
const makeDeck=(id,name,questions,images={})=>({id,name,questions,images,marks:[],session:startSession(questions)})
const makeSample=()=>makeDeck('sample','Hệ Mặt Trời',sample.map(makeQuestion))
let state={decks:[],active:null,sound:false}
let deck=null
let booted=false
const modal=$('#modal')
const drawer=$('#drawer')
const listBtn=$('#list')
const homeView=$('#home')
const quizView=$('#quiz')
const stage=$('#stage')
const media=$('#media')
const mediaOpen=$('#media-open')
const choices=$('#choices')
const feedback=$('#feedback')
const prompt=$('#prompt')
let view='home'
let toastTimer, ctx

const isCloudAvailable=()=>location.protocol==='http:' || location.protocol==='https:'
function cleanShareCode(raw){
  let text=String(raw??'').trim()
  if(!text) return ''
  try{
    if(/^https?:\/\//i.test(text)){
      const u=new URL(text)
      text=u.searchParams.get('id') || u.searchParams.get('code') || u.pathname.split('/').pop() || ''
    }else if(/[?&](id|code)=/i.test(text)){
      const m=text.match(/[?&](?:id|code)=([^&#]+)/i)
      if(m) text=decodeURIComponent(m[1])
    }
  }catch{return ''}
  const cleaned=text.toUpperCase().replace(/[\s_-]+/g,'')
  return shareCodeRe.test(cleaned)?cleaned:''
}
const formatShareCode=code=>code.length===6?code.slice(0,3)+' '+code.slice(3):code
function imageBasename(raw){
  let s=String(raw??'').trim()
  if(!s || /^data:/i.test(s)) return ''
  if(s.startsWith('asset:')) s=s.slice(6)
  s=s.split(/[?#]/)[0]
  const seg=s.split(/[\\/]/).pop() || ''
  try{return decodeURIComponent(seg).trim().toLowerCase()}catch{return seg.trim().toLowerCase()}
}
function isUnresolvedLocalImage(raw){
  const s=String(raw??'').trim()
  if(!s) return false
  if(s.startsWith('asset:') || /^https?:\/\//i.test(s) || /^data:/i.test(s)) return false
  return true
}
function resolveImage(q,d=deck){
  const raw=String(q?.image??'').trim()
  if(!raw) return ''
  if(raw.startsWith('asset:')) return d?.images?.[raw.slice(6)] || ''
  return normalizeImage(raw)
}
function collectNeededImages(questions){
  const needed=new Set()
  for(const q of questions){
    if(isUnresolvedLocalImage(q.image)){
      const base=imageBasename(q.image)
      if(base) needed.add(base)
    }
  }
  return [...needed]
}
function fileToDataUrl(file){
  return new Promise((resolve,reject)=>{
    const reader=new FileReader()
    reader.onload=()=>resolve(String(reader.result||''))
    reader.onerror=()=>reject(new Error('read'))
    reader.readAsDataURL(file)
  })
}
function loadImageEl(src){
  return new Promise((resolve,reject)=>{
    const img=new Image()
    img.onload=()=>resolve(img)
    img.onerror=()=>reject(new Error('decode'))
    img.src=src
  })
}
async function compressImageFile(file){
  const orig=await fileToDataUrl(file)
  if(!/^data:image\//i.test(orig) || /^data:image\/(svg\+xml|gif);/i.test(orig)) return orig
  let img
  try{img=await loadImageEl(orig)}catch{return orig}
  const w=img.naturalWidth || img.width
  const h=img.naturalHeight || img.height
  if(!w || !h) return orig
  const scale=Math.min(1,maxImageDim/Math.max(w,h))
  const tw=Math.max(1,Math.round(w*scale))
  const th=Math.max(1,Math.round(h*scale))
  const canvas=document.createElement('canvas')
  canvas.width=tw; canvas.height=th
  const g=canvas.getContext('2d')
  if(!g) return orig
  g.drawImage(img,0,0,tw,th)
  let best=orig
  try{
    const webp=canvas.toDataURL('image/webp',0.82)
    if(webp.startsWith('data:image/webp;') && webp.length<best.length) best=webp
  }catch{}
  if(!best.startsWith('data:image/webp;') && (file.type!=='image/png' || scale<1 || orig.length>250_000)){
    try{
      const jc=document.createElement('canvas')
      jc.width=tw; jc.height=th
      const jg=jc.getContext('2d')
      if(jg){
        jg.fillStyle='#ffffff'
        jg.fillRect(0,0,tw,th)
        jg.drawImage(img,0,0,tw,th)
        const jpg=jc.toDataURL('image/jpeg',0.84)
        if(jpg.startsWith('data:image/jpeg;') && jpg.length<best.length) best=jpg
      }
    }catch{}
  }
  return best
}
function addImageFilesToMap(fileMap,fileList){
  for(const f of fileList || []){
    if(!f?.name) continue
    const base=f.name.trim().toLowerCase()
    if(/\.(png|jpe?g|webp|gif|avif|bmp|svg)$/i.test(base) || f.type?.startsWith('image/')){
      fileMap.set(base,f)
    }
  }
}
async function attachImagesToQuestions(questions,existingImages,fileMap){
  const images={...(existingImages||{})}
  const keyByBase=new Map()
  const usedKeys=new Set(Object.keys(images))
  let matched=0
  const missingSet=new Set()
  for(const q of questions){
    if(!isUnresolvedLocalImage(q.image)) continue
    const base=imageBasename(q.image)
    if(!base) continue
    const file=fileMap.get(base)
    if(!file){missingSet.add(base);continue}
    let key=keyByBase.get(base)
    if(!key){
      let candidate=base.replace(/[^\w.-]+/g,'_').replace(/^\.+/,'').slice(0,100) || 'img'
      if(candidate==='__proto__' || candidate==='constructor' || candidate==='prototype') candidate='img_'+candidate
      const stem=candidate
      let n=2
      while(usedKeys.has(candidate)) candidate=`${stem.slice(0,92)}_${n++}`
      images[candidate]=await compressImageFile(file)
      usedKeys.add(candidate)
      keyByBase.set(base,candidate)
      key=candidate
    }
    q.image='asset:'+key
    matched++
  }
  return {matched,uniqueMatched:keyByBase.size,missing:[...missingSet],images}
}
function formatBytes(bytes){
  if(bytes<1024) return bytes+' B'
  if(bytes<1024*1024) return (bytes/1024).toFixed(bytes<102400?1:0).replace('.',',')+' KB'
  return (bytes/(1024*1024)).toFixed(2).replace('.',',')+' MB'
}
function formatExpiry(ts){
  if(!Number.isFinite(ts)) return ''
  const diff=Math.max(0,ts-Date.now())
  const hours=Math.round(diff/3600000)
  const rel=hours<1?'sắp hết hạn':hours<24?`còn ${hours} giờ`:`còn ${Math.ceil(diff/86400000)} ngày`
  try{
    const dt=new Intl.DateTimeFormat('vi-VN',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'}).format(new Date(ts))
    return `Hết hạn ${dt} (${rel})`
  }catch{return rel}
}
function renderQrSvg(qr,code){
  if(!qr || !Number.isInteger(qr.size) || qr.size<21 || qr.size>177) return ''
  if(typeof qr.bits!=='string' || qr.bits.length!==qr.size*qr.size || !/^[01]+$/.test(qr.bits)) return ''
  const n=qr.size, pad=2, total=n+pad*2
  let d=''
  for(let y=0;y<n;y++){
    const row=y*n
    for(let x=0;x<n;x++){
      if(qr.bits[row+x]==='1') d+=`M${x+pad} ${y+pad}h1v1h-1z`
    }
  }
  return `<svg class="qr-svg" viewBox="0 0 ${total} ${total}" role="img" aria-label="Mã QR mở khóa bộ đề ${escapeText(code)}" shape-rendering="crispEdges"><rect width="${total}" height="${total}" fill="#ffffff"/><path d="${d}" fill="#122f1e"/></svg>`
}
function downloadQrPng(qr,code,name){
  if(!qr || !Number.isInteger(qr.size) || typeof qr.bits!=='string') return
  const size=512, topPad=36, bottomArea=78, qrBox=size-topPad-bottomArea
  const n=qr.size, quiet=2, cell=Math.floor(qrBox/(n+quiet*2))
  const actual=cell*(n+quiet*2)
  const ox=Math.floor((size-actual)/2), oy=topPad+Math.floor((qrBox-actual)/2)
  const canvas=document.createElement('canvas')
  canvas.width=size; canvas.height=size
  const g=canvas.getContext('2d')
  if(!g) return
  g.fillStyle='#ffffff'
  g.fillRect(0,0,size,size)
  g.fillStyle='#122f1e'
  for(let y=0;y<n;y++){
    for(let x=0;x<n;x++){
      if(qr.bits[y*n+x]==='1') g.fillRect(ox+(x+quiet)*cell,oy+(y+quiet)*cell,cell,cell)
    }
  }
  g.textAlign='center'
  g.textBaseline='middle'
  g.font='700 28px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'
  g.fillText(formatShareCode(code),size/2,size-46)
  g.fillStyle='#51664e'
  g.font='400 14px Manrope, system-ui, sans-serif'
  const label=String(name||'').slice(0,44)
  if(label) g.fillText(label,size/2,size-20)
  canvas.toBlob(blob=>{
    if(!blob) return
    const a=document.createElement('a')
    a.href=URL.createObjectURL(blob)
    a.download=`QR-${code}.png`
    document.body.append(a)
    a.click()
    a.remove()
    setTimeout(()=>URL.revokeObjectURL(a.href),5000)
  },'image/png')
}
async function copyText(text,okMsg){
  try{
    if(navigator.clipboard?.writeText){
      await navigator.clipboard.writeText(text)
      notify(okMsg)
      return
    }
  }catch{}
  try{
    const ta=document.createElement('textarea')
    ta.value=text
    ta.setAttribute('readonly','')
    ta.style.cssText='position:fixed;opacity:0;pointer-events:none'
    document.body.append(ta)
    ta.select()
    const ok=document.execCommand('copy')
    ta.remove()
    if(ok){notify(okMsg);return}
  }catch{}
  notify('Không thể sao chép tự động. Hãy sao chép thủ công.')
}
function buildSharePayload(d){
  const used={}
  for(const q of d.questions){
    if(typeof q.image==='string' && q.image.startsWith('asset:')){
      const k=q.image.slice(6)
      if(d.images?.[k]) used[k]=d.images[k]
    }
  }
  const questions=d.questions.map(q=>({
    text:q.text,choices:q.choices,key:q.key,explain:q.explain||'',image:q.image||''
  }))
  return {name:d.name,questions,images:used}
}
function notify(message){
  const toast=$('#toast')
  toast.textContent=message
  toast.hidden=false
  clearTimeout(toastTimer)
  toastTimer=setTimeout(()=>toast.hidden=true,4000)
}
function save(){
  if(!booted) return
  writeStoredState(state).then(ok=>{
    if(!ok) notify('Trình duyệt không lưu được tiến độ. Hãy giữ lại tệp đề gốc.')
  })
}
function showSound(){
  const title=state.sound?'Tắt âm thanh':'Bật âm thanh'
  const svg=icon(state.sound?'sound':'mute',22)
  document.querySelectorAll('[data-action="sound"]').forEach(btn=>{
    btn.innerHTML=svg
    btn.title=title
    btn.setAttribute('aria-label',title)
  })
}
function play(correct){
  if(!state.sound) return
  try{
    ctx??=new AudioContext()
    if(ctx.state==='suspended') ctx.resume()
    ;(correct?[523,659,784]:[330,262]).forEach((f,i)=>{
      const now=ctx.currentTime+i*.085
      const osc=ctx.createOscillator(),gain=ctx.createGain()
      osc.frequency.value=f
      gain.gain.setValueAtTime(.001,now)
      gain.gain.exponentialRampToValueAtTime(.072,now+.012)
      gain.gain.exponentialRampToValueAtTime(.001,now+.26)
      osc.connect(gain).connect(ctx.destination)
      osc.start(now);osc.stop(now+.27)
    })
  } catch {}
}
function current(){return deck.questions[deck.session.order[deck.session.position]]}
function hasMark(i){return deck.marks.includes(deck.session.order[i])}
function updateMark(){
  const marked=hasMark(deck.session.position)
  const btn=$('.bookmark')
  btn.setAttribute('aria-pressed',String(marked))
  btn.title=marked?'Bỏ đánh dấu':'Đánh dấu câu hỏi'
  btn.setAttribute('aria-label', btn.title)
  $('#mark-label').textContent=marked?'Đã đánh dấu':'Đánh dấu'
}
function overview(){
  const s=deck.session, total=s.order.length
  const {right,wrong,left}=tally(deck)
  $('#correct').textContent=right
  $('#wrong').textContent=wrong
  const p=$('#progress')
  p.setAttribute('aria-label',`Đã trả lời ${right+wrong} trên ${total} câu`)
  p.setAttribute('role','img')
  if(total<=40){
    p.innerHTML=s.picks.map((a,i)=>{
      const cls=a===null?'':a===deck.questions[s.order[i]].key?' done':' missed'
      return `<span class="segment${cls}${i===s.position?' current':''}"></span>`
    }).join('')
  }else{
    p.innerHTML=`<div class="track"><div class="track-fill" style="width:${100*(total-left)/total}%"></div></div><div class="tick" style="left:calc(${100*s.position/total}% - 1px)"></div>`
  }
  const prevBtn=$('#prev'), nextBtn=$('#next')
  prevBtn.disabled=s.position===0
  if(prevBtn.disabled) resetLiquid(prevBtn)
  const end=s.position===total-1
  const waiting=end && left===1 && s.picks[s.position]===null
  nextBtn.disabled=waiting
  if(nextBtn.disabled) resetLiquid(nextBtn)
  let label='Câu tiếp'
  if(waiting || (!left && (!s.finished || end))) label='Xem kết quả'
  else if(end && left) label='Câu chưa làm'
  if(nextBtn.dataset.label!==label){
    nextBtn.dataset.label=label
    setBtnHTML(nextBtn,label+icon('next'))
  }
  updateMark()
}
function render(focus=false) {
  const s=deck.session, q=current(), pos=s.position
  const name=(deck.backup?'Ôn câu sai · ':'')+deck.name
  $('#deck-name').textContent=name
  $('.deck-picker').setAttribute('aria-label',name+', đổi đề')
  document.title=name
  $('#number').innerHTML='CÂU '+String(pos+1).padStart(2,'0')+' <span>/ '+String(s.order.length).padStart(2,'0')+'</span>'
  prompt.textContent=q.text
  const len=q.text.length
  const size=len>240?'passage':len>115?'long':len>60?'medium':''
  $('.question').className=('question '+size).trim()
  $('#copy').classList.remove('appear')
  void $('#copy').offsetWidth
  $('#copy').classList.add('appear')
  const imgSrc=resolveImage(q)
  stage.classList.toggle('has-media',Boolean(imgSrc))
  stage.classList.remove('media-wide')
  if(imgSrc){
    media.hidden=false
    mediaOpen.hidden=false
    media.innerHTML=`<button type="button" class="media-trigger" data-action="zoom" aria-label="Phóng to hình ảnh câu hỏi"><img alt="Hình minh họa cho câu ${pos+1}"></button>`
    const img=media.querySelector('img')
    img.onload=()=>{
      if(!img.isConnected) return
      const isWide=img.naturalWidth/Math.max(1,img.naturalHeight)>=1.9
      if(stage.classList.contains('media-wide')!==isWide){
        stage.classList.toggle('media-wide',isWide)
        fitChoices()
      }
    }
    img.onerror=()=>{
      if(!img.isConnected) return
      mediaOpen.hidden=true
      const hint=imgSrc.startsWith('file:///') && location.protocol!=='file:'
        ?'Trình duyệt chặn mở đường dẫn ổ đĩa khi chạy qua web. Hãy mở trực tiếp TracNghiem.html, hoặc bấm Chia sẻ / Nhập lại đề kèm thư mục ảnh.'
        :imgSrc
      media.innerHTML=`<div class="media-error">${icon('image',28)}<strong>Không tải được hình ảnh</strong><small>${escapeText(hint)}</small></div>`
    }
    img.src=imgSrc
  }else{
    media.hidden=true
    mediaOpen.hidden=true
    media.innerHTML=''
  }
  choices.innerHTML=q.choices.map((answer,i)=>`
    <button class="choice appear" data-choice="${i}" style="--i:${i}" aria-label="${letters[i]}. ${escapeText(answer)}">
      <span class="badge">${letters[i]}</span>
      <span class="choice-text">${escapeText(answer)}</span>
      <span class="choice-action">Chọn</span>
    </button>`).join('')
  for(const card of choices.children){
    card.addEventListener('pointermove',e=>{if(e.pointerType==='mouse' && !card.classList.contains('active')) highlight(card)})
    card.addEventListener('pointerleave',()=>{if(document.activeElement!==card) card.classList.remove('active')})
    card.addEventListener('focus',()=>highlight(card))
    card.addEventListener('blur',()=>card.classList.remove('active'))
  }
  if(s.picks[pos]===null) {
    feedback.hidden=true
    feedback.innerHTML=''
  } else reveal()
  fitChoices()
  overview()
  if(focus) {
    prompt.focus({preventScroll:true})
    window.scrollTo({top:0,behavior:'instant'})
  }
}
// Match the grid to the rendered text, including explicit line breaks and zoom.
// Measure all four alternatives at the same width before choosing a layout.
function countLines(node) {
  const style=getComputedStyle(node)
  const height=node.offsetHeight-parseFloat(style.paddingTop)-parseFloat(style.paddingBottom)
  return Math.round(height/parseFloat(style.lineHeight))
}
function fitChoices(){
  const labels=[...choices.querySelectorAll('.choice-text')]
  if(!deck || !labels.length || !choices.clientWidth) return
  const sideMedia=stage.classList.contains('has-media') && !stage.classList.contains('media-wide')
  const longPrompt=current().text.length>175 || countLines(prompt)>=4
  if(!sideMedia){
    choices.dataset.layout='cards'
    if(!longPrompt && labels.every(node=>countLines(node)<=2)) return
  }
  choices.dataset.layout='pairs'
  if(choices.clientWidth<(sideMedia?440:630) || labels.some(node=>countLines(node)>3)){
    choices.dataset.layout='rows'
  }
}
let lastWidth=0
const resizeObserver=new ResizeObserver(([entry])=>{
  if(entry.contentRect.width===lastWidth) return
  lastWidth=entry.contentRect.width
  fitChoices()
})
resizeObserver.observe(choices)
document.fonts.ready.then(fitChoices)

function highlight(target){
  if(deck.session.picks[deck.session.position]!==null) return
  for(const card of choices.children) card.classList.toggle('active',card===target)
}
function reveal(){
  const q=current(), s=deck.session, pick=s.picks[s.position], right=q.key===pick
  Array.from(choices.children).forEach((card,i)=>{
    card.classList.remove('active')
    card.classList.add('set')
    card.setAttribute('aria-disabled','true')
    const tag=card.querySelector('.choice-action')
    tag.innerHTML=''
    if(i===q.key){
      card.classList.add('good')
      tag.innerHTML=icon('check',18)+'<span>'+(right?'Chính xác':'Đáp án đúng')+'</span>'
    }else if(i===pick){
      card.classList.add('bad')
      tag.innerHTML=icon('close',17)+'<span>Bạn chọn</span>'
    }
    card.setAttribute('aria-label',letters[i]+'. '+q.choices[i]+(i===q.key?', đáp án đúng':'')+(i===pick?', bạn đã chọn':''))
  })
  const title=right?'Chính xác!':`Chưa đúng. Đáp án đúng là ${letters[q.key]}.`
  feedback.innerHTML=icon('bulb',24)+`<div><h2 class="feedback-head ${right?'correct':'wrong'}">${title}</h2><p>${escapeText(q.explain||('Đáp án '+letters[q.key]+' — '+q.choices[q.key]))}</p></div>`
  feedback.hidden=false
}
function choose(i){
  const s=deck.session
  if(s.picks[s.position]!==null || ![0,1,2,3].includes(i)) return
  s.picks[s.position]=i
  play(i===current().key)
  reveal()
  overview()
  save()
  requestAnimationFrame(()=>{
    const box=feedback.getBoundingClientRect()
    if(box.bottom>innerHeight-86){
      const more=Math.min(box.top-16,box.bottom-innerHeight+98)
      if(more>0) window.scrollBy({top:more,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'})
    }
  })
}
function hasDeckProgress(d){
  if(!d) return false
  return d.session.order.length-tally(d).left>0 || d.session.position>0 || d.marks.length>0 || Boolean(d.backup)
}
function renderHome(){
  document.title='Trắc nghiệm'
  if(!deck){
    $('#resume-card').innerHTML=`
      <div class="resume-top"><span>Chưa có bộ đề</span><span>0 bộ đề</span></div>
      <h2 class="resume-name" id="resume-name">Bắt đầu với bộ đề của bạn</h2>
      <div class="resume-stats"><span class="stat">Nhập tệp CSV, TSV hoặc dán trực tiếp từ Excel để tạo bộ câu hỏi mới.</span></div>
      <div class="resume-actions">
        <button type="button" class="btn pill-light" data-action="import">${icon('upload',18)}Nhập đề mới</button>
        <button type="button" class="plain" data-action="sample">${icon('reload',17)}Khôi phục đề mẫu</button>
      </div>`
    $('#decks-count').textContent='0 bộ đề'
    $('#home-decks').innerHTML=`<li><button type="button" class="deck-add" data-action="import">${icon('plus',24)}<span>Nhập bộ đề mới</span><small>CSV, TSV hoặc dán từ Excel</small></button></li>`
    hydrateLiquid($('#resume-card'))
    return
  }
  const activeIdx=state.decks.indexOf(deck)
  const total=deck.session.order.length
  const {right,wrong,left}=tally(deck)
  const done=total-left
  const started=done>0 || deck.session.position>0
  const canReset=hasDeckProgress(deck)
  const pct=total?Math.round(done/total*100):0
  const activeTitle=(deck.backup?'Ôn câu sai · ':'')+deck.name
  const statusLabel=!left?'Đã hoàn thành':started?'Đang làm dở':'Sẵn sàng ôn tập'
  const posLabel=!left?`${done}/${total} câu`:started?`Câu ${String(deck.session.position+1).padStart(2,'0')} / ${String(total).padStart(2,'0')}`:`0 / ${total} câu`
  const primaryLabel=!left?'Xem kết quả':started?'Tiếp tục ôn tập':'Bắt đầu ôn tập'
  const marks=deck.marks.length?`<span class="stat">${icon('bookmark',16)}${deck.marks.length} đánh dấu</span>`:''
  const stats=done
    ?`<span class="stat stat-good">${icon('checkCircle',17)}${right} đúng</span><span class="stat stat-bad">${icon('xCircle',17)}${wrong} sai</span>${marks}`
    :`<span class="stat">${deck.id==='sample'?'Đề mẫu có sẵn':'Bộ đề đã lưu'} · Chưa làm câu nào</span>${marks}`
  const retryWrong=!left && wrong
    ?`<button type="button" class="plain" data-action="retry">Ôn ${wrong} câu sai</button>`
    :''
  const resetBtn=canReset
    ?`<button type="button" class="plain" data-reset="${activeIdx}" title="Reset trạng thái câu hỏi">${icon('reload',17)}Reset</button>`
    :''
  const backOrig=deck.backup && !(!left && wrong)
    ?'<button type="button" class="plain" data-action="restore">Về đề gốc</button>'
    :''
  $('#resume-card').innerHTML=`
    <div class="resume-top"><span>${statusLabel}</span><span>${posLabel}</span></div>
    <h2 class="resume-name" id="resume-name">${escapeText(activeTitle)}</h2>
    <div class="resume-track" aria-hidden="true"><div class="resume-fill" style="--pc:${pct}%"></div></div>
    <div class="resume-stats">${stats}</div>
    <div class="resume-actions">
      <button type="button" class="btn pill-light" data-action="resume">${primaryLabel}${icon('next',18)}</button>
      <button type="button" class="plain" data-share="${activeIdx}">${icon('qr',17)}Chia sẻ</button>
      ${retryWrong}${resetBtn}${backOrig}
      <button type="button" class="plain resume-delete" data-remove="${activeIdx}">${icon('trash',17)}Xóa đề</button>
    </div>`
  $('#decks-count').textContent=`${state.decks.length} bộ đề`
  const now=Date.now()
  const cards=state.decks.map((d,i)=>{
    const count=d.session.order.length, t=tally(d), answered=count-t.left
    const progress=count?Math.round(answered/count*100):0
    const isActive=d===deck
    const activeCode=d.share && d.share.expiresAt>now?` · ${escapeText(d.share.code)}`:''
    const tag=(isActive?'Đang mở':d.id==='sample'?'Đề mẫu':`${count} câu`)+(d.backup?' · Ôn câu sai':'')+activeCode
    const meta=!t.left?`Hoàn thành · ${t.right}/${count}`:answered?`Đã làm ${answered}/${count}`:d.session.position>0?`Đang ở câu ${d.session.position+1}/${count}`:`Chưa làm · ${count} câu`
    const trailing=answered
      ?`<span class="deck-card-nums"><span class="correct">${icon('checkCircle',15)}${t.right}</span><span class="wrong">${icon('xCircle',15)}${t.wrong}</span></span>`
      :`<span class="deck-go" aria-hidden="true">Mở${icon('next',16)}</span>`
    return `<li><article class="deck-card${isActive?' is-active':''}">
      <div class="deck-card-top">
        <span class="deck-tag">${tag}</span>
        <div class="deck-card-actions">
          <button type="button" class="icon-btn deck-share" data-share="${i}" aria-label="Chia sẻ mã ID và QR ${escapeText(d.name)}" title="Chia sẻ mã ID & QR">${icon('qr',17)}</button>
          ${hasDeckProgress(d)?`<button type="button" class="icon-btn deck-reset" data-reset="${i}" aria-label="Reset trạng thái ${escapeText(d.name)}" title="Reset trạng thái câu hỏi">${icon('reload',17)}</button>`:''}
          <button type="button" class="icon-btn deck-delete" data-remove="${i}" aria-label="Xóa ${escapeText(d.name)}">${icon('trash',18)}</button>
        </div>
      </div>
      <h3><button type="button" class="deck-open" data-deck="${i}">${escapeText(d.name)}</button></h3>
      <div class="deck-card-foot">
        <div class="mini-track" aria-hidden="true"><div class="mini-fill" style="--pc:${progress}%"></div></div>
        <div class="deck-card-meta"><span>${meta}</span>${trailing}</div>
      </div>
    </article></li>`
  }).join('')
  $('#home-decks').innerHTML=cards+`<li><button type="button" class="deck-add" data-action="import">${icon('plus',24)}<span>Nhập bộ đề mới</span><small>CSV, TSV hoặc dán từ Excel</small></button></li>`
  hydrateLiquid($('#resume-card'))
}
function showView(nextView,focus=true,syncHash=true){
  view=nextView==='quiz' && deck?'quiz':'home'
  const isHome=view==='home'
  homeView.hidden=!isHome
  quizView.hidden=isHome
  if(syncHash){
    try{
      const want=isHome?'#home':'#quiz'
      if(location.hash!==want && !(isHome && !location.hash)) location.hash=want
    }catch{}
  }
  if(isHome){
    renderHome()
    if(focus){
      $('#home-title').focus({preventScroll:true})
      window.scrollTo({top:0,behavior:'instant'})
    }
  }else render(focus)
}
let displayTransitionSupport
function canTransitionDisplay(){
  if(displayTransitionSupport!==undefined) return displayTransitionSupport
  if(!CSS?.supports?.('transition-behavior','allow-discrete') || !document.body) return false
  const probe=document.createElement('div')
  probe.style.cssText='transition:display 1s allow-discrete !important;display:block;'
  document.body.append(probe)
  getComputedStyle(probe).display
  probe.style.display='none'
  displayTransitionSupport=getComputedStyle(probe).display==='block'
  probe.remove()
  return displayTransitionSupport
}
const supportsTopLayerExit=()=>Boolean(CSS?.supports?.('overlay','auto') && canTransitionDisplay())
async function closeDrawer(instant=false){
  if(!drawer.open) return
  listBtn?.setAttribute('aria-expanded','false')
  if(instant || waterReduced()){
    drawer.removeAttribute('data-closing')
    drawer.close()
    return
  }
  if(!supportsTopLayerExit()){
    if(drawer.hasAttribute('data-closing')) return
    drawer.setAttribute('data-closing','')
    const anims=drawer.getAnimations({subtree:true})
    if(anims.length) await Promise.race([Promise.allSettled(anims.map(a=>a.finished)),new Promise(r=>setTimeout(r,450))])
    if(!drawer.hasAttribute('data-closing')) return
    drawer.removeAttribute('data-closing')
  }
  drawer.close()
}
function go(pos){
  if(pos<0 || pos>=deck.session.order.length) return
  if(modal.open) modal.close()
  if(drawer.open) closeDrawer()
  deck.session.position=pos
  save()
  if(view!=='quiz') showView('quiz',true)
  else render(true)
}
function next(){
  const s=deck.session, end=s.position===s.order.length-1
  if(!s.picks.includes(null) && (!s.finished||end)) return results()
  if(!end) return go(s.position+1)
  const idx=s.picks.indexOf(null)
  if(idx===s.position) return notify('Hãy chọn một đáp án để hoàn thành bài.')
  if(idx>=0) go(idx)
}
function dialog(title, content, style=''){
  if(drawer.open) closeDrawer(true)
  modal.className=style
  $('#panel').innerHTML=`<div class="modal-head line"><h2 id="modal-title">${escapeText(title)}</h2><button type="button" data-action="close" class="icon-btn" aria-label="Đóng">${icon('close',24)}</button></div>`+content
  hydrateLiquid($('#panel'))
  if(!modal.open) modal.showModal()
  else modal.querySelector('[data-action=close]').focus({preventScroll:true})
  modal.scrollTop=0
}
function zoomImage(){
  if(!deck) return
  const q=current(), src=resolveImage(q)
  if(!src) return
  dialog(`Hình minh họa · Câu ${deck.session.position+1}`,`<div class="lightbox-frame"><img alt="Hình minh họa cho câu ${deck.session.position+1}"></div>`,'lightbox')
  $('#panel img').src=src
}
function questionList(filter='all'){
  const {order,position,picks}=deck.session
  const groups=[['all','Tất cả'],['open','Chưa làm'],['wrong','Sai'],['marked','Đã đánh dấu']]
  const nums=order.map((index,i)=>{
    const picked=picks[i], marked=hasMark(i)
    const status=picked==null?'open':picked===deck.questions[index].key?'right':'wrong'
    if(filter!=='all' && filter!==status && !(filter==='marked'&&marked)) return ''
    const label=({open:'chưa làm',right:'đúng',wrong:'sai'})[status]
    return `<button class="tile ${status}${position===i?' here':''}" data-jump="${i}" aria-label="Câu ${i+1}, ${label}${marked?', đã đánh dấu':''}" title="${escapeText(deck.questions[index].text)}">${i+1}${marked?icon('bookmark',12):''}</button>`
  }).join('')
  const empty={open:'Bạn đã làm hết các câu.',wrong:'Chưa có câu sai.',marked:'Chưa có câu nào được đánh dấu.'}
  const done=picks.filter(v=>v!==null).length
  $('#drawer-panel').innerHTML=`
    <div class="modal-head line"><h2 id="drawer-title">Danh sách câu hỏi</h2><button type="button" data-action="close-drawer" class="icon-btn" aria-label="Đóng">${icon('close',24)}</button></div>
    <p class="sub">${escapeText(deck.name)} · Đã làm ${done}/${order.length} câu</p>
    <div class="tabs">${groups.map(([key,name])=>`<button type="button" class="tab" data-filter="${key}" aria-pressed="${key===filter}">${name}</button>`).join('')}</div>
    <div class="drawer-body">${nums?`<div class="matrix">${nums}</div>`:`<p class="empty">${empty[filter]}</p>`}</div>
    <div class="foot line">
      <button class="plain" data-action="restart">${icon('reload')} Làm lại</button>
      ${done===order.length?'<button class="btn primary" data-action="results">Xem kết quả</button>':'<button class="btn primary" data-action="close-drawer">Tiếp tục</button>'}
    </div>`
  hydrateLiquid(drawer)
  if(modal.open) modal.close()
  drawer.removeAttribute('data-closing')
  if(!drawer.open){
    drawer.showModal()
    listBtn?.setAttribute('aria-expanded','true')
  }
}
function results(){
  const {right,wrong,left}=tally(deck)
  if(left) return questionList('open')
  deck.session.finished=true
  save()
  dialog('Kết quả ôn tập',`
    <section class="score">
      <div class="score-ring${right+wrong>999?' many':right+wrong>99?' hundreds':''}" style="--pc:${right/(right+wrong)*100}%"><div>${right}<span>/${right+wrong}</span></div></div>
      <h3>${wrong?'Bạn đã hoàn thành đề!':'Đúng tất cả các câu!'}</h3>
      <p class="sub">${escapeText(deck.name)}</p>
      <div class="row"><span class="count correct">${icon('checkCircle')}${right} đúng</span><span class="count wrong">${icon('xCircle')}${wrong} sai</span></div>
    </section>
    <div class="result-actions">
      ${wrong?'<button class="btn primary" data-action="retry">Ôn lại '+wrong+' câu sai</button>':''}
      <button class="btn ${wrong?'outline':'primary'}" data-action="again">Làm lại toàn bộ đề</button>
      <button class="plain" data-action="list">Xem lại từng câu</button>
      ${deck.backup?'<button class="plain" data-action="restore">Về kết quả đề gốc</button>':''}
    </div>
  `)
}
function restart(){
  dialog('Làm lại toàn bộ đề?',`
    <p class="sub">Tiến độ của đề “${escapeText(deck.name)}” sẽ được đặt lại. Những câu đã đánh dấu vẫn được giữ.</p>
    <div class="foot row"><button class="btn outline" data-action="close">Hủy</button><button class="btn primary" data-action="again">Làm lại</button></div>
  `)
}
function resetDeck(i){
  const d=state.decks[i]
  if(!d) return
  dialog('Reset trạng thái câu hỏi?',`
    <p class="sub">Toàn bộ đáp án đã chọn, vị trí câu hiện tại và câu đã đánh dấu của đề “${escapeText(d.name)}” sẽ được đặt lại về ban đầu.</p>
    <div class="foot row"><button class="btn outline" data-action="close">Hủy</button><button class="btn primary" data-confirm-reset="${i}">Reset</button></div>
  `)
}
function confirmReset(i){
  const d=state.decks[i]
  if(!d) return
  d.session=startSession(d.questions)
  d.marks=[]
  delete d.backup
  save()
  modal.close()
  if(view==='home') renderHome()
  else if(d===deck) render(true)
  notify('Đã reset trạng thái câu hỏi.')
}
function again(){
  deck.session=startSession(deck.questions)
  delete deck.backup
  go(0)
}
function retry(){
  const s=deck.session
  const missed=s.order.filter((q,i)=>s.picks[i]!==deck.questions[q].key)
  if(!missed.length) return
  deck.backup??=s
  deck.session=startSession(deck.questions,missed)
  go(0)
}
function restore(){
  if(!deck.backup) return
  deck.session=deck.backup
  delete deck.backup
  go(deck.session.position)
  results()
}
function selectDeck(){
  const decks=state.decks.map((d,i)=>{
    const total=d.session.order.length, done=total-tally(d).left
    return `<div class="deck-row${d===deck?' selected':''}">
      <button type="button" data-deck="${i}" class="row">
        <span class="deck-copy">${escapeText(d.name)}<small>${d.id==='sample'?'Đề mẫu · ':''}${d.backup?'Ôn câu sai · ':''}${done===total?'Đã hoàn thành '+total+' câu':(done?'Đã làm '+done+'/'+total+' câu':total+' câu')}${d===deck?' · Đang mở':''}</small></span>
      </button>
      <button class="icon-btn delete" data-remove="${i}" aria-label="Xóa ${escapeText(d.name)}">${icon('trash')}</button>
    </div>`
  }).join('')
  const leftAction=deck
    ?(deck.backup?'<button class="plain" data-action="restore">Về đề gốc</button>':'<button class="plain" data-action="restart">'+icon('reload')+' Làm lại đề</button>')
    :'<button class="plain" data-action="sample">'+icon('reload')+' Khôi phục đề mẫu</button>'
  dialog('Chọn đề',`
    <p class="sub">Đề và tiến độ được lưu trên trình duyệt này.</p>
    ${decks?`<div class="deck-list">${decks}</div>`:'<p class="empty">Chưa có bộ đề nào.</p>'}
    <div class="foot line">${leftAction}
    <button class="btn primary" data-action="import">${icon('upload')}Nhập đề</button></div>`)
}
function openDeck(d){
  if(!d) return
  deck=d
  state.active=d.id
  go(d.session.position)
  if(d.session.finished) results()
}
function removeDeck(i){
  const d=state.decks[i]
  if(!d) return
  const backAction=view==='home'?'close':'decks'
  dialog('Xóa đề?',`<p class="sub">Đề “${escapeText(d.name)}” và toàn bộ tiến độ của đề này sẽ bị xóa khỏi trình duyệt.</p>
    <div class="foot row"><button class="btn outline" data-action="${backAction}">Hủy</button><button class="btn danger" data-delete="${i}">Xóa đề</button></div>`)
}
function confirmRemove(i){
  const d=state.decks[i]
  if(!d) return
  const wasCurrent=deck===d
  state.decks.splice(i,1)
  if(wasCurrent) {
    deck=state.decks[0] || null
    state.active=deck?.id || null
  }
  save()
  if(!deck){
    modal.close()
    showView('home',true)
    notify('Đã xóa bộ đề.')
    return
  }
  if(view==='home'){
    modal.close()
    renderHome()
    notify('Đã xóa bộ đề.')
    return
  }
  if(wasCurrent) render()
  selectDeck()
}
function restoreSample(){
  const existing=state.decks.find(d=>d.id==='sample')
  if(existing){
    deck=existing
    state.active=existing.id
  }else{
    const d=makeSample()
    state.decks.push(d)
    deck=d
    state.active=d.id
  }
  save()
  modal.close()
  renderHome()
  notify('Đã khôi phục đề mẫu.')
}
function importForm(){
  dialog('Nhập đề',`
    <p class="sub">Chọn tệp CSV, TSV hoặc dán bảng từ Excel hay Google Sheets.</p>
    <div class="format">
      <strong>Thứ tự các cột</strong>
      <p>Câu hỏi, A, B, C, D, Đáp án đúng, Giải thích, Hình ảnh</p>
      <p class="sub">Điền A, B, C hoặc D vào cột đáp án đúng. Có thể bỏ trống giải thích và hình ảnh (URL, data URI hoặc đường dẫn tệp ảnh).</p>
      <button class="plain" data-action="download">${icon('download',18)}Tải CSV mẫu</button>
    </div>
    <div class="tabs">
      <button class="tab" id="file-tab" aria-pressed="true">${icon('file',18)}Chọn tệp</button>
      <button class="tab" id="paste-tab" aria-pressed="false">${icon('keyboard',18)}Dán dữ liệu</button>
    </div>
    <input type="file" id="file" accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain" hidden>
    <button type="button" id="drop">${icon('upload',25)}<span id="filename">Kéo thả tệp hoặc bấm để chọn</span><small>CSV, TSV, TXT · Tối đa 3 MB</small></button>
    <textarea id="paste" aria-label="Dán bảng câu hỏi" placeholder="Dán các hàng đã sao chép từ bảng tính vào đây…" rows="4" spellcheck="false" hidden></textarea>
    <div class="attach-box" id="import-attach">
      <div class="attach-head">
        <strong>Ảnh minh họa đính kèm</strong>
        <span class="attach-opt">Tùy chọn</span>
      </div>
      <p class="attach-hint">Nếu CSV có cột Hình ảnh trỏ tới ảnh trên máy, chọn kèm ảnh hoặc thư mục <code>images</code> để xem trên web và chia sẻ QR.</p>
      <div class="attach-btns">
        <button type="button" class="plain attach-btn" id="pick-images">${icon('image',17)}Chọn tệp ảnh</button>
        <button type="button" class="plain attach-btn" id="pick-folder">${icon('folder',17)}Chọn thư mục ảnh</button>
        <button type="button" class="plain attach-clear" id="clear-images" hidden>Bỏ ảnh đã chọn</button>
      </div>
      <input type="file" id="image-files" accept="image/*" multiple hidden>
      <input type="file" id="image-folder" accept="image/*" webkitdirectory multiple hidden>
      <p class="attach-status" id="attach-status" hidden></p>
    </div>
    <label class="field-label" for="name">Tên đề</label>
    <input id="name" type="text" maxlength="100" placeholder="Ví dụ: Toán học kỳ I" autocomplete="off">
    <p id="message" role="status" hidden></p>
    <div class="foot row"><button class="plain" data-action="close">Hủy</button><button type="button" id="start" class="btn primary" disabled>Bắt đầu ôn tập</button></div>
  `,'importer')
  const input=$('#file'), drop=$('#drop'), paste=$('#paste'), fileTab=$('#file-tab'), pasteTab=$('#paste-tab')
  const message=$('#message'), start=$('#start'), name=$('#name')
  const imgFiles=$('#image-files'), imgFolder=$('#image-folder'), attachStatus=$('#attach-status'), clearImg=$('#clear-images')
  const attachedFiles=new Map()
  let source='', defaultName='', parsed=[], request=0, busy=false
  function updateAttachStatus(){
    clearImg.hidden=!attachedFiles.size
    const needed=collectNeededImages(parsed)
    if(!needed.length && !attachedFiles.size){attachStatus.hidden=true;return}
    attachStatus.hidden=false
    if(!needed.length){
      attachStatus.className='attach-status'
      attachStatus.textContent=parsed.length
        ?`Đã chọn ${attachedFiles.size} tệp ảnh (bộ đề này không dùng ảnh cục bộ).`
        :`Đã chọn ${attachedFiles.size} tệp ảnh — sẽ tự khớp khi chọn CSV.`
      return
    }
    const hit=needed.filter(b=>attachedFiles.has(b)).length
    if(hit===needed.length){
      attachStatus.className='attach-status correct'
      attachStatus.textContent=`Cần ${needed.length} ảnh · Đã khớp ${hit}/${needed.length}.`
    }else if(hit>0){
      attachStatus.className='attach-status warn'
      attachStatus.textContent=`Cần ${needed.length} ảnh · Đã khớp ${hit}/${needed.length}, còn thiếu ${needed.length-hit}.`
    }else{
      attachStatus.className=isCloudAvailable()?'attach-status warn':'attach-status'
      const preview=needed.slice(0,2).join(', ')+(needed.length>2?'…':'')
      attachStatus.textContent=isCloudAvailable()
        ?`Cần ${needed.length} ảnh (${preview}) · Chọn kèm thư mục ảnh để hiển thị trên web.`
        :`Cần ${needed.length} ảnh (${preview}) · Giữ nguyên đường dẫn cục bộ nếu không chọn.`
    }
  }
  function error(text){
    parsed=[]
    start.disabled=true
    resetLiquid(start)
    message.hidden=!text
    message.textContent=text
    message.className='wrong'
    updateAttachStatus()
  }
  function validate(){
    const text=paste.hidden?source:paste.value
    if(!text.trim()) return error('')
    if(!paste.hidden && new Blob([text]).size>3*1024*1024) return error('Bảng lớn hơn 3 MB. Hãy chia đề thành các bảng nhỏ hơn.')
    try{
      parsed=parseQuiz(text)
      message.textContent='Đã đọc '+parsed.length+' câu hỏi.'
      message.hidden=false
      message.className='correct'
      start.disabled=busy
      updateAttachStatus()
    }catch(err){error(err.message)}
  }
  function tab(files){
    drop.hidden=!files;paste.hidden=files
    fileTab.setAttribute('aria-pressed',String(files))
    pasteTab.setAttribute('aria-pressed',String(!files))
    if(!files) paste.focus()
    validate()
  }
  async function read(file){
    if(!file) return
    const n=++request
    error('');source=''
    $('#filename').textContent=file.name
    if(!/\.(csv|txt|tsv)$/i.test(file.name)) return error('Hãy xuất bảng tính dưới dạng CSV UTF-8 hoặc TSV rồi chọn lại tệp.')
    if(file.size>3*1024*1024) return error('Tệp lớn hơn 3 MB. Hãy chia đề thành các tệp nhỏ hơn.')
    try{
      const bytes=new Uint8Array(await file.arrayBuffer())
      if(request!==n || !drop.isConnected) return
      source=decodeTable(bytes)
      if(!name.value.trim()||name.value===defaultName){
        defaultName=file.name.replace(/\.[^.]+$/,'').slice(0,100)
        name.value=defaultName
      }
      if(!source.trim()) return error('Tệp trống. Hãy chọn tệp có câu hỏi.')
      validate()
    }catch{error('Không đọc được tệp. Hãy lưu lại dưới dạng CSV UTF-8.')}
  }
  $('#pick-images').onclick=()=>imgFiles.click()
  $('#pick-folder').onclick=()=>imgFolder.click()
  imgFiles.onchange=()=>{addImageFilesToMap(attachedFiles,imgFiles.files);imgFiles.value='';updateAttachStatus()}
  imgFolder.onchange=()=>{addImageFilesToMap(attachedFiles,imgFolder.files);imgFolder.value='';updateAttachStatus()}
  clearImg.onclick=()=>{attachedFiles.clear();updateAttachStatus()}
  input.onchange=()=>{read(input.files[0]);input.value=''}
  drop.onclick=()=>input.click()
  drop.ondragover=e=>{e.preventDefault();drop.classList.add('drag')}
  drop.ondragleave=()=>drop.classList.remove('drag')
  drop.ondrop=e=>{
    e.preventDefault()
    drop.classList.remove('drag')
    read(e.dataTransfer.files[0])
  }
  fileTab.onclick=()=>tab(true)
  pasteTab.onclick=()=>tab(false)
  paste.oninput=validate
  start.onclick=async()=>{
    if(busy) return
    validate()
    if(!parsed.length) return
    const title=name.value.trim()||'Đề ôn tập '+(state.decks.length+1)
    const qs=parsed.map(q=>({...q,choices:[...q.choices]}))
    let images={}, attachedCount=0
    if(attachedFiles.size && collectNeededImages(qs).length){
      busy=true
      start.disabled=true
      resetLiquid(start)
      setBtnHTML(start,'Đang nén ảnh…')
      try{
        const res=await attachImagesToQuestions(qs,{},attachedFiles)
        if(!start.isConnected) return
        images=res.images
        attachedCount=res.uniqueMatched
      }catch{
        busy=false
        start.disabled=false
        setBtnHTML(start,'Bắt đầu ôn tập')
        notify('Không thể đọc một số tệp ảnh. Hãy thử chọn lại.')
        return
      }
      busy=false
    }
    const d=makeDeck(crypto.randomUUID(),title,qs,images)
    state.decks.unshift(d)
    openDeck(d)
    if(attachedCount) notify(`Đã nhập đề kèm ${attachedCount} ảnh minh họa.`)
  }
}
function shareDeck(i,forceNew=false){
  const d=state.decks[i]
  if(!d) return
  if(!isCloudAvailable()){
    dialog('Chia sẻ qua mã ID & QR',`
      <p class="sub">Tính năng tạo mã ID và mã QR cần chạy trên phiên bản web (Vercel hoặc lệnh <code>npm run dev</code> trên máy) để lưu tạm bộ đề có thời hạn.</p>
      <p class="sub">Khi mở trực tiếp tệp ngoại tuyến <code>TracNghiem.html</code>, bạn có thể gửi thẳng tệp CSV gốc.</p>
      <div class="foot row"><button type="button" class="btn primary" data-action="close">Đã hiểu</button></div>
    `)
    return
  }
  if(d.share && d.share.expiresAt<=Date.now()){
    delete d.share
    save()
    if(view==='home') renderHome()
  }
  if(d.share && d.share.expiresAt>Date.now() && !forceNew){
    const sh=d.share
    const shareUrl=sh.url || (location.origin+'/?id='+sh.code)
    const qrHtml=renderQrSvg(sh.qr,sh.code)
    dialog('Chia sẻ bộ đề',`
      <p class="sub">${escapeText(d.name)}</p>
      <div class="share-box">
        ${qrHtml?`<div class="qr-frame">${qrHtml}</div>`:''}
        <div class="share-code" aria-label="Mã ID ${escapeText(sh.code)}">${escapeText(formatShareCode(sh.code))}</div>
        <p class="share-meta">${escapeText(formatExpiry(sh.expiresAt))}</p>
        ${sh.storage==='memory'?'<p class="share-dev-note">Đang dùng bộ nhớ tạm trên máy — mã sẽ mất khi tắt server dev.</p>':''}
        <div class="share-actions">
          <button type="button" class="btn outline" id="copy-code">${icon('copy',17)}Copy mã</button>
          <button type="button" class="btn outline" id="copy-link">${icon('link',17)}Copy link</button>
          ${qrHtml?`<button type="button" class="btn outline" id="save-qr">${icon('download',17)}Tải QR</button>`:''}
        </div>
      </div>
      <div class="foot line">
        <div class="share-foot-left">
          <button type="button" class="plain" id="share-regen">${icon('reload',17)}Tạo mã mới</button>
          ${sh.manageToken?`<button type="button" class="plain danger-link" id="share-revoke">${icon('trash',17)}Hủy mã ngay</button>`:''}
        </div>
        <button type="button" class="btn primary" data-action="close">Đóng</button>
      </div>
    `,'sharer')
    $('#copy-code').onclick=()=>copyText(sh.code,'Đã sao chép mã '+sh.code)
    $('#copy-link').onclick=()=>copyText(shareUrl,'Đã sao chép đường dẫn mở khóa.')
    const saveQrBtn=$('#save-qr')
    if(saveQrBtn) saveQrBtn.onclick=()=>downloadQrPng(sh.qr,sh.code,d.name)
    $('#share-regen').onclick=()=>shareDeck(i,true)
    const revokeBtn=$('#share-revoke')
    if(revokeBtn){
      revokeBtn.onclick=async()=>{
        revokeBtn.disabled=true
        revokeBtn.textContent='Đang hủy…'
        try{
          const res=await fetch('/api/decks/'+encodeURIComponent(sh.code),{
            method:'DELETE',
            headers:{'x-manage-token':sh.manageToken}
          })
          const body=await res.json().catch(()=>({}))
          if(!res.ok) throw new Error(body.error || 'Không hủy được mã chia sẻ.')
          delete d.share
          delete d.sharedCode
          save()
          if(view==='home') renderHome()
          notify('Đã hủy mã chia sẻ.')
          shareDeck(i,true)
        }catch(err){
          revokeBtn.disabled=false
          revokeBtn.innerHTML=icon('trash',17)+'Hủy mã ngay'
          notify(err.message || 'Không hủy được mã chia sẻ.')
        }
      }
    }
    return
  }
  const unresolved=collectNeededImages(d.questions)
  const payload=buildSharePayload(d)
  const estBytes=new Blob([JSON.stringify(payload)]).size
  const imgCount=Object.keys(payload.images).length
  const tooBig=estBytes>shareMaxBytes
  let ttlDays=7
  const warnBlock=unresolved.length?`
    <div class="attach-box is-warn">
      <div class="attach-head"><strong>Cần đính kèm ${unresolved.length} ảnh trước khi chia sẻ</strong></div>
      <p class="attach-hint">Các ảnh sau đang trỏ tới đường dẫn máy tính nên điện thoại không mở được: ${escapeText(unresolved.slice(0,4).join(', ')+(unresolved.length>4?'…':''))}</p>
      <div class="attach-btns">
        <button type="button" class="plain attach-btn" id="share-pick-files">${icon('image',17)}Chọn tệp ảnh</button>
        <button type="button" class="plain attach-btn" id="share-pick-folder">${icon('folder',17)}Chọn thư mục ảnh</button>
      </div>
      <input type="file" id="share-img-files" accept="image/*" multiple hidden>
      <input type="file" id="share-img-folder" accept="image/*" webkitdirectory multiple hidden>
    </div>`:''
  const hasExisting=Boolean(d.share && d.share.expiresAt>Date.now())
  dialog('Tạo mã ID & QR',`
    <p class="sub">${escapeText(d.name)}</p>
    ${warnBlock}
    <p class="field-label">Thời hạn tự xóa mã</p>
    <div class="tabs" id="ttl-tabs" role="group" aria-label="Thời hạn mã chia sẻ">
      ${shareTtlOptions.map(days=>`<button type="button" class="tab" data-ttl="${days}" aria-pressed="${days===ttlDays}">${days} ngày</button>`).join('')}
    </div>
    <p class="share-size${tooBig?' wrong':''}">${d.questions.length} câu · ${imgCount} ảnh nhúng · ~${formatBytes(estBytes)} / 3,8 MB${tooBig?' (vượt giới hạn, hãy tách đề nhỏ hơn)':''}</p>
    <p id="share-error" class="wrong" role="status" hidden></p>
    <div class="foot line">
      <button type="button" class="plain" id="share-cancel">${hasExisting?'Xem lại mã cũ':'Hủy'}</button>
      <button type="button" class="btn primary" id="share-create"${unresolved.length||tooBig?' disabled':''}>${icon('qr',18)}Tạo mã ID &amp; QR</button>
    </div>
  `,'sharer')
  const ttlTabs=$('#ttl-tabs')
  ttlTabs.addEventListener('click',e=>{
    const btn=e.target.closest('[data-ttl]')
    if(!btn) return
    ttlDays=Number(btn.dataset.ttl)
    ttlTabs.querySelectorAll('[data-ttl]').forEach(b=>b.setAttribute('aria-pressed',String(b===btn)))
  })
  async function handleShareAttach(fileList){
    const map=new Map()
    addImageFilesToMap(map,fileList)
    if(!map.size) return
    const res=await attachImagesToQuestions(d.questions,d.images,map)
    if(res.uniqueMatched){
      d.images=res.images
      save()
      if(view==='quiz' && d===deck) render(false)
      notify(`Đã nhúng ${res.uniqueMatched} ảnh vào bộ đề.`)
      shareDeck(i,true)
    }else{
      notify('Không tìm thấy tệp ảnh trùng tên với bộ đề.')
    }
  }
  const spf=$('#share-pick-files'), spdir=$('#share-pick-folder')
  if(spf){
    const sif=$('#share-img-files'), sid=$('#share-img-folder')
    spf.onclick=()=>sif.click()
    spdir.onclick=()=>sid.click()
    sif.onchange=()=>{handleShareAttach(sif.files);sif.value=''}
    sid.onchange=()=>{handleShareAttach(sid.files);sid.value=''}
  }
  $('#share-cancel').onclick=()=>hasExisting?shareDeck(i,false):modal.close()
  const createBtn=$('#share-create'), errEl=$('#share-error')
  createBtn.onclick=async()=>{
    errEl.hidden=true
    createBtn.disabled=true
    resetLiquid(createBtn)
    setBtnHTML(createBtn,'Đang tạo mã…')
    try{
      const res=await fetch('/api/decks',{
        method:'POST',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({...payload,ttlDays})
      })
      const data=await res.json().catch(()=>({}))
      if(!res.ok) throw new Error(data.error || 'Không tạo được mã chia sẻ.')
      d.share={
        code:data.code,url:data.url,qr:data.qr,
        createdAt:data.createdAt,expiresAt:data.expiresAt,
        ttlDays:data.ttlDays,manageToken:data.manageToken,storage:data.storage
      }
      save()
      if(view==='home') renderHome()
      shareDeck(i,false)
    }catch(err){
      if(!createBtn.isConnected) return
      errEl.textContent=err.message || 'Không kết nối được tới máy chủ.'
      errEl.hidden=false
      createBtn.disabled=false
      setBtnHTML(createBtn,icon('qr',18)+'Tạo mã ID &amp; QR')
    }
  }
}
function unlockForm(initialCode='',initialError=''){
  if(!isCloudAvailable()){
    dialog('Mở khóa bằng mã ID',`
      <p class="sub">Tính năng nhập mã ID cần chạy trên phiên bản web (Vercel hoặc lệnh <code>npm run dev</code>). Bản ngoại tuyến <code>TracNghiem.html</code> không thể tải đề qua mạng.</p>
      <div class="foot row"><button type="button" class="btn primary" data-action="close">Đã hiểu</button></div>
    `)
    return
  }
  dialog('Mở khóa bằng mã ID',`
    <p class="sub">Nhập mã 6 ký tự nhận được từ người chia sẻ, hoặc dán trực tiếp đường dẫn chứa mã.</p>
    <label class="field-label" for="unlock-code">Mã ID bộ đề</label>
    <input id="unlock-code" class="code-input" type="text" value="${escapeText(initialCode)}" placeholder="VD: 7K4P9M" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="200">
    <p id="unlock-error" class="wrong" role="status"${initialError?'':' hidden'}>${escapeText(initialError)}</p>
    <div class="foot row">
      <button type="button" class="plain" data-action="close">Hủy</button>
      <button type="button" id="unlock-submit" class="btn primary">${icon('key',18)}Mở khóa đề</button>
    </div>
  `,'unlocker')
  const input=$('#unlock-code'), submit=$('#unlock-submit'), errEl=$('#unlock-error')
  requestAnimationFrame(()=>input.focus())
  const run=()=>unlockByCode(input.value,{submitBtn:submit,errorEl:errEl})
  submit.onclick=run
  input.addEventListener('keydown',e=>{
    if(e.key==='Enter'){e.preventDefault();run()}
  })
}
async function unlockByCode(rawCode,{fromUrl=false,submitBtn=null,errorEl=null}={}){
  const code=cleanShareCode(rawCode)
  const fail=msg=>{
    if(errorEl && errorEl.isConnected){
      errorEl.textContent=msg
      errorEl.hidden=false
      if(submitBtn && submitBtn.isConnected){
        submitBtn.disabled=false
        setBtnHTML(submitBtn,icon('key',18)+'Mở khóa đề')
      }
    }else{
      unlockForm(String(rawCode||'').trim(),msg)
    }
  }
  if(!code){
    return fail(fromUrl?'Liên kết chia sẻ có mã ID không hợp lệ.':'Mã ID không hợp lệ. Mã gồm 6 ký tự chữ và số (không chứa 0, O, 1, I).')
  }
  const existing=state.decks.find(d=>d.sharedCode===code || d.share?.code===code)
  if(existing){
    openDeck(existing)
    notify(`Đang mở bộ đề “${existing.name}” đã lưu sẵn.`)
    return
  }
  if(errorEl) errorEl.hidden=true
  if(submitBtn){
    submitBtn.disabled=true
    resetLiquid(submitBtn)
    setBtnHTML(submitBtn,'Đang mở khóa…')
  }
  if(fromUrl) notify('Đang tải bộ đề từ mã '+code+'…')
  try{
    const res=await fetch('/api/decks/'+encodeURIComponent(code))
    const data=await res.json().catch(()=>({}))
    if(!res.ok){
      return fail(data.error || (res.status===404?'Mã không tồn tại hoặc đã hết hạn.':'Không tải được bộ đề. Hãy thử lại.'))
    }
    const newDeck=makeDeck(crypto.randomUUID(),data.name,data.questions,data.images||{})
    newDeck.sharedCode=data.code
    newDeck.share={
      code:data.code,
      url:data.url || (location.origin+'/?id='+data.code),
      qr:data.qr || null,
      createdAt:data.createdAt,
      expiresAt:data.expiresAt
    }
    state.decks.unshift(newDeck)
    openDeck(newDeck)
    notify(`Đã mở khóa bộ đề “${newDeck.name}”.`)
  }catch{
    fail('Không kết nối được tới máy chủ. Hãy kiểm tra mạng và thử lại.')
  }
}
function download(){
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([template],{type:'text/csv;charset=utf-8;'}))
  a.download='Mau-de-trac-nghiem.csv'
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(()=>URL.revokeObjectURL(a.href),5000)
}
// KnapSpot-inspired dual-layer refracted organic rising water for .btn pills
const waterReduced=()=>matchMedia('(prefers-reduced-motion: reduce)').matches
function cubicBezier(x1,y1,x2,y2){
  const sample=(a,b,t)=>((1-3*b+3*a)*t+(3*b-6*a))*t*t+3*a*t
  const slope=(a,b,t)=>3*(1-3*b+3*a)*t*t+2*(3*b-6*a)*t+3*a
  return x=>{
    if(x<=0) return 0
    if(x>=1) return 1
    let t=x
    for(let i=0;i<5;i++){
      const dx=sample(x1,x2,t)-x
      if(Math.abs(dx)<1e-6) break
      const d=slope(x1,x2,t)
      if(Math.abs(d)<1e-6) break
      t-=dx/d
    }
    return sample(y1,y2,Math.max(0,Math.min(1,t)))
  }
}
const easeWaterRise=cubicBezier(.33,.08,.24,1)
const easeWaterDrain=cubicBezier(.36,.06,.28,1)
const easeWaterSurge=cubicBezier(.2,0,0,1)
const waterHarmonics=[[165,1.45,.45,.8],[104,-2.15,.32,1.3],[68,3.05,.16,1.9],[44,-4.1,.08,2.6]]
const waterStates=new WeakMap()
const activeWaters=new Set()
let waterRaf=0

function syncLiquid(btn){
  if(!btn || !btn.classList.contains('btn')) return null
  let base=btn.querySelector(':scope > .btn-base')
  let liq=btn.querySelector(':scope > .btn-liquid')
  let path=btn.querySelector(':scope > .btn-crest > path')
  if(!base || !liq || !path){
    base=document.createElement('span')
    base.className='btn-base'
    while(btn.firstChild) base.append(btn.firstChild)
    liq=base.cloneNode(true)
    liq.className='btn-liquid'
    liq.setAttribute('aria-hidden','true')
    liq.querySelectorAll('[id]').forEach(el=>el.removeAttribute('id'))
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
    svg.setAttribute('class','btn-crest')
    svg.setAttribute('aria-hidden','true')
    path=document.createElementNS('http://www.w3.org/2000/svg','path')
    svg.append(path)
    btn.append(base,liq,svg)
  }
  let st=waterStates.get(btn)
  if(!st){
    const now=performance.now()
    st={
      p:0,lastP:0,boost:1,hovered:false,
      phases:[Math.random()*Math.PI*2,Math.random()*Math.PI*2,Math.random()*Math.PI*2,Math.random()*Math.PI*2],
      clockOrigin:now,sloshOrigin:now,sloshInit:0,
      anim:null,liq,path
    }
    waterStates.set(btn,st)
  }else{
    st.liq=liq
    st.path=path
  }
  return st
}
function hydrateLiquid(root=document){
  root.querySelectorAll('.btn').forEach(syncLiquid)
}
function setBtnHTML(btn,html){
  const base=btn.querySelector(':scope > .btn-base')
  const liq=btn.querySelector(':scope > .btn-liquid')
  if(base && liq){
    base.innerHTML=html
    liq.innerHTML=html
    liq.querySelectorAll('[id]').forEach(el=>el.removeAttribute('id'))
  }else{
    btn.innerHTML=html
    syncLiquid(btn)
  }
}
function paintLiquid(btn,st,now){
  const w=btn.offsetWidth, h=btn.offsetHeight
  if(!w || !h) return false
  const p=st.p
  btn.style.setProperty('--water-p',p.toFixed(3))
  if(p<=.001){
    st.liq.style.clipPath='inset(100% 0 0 0)'
    st.path.setAttribute('d','')
    return Boolean(st.anim || st.hovered)
  }
  const elapsed=(now-st.clockOrigin)/1000
  const sloshT=Math.max(0,(now-st.sloshOrigin)/1000)
  const dampedSlosh=st.sloshInit*Math.exp(-2.2*sloshT)*Math.cos(4.1*sloshT)
  if(p>=.997 && Math.abs(dampedSlosh)<.25){
    st.liq.style.clipPath='inset(0)'
    st.path.setAttribute('d','')
    return Boolean(st.anim || (st.hovered && sloshT<1.2))
  }
  const yBase=h+2.5-p*(h+5)
  const rimCalm=1-p**4.5
  const riseBell=Math.max(.28,Math.sin(Math.PI*(p**.72)))
  const chopAmp=Math.min(h*.22,6.4)*riseBell*rimCalm*st.boost
  const nSteps=Math.max(8,Math.ceil((w+8)/5))
  const dx=(w+8)/nSteps
  const pts=[]
  const poly=[]
  for(let i=0;i<=nSteps;i++){
    const x=-4+i*dx
    const u=(x-w*.5)/Math.max(1,w)
    let eta=0
    for(let k=0;k<4;k++){
      const [wl,om,wt,mw]=waterHarmonics[k], ph=st.phases[k]
      const breath=.72+.28*Math.sin(mw*elapsed+ph*1.7)
      eta+=wt*breath*Math.sin((Math.PI*2*x)/wl+om*elapsed+ph)
    }
    const wallCurl=-.22*Math.abs(dampedSlosh)*(4*u*u-.33)
    const y=Math.min(h+4,yBase+chopAmp*eta+(dampedSlosh*u+wallCurl)*Math.max(.32,rimCalm))
    pts.push([x,y])
    poly.push(`${x.toFixed(1)}px ${y.toFixed(1)}px`)
  }
  poly.push(`${(w+4).toFixed(1)}px ${(h+6).toFixed(1)}px`,`-4px ${(h+6).toFixed(1)}px`)
  st.liq.style.clipPath=`polygon(${poly.join(',')})`
  if(p>.02 && p<.98){
    let d=`M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`
    for(let i=0;i<pts.length-1;i++){
      const mx=((pts[i][0]+pts[i+1][0])*.5).toFixed(1)
      const my=((pts[i][1]+pts[i+1][1])*.5).toFixed(1)
      d+=`Q${pts[i][0].toFixed(1)} ${pts[i][1].toFixed(1)} ${mx} ${my}`
    }
    const last=pts[pts.length-1]
    d+=`L${last[0].toFixed(1)} ${last[1].toFixed(1)}`
    st.path.setAttribute('d',d)
  }else st.path.setAttribute('d','')
  return true
}
function tickWater(now){
  waterRaf=0
  for(const btn of [...activeWaters]){
    const st=waterStates.get(btn)
    if(!st || !btn.isConnected || btn.disabled || !btn.offsetWidth){
      if(st) resetLiquid(btn)
      activeWaters.delete(btn)
      continue
    }
    if(st.anim){
      const raw=(now-st.anim.start)/st.anim.dur
      let nextP
      if(raw>=1){
        nextP=st.anim.to
        st.anim=null
      }else{
        nextP=st.anim.from+(st.anim.to-st.anim.from)*st.anim.ease(Math.max(0,raw))
      }
      const delta=Math.abs(nextP-st.lastP)
      st.lastP=nextP
      st.boost=Math.min(1.24,.88+delta*18)
      st.p=Math.max(0,Math.min(1,nextP))
    }
    const keep=paintLiquid(btn,st,now)
    if(!keep) activeWaters.delete(btn)
  }
  if(activeWaters.size) waterRaf=requestAnimationFrame(tickWater)
}
function wakeWater(btn){
  activeWaters.add(btn)
  if(!waterRaf) waterRaf=requestAnimationFrame(tickWater)
}
function animateLiquid(btn,st,target,rising){
  if(waterReduced() || btn.disabled){
    st.anim=null
    st.p=btn.disabled?0:target
    paintLiquid(btn,st,performance.now())
    return
  }
  const span=Math.abs(target-st.p)
  if(span<=.002){
    st.anim=null
    st.p=target
    paintLiquid(btn,st,performance.now())
    return
  }
  const baseMs=rising?840:720
  st.anim={
    from:st.p,to:target,start:performance.now(),
    dur:Math.max(160,Math.round(baseMs*(.35+.65*span))),
    ease:rising?easeWaterRise:easeWaterDrain
  }
  wakeWater(btn)
}
function resetLiquid(btn){
  const st=waterStates.get(btn)
  if(!st) return
  st.hovered=false
  st.anim=null
  st.p=0
  st.lastP=0
  btn.style.setProperty('--water-p','0')
  if(st.liq) st.liq.style.clipPath='inset(100% 0 0 0)'
  if(st.path) st.path.setAttribute('d','')
  activeWaters.delete(btn)
}
document.addEventListener('pointerover',e=>{
  if(e.pointerType==='touch') return
  const btn=e.target.closest('.btn')
  if(!btn || btn.disabled || (e.relatedTarget && btn.contains(e.relatedTarget))) return
  const st=syncLiquid(btn)
  if(!st) return
  st.hovered=true
  if(st.p<=.02){
    st.phases=[
      (st.phases[0]+.4+Math.random()*1.5)%(Math.PI*2),
      (st.phases[1]+.5+Math.random()*1.8)%(Math.PI*2),
      (st.phases[2]+.7+Math.random()*2.0)%(Math.PI*2),
      (st.phases[3]+.9+Math.random()*2.2)%(Math.PI*2)
    ]
  }
  const rect=btn.getBoundingClientRect()
  const relX=(e.clientX-rect.left)/Math.max(1,rect.width)-.5
  st.sloshInit=-relX*9.5+(Math.random()*3.6-1.8)
  st.sloshOrigin=performance.now()
  animateLiquid(btn,st,1,true)
})
document.addEventListener('pointerout',e=>{
  if(e.pointerType==='touch') return
  const btn=e.target.closest('.btn')
  if(!btn || (e.relatedTarget && btn.contains(e.relatedTarget))) return
  const st=waterStates.get(btn)
  if(!st) return
  st.hovered=false
  st.sloshInit=Math.random()*6.4-3.2
  st.sloshOrigin=performance.now()
  animateLiquid(btn,st,0,false)
})
document.addEventListener('pointerdown',e=>{
  if(e.button!==0 || e.pointerType==='touch') return
  const btn=e.target.closest('.btn')
  if(!btn || btn.disabled || waterReduced()) return
  const st=syncLiquid(btn)
  if(!st) return
  st.sloshInit=Math.random()*9-4.5
  st.sloshOrigin=performance.now()
  st.anim={from:st.p,to:1,start:performance.now(),dur:220,ease:easeWaterSurge}
  wakeWater(btn)
})

const actions={
  home:()=>{modal.close();closeDrawer(true);showView('home',true)},
  resume:()=>{if(!deck) return importForm();modal.close();closeDrawer(true);showView('quiz',true);if(deck.session.finished) results()},
  sample:restoreSample,
  unlock:()=>unlockForm(),
  prev:()=>{if(deck) go(deck.session.position-1)},
  next:()=>{if(deck) next()},
  sound:()=>{state.sound=!state.sound;showSound();save();if(state.sound) play(true)},
  mark:()=>{
    if(!deck) return
    const index=deck.session.order[deck.session.position], at=deck.marks.indexOf(index)
    if(at===-1) deck.marks.push(index)
    else deck.marks.splice(at,1)
    save();updateMark()
  },
  list:()=>{if(!deck) return;drawer.open && !drawer.hasAttribute('data-closing')?closeDrawer():questionList()},
  'close-drawer':()=>closeDrawer(),
  zoom:zoomImage,
  decks:selectDeck,import:importForm,download,close:()=>modal.close(),results,retry,again,restore,restart
}
document.addEventListener('click',event=>{
  const el=event.target.closest('button')
  if(!el || el.disabled) return
  const data=el.dataset
  if(data.choice!=null) choose(+data.choice)
  else if(data.jump!=null) go(+data.jump)
  else if(data.filter) questionList(data.filter)
  else if(data.deck!=null) openDeck(state.decks[+data.deck])
  else if(data.share!=null) shareDeck(+data.share)
  else if(data.reset!=null) resetDeck(+data.reset)
  else if(data.confirmReset!=null) confirmReset(+data.confirmReset)
  else if(data.remove!=null) removeDeck(+data.remove)
  else if(data.delete!=null) confirmRemove(+data.delete)
  else if(data.action) actions[data.action]?.()
})
let swipeStart=null
stage.addEventListener('touchstart',e=>{
  if(view!=='quiz' || modal.open || drawer.open || !deck || e.touches.length!==1){swipeStart=null;return}
  const t=e.touches[0]
  swipeStart={x:t.clientX,y:t.clientY}
},{passive:true})
stage.addEventListener('touchend',e=>{
  if(!swipeStart || e.changedTouches.length!==1 || view!=='quiz' || modal.open || drawer.open || !deck){swipeStart=null;return}
  const t=e.changedTouches[0]
  const dx=t.clientX-swipeStart.x, dy=t.clientY-swipeStart.y
  swipeStart=null
  if(Math.abs(dx)<72 || Math.abs(dx)<Math.abs(dy)*1.65) return
  if(dx<0) next()
  else go(deck.session.position-1)
},{passive:true})
modal.addEventListener('click',e=>{if(e.target===modal) modal.close()})
drawer.addEventListener('click',e=>{if(e.target===drawer) closeDrawer()})
drawer.addEventListener('cancel',e=>{if(e.cancelable){e.preventDefault();closeDrawer()}})
drawer.addEventListener('close',()=>listBtn?.setAttribute('aria-expanded','false'))
document.addEventListener('keydown',event=>{
  if(event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey || event.isComposing || modal.open || drawer.open || view!=='quiz' || !deck) return
  const key=event.key.toUpperCase()
  if(event.repeat && ['ARROWLEFT','ARROWRIGHT','ENTER'].includes(key)) {event.preventDefault();return}
  if(/^[ABCD1-4]$/.test(key)) choose(letters.includes(key)?letters.indexOf(key):+key-1)
  else if(key==='ARROWLEFT') go(deck.session.position-1)
  else if(key==='ARROWRIGHT') next()
  else if(key==='ENTER' && (!event.target.closest('button') || event.target.closest('.choice.set'))){
    if(deck.session.picks[deck.session.position]!==null) next()
    else {
      const active=$('.choice.active')
      if(active) choose(+active.dataset.choice)
    }
  }
  else return
  event.preventDefault()
})
window.addEventListener('hashchange',()=>{
  if(!booted) return
  const target=location.hash==='#quiz' && deck?'quiz':'home'
  if(target!==view) showView(target,true,false)
})
async function boot(){
  document.querySelectorAll('[data-icon]').forEach(el=>el.innerHTML=icon(el.dataset.icon))
  hydrateLiquid(document)
  const saved=await readStoredState()
  state=saved && Array.isArray(saved.decks)?saved:{decks:[makeSample()],active:'sample',sound:false}
  deck=state.decks.find(d=>d.id===state.active) || state.decks[0] || null
  booted=true
  view=location.hash==='#quiz' && deck?'quiz':'home'
  showSound()
  showView(view,false,false)
  if(isCloudAvailable()){
    const params=new URLSearchParams(location.search)
    const sharedId=params.get('id') || params.get('code')
    if(sharedId){
      params.delete('id')
      params.delete('code')
      const qs=params.toString()
      const cleanUrl=location.pathname+(qs?'?'+qs:'')+location.hash
      try{history.replaceState(null,'',cleanUrl)}catch{}
      unlockByCode(sharedId,{fromUrl:true})
    }
    if('serviceWorker' in navigator && (location.protocol==='https:' || location.hostname==='localhost' || location.hostname==='127.0.0.1')){
      navigator.serviceWorker.register('./sw.js').catch(()=>{})
    }
  }
}
boot()
