export const letters = 'ABCD'
export const sample = [
  ['Hành tinh nào lớn nhất trong Hệ Mặt Trời?', 'Sao Hỏa', 'Sao Mộc', 'Sao Thổ', 'Sao Kim', 'B',
    'Sao Mộc là hành tinh lớn nhất trong Hệ Mặt Trời. Đường kính xích đạo của nó vào khoảng 143.000 km, gấp hơn 11 lần đường kính Trái Đất.'],
  ['Hành tinh nào nằm gần Mặt Trời nhất?', 'Sao Kim', 'Trái Đất', 'Sao Thủy', 'Sao Hỏa', 'C',
    'Sao Thủy cách Mặt Trời trung bình khoảng 58 triệu km. Nó chỉ mất khoảng 88 ngày Trái Đất để hoàn thành một vòng quỹ đạo.'],
  ['Hành tinh nào được gọi là “Hành tinh Đỏ”?', 'Sao Hỏa', 'Sao Kim', 'Sao Mộc', 'Sao Hải Vương', 'A',
    'Bụi và đá trên bề mặt Sao Hỏa chứa nhiều oxit sắt. Chính lớp bụi này tạo ra màu đỏ đặc trưng của hành tinh.'],
  ['Trái Đất có bao nhiêu vệ tinh tự nhiên chính?', 'Ba', 'Hai', 'Bốn', 'Một', 'D',
    'Mặt Trăng là vệ tinh tự nhiên chính duy nhất của Trái Đất. Các vệ tinh phục vụ thông tin và định vị do con người đưa lên quỹ đạo là vệ tinh nhân tạo.'],
  ['Hành tinh nào có nhiệt độ bề mặt trung bình cao nhất?', 'Sao Thủy', 'Sao Hỏa', 'Sao Kim', 'Trái Đất', 'C',
    'Bầu khí quyển dày đặc, giàu CO₂ của Sao Kim gây hiệu ứng nhà kính rất mạnh. Nhiệt độ bề mặt trung bình của nó lên tới khoảng 465 °C.'],
  ['Vành đai tiểu hành tinh chính nằm giữa hai hành tinh nào?', 'Trái Đất và Sao Hỏa', 'Sao Hỏa và Sao Mộc', 'Sao Mộc và Sao Thổ', 'Sao Thủy và Sao Kim', 'B',
    'Phần lớn tiểu hành tinh trong vành đai chính quay quanh Mặt Trời ở khoảng giữa quỹ đạo Sao Hỏa và Sao Mộc.'],
  ['Hành tinh nào nổi bật với hệ vành đai rộng và sáng?', 'Sao Thổ', 'Sao Kim', 'Sao Thủy', 'Sao Hỏa', 'A',
    'Các vành đai của Sao Thổ gồm vô số mảnh băng cùng bụi và đá. Băng phản xạ ánh sáng Mặt Trời khiến hệ vành đai này rất dễ nhận ra qua kính thiên văn.'],
  ['Ánh sáng Mặt Trời mất khoảng bao lâu để đến Trái Đất?', '8 giây', '1 phút', '1 giờ', '8 phút 20 giây', 'D',
    'Khoảng cách trung bình là 150 triệu km. Chia quãng đường này cho tốc độ ánh sáng khoảng 300.000 km/giây, ta được 500 giây, tương đương 8 phút 20 giây.'],
  ['Hành tinh nào có trục tự quay nghiêng gần như nằm ngang so với mặt phẳng quỹ đạo?', 'Sao Mộc', 'Sao Thiên Vương', 'Sao Thổ', 'Sao Kim', 'B',
    'Trục tự quay của Sao Thiên Vương nghiêng khoảng 98° so với phương vuông góc với mặt phẳng quỹ đạo. Vì thế, nó trông như đang lăn trên quỹ đạo.'],
  ['Trong tám hành tinh, hành tinh nào xa Mặt Trời nhất?', 'Sao Diêm Vương', 'Sao Thiên Vương', 'Sao Thổ', 'Sao Hải Vương', 'D',
    'Sao Hải Vương là hành tinh thứ tám, cách Mặt Trời trung bình khoảng 4,5 tỉ km. Sao Diêm Vương được xếp vào nhóm hành tinh lùn.']
]
export const header = ['Câu hỏi', 'A', 'B', 'C', 'D', 'Đáp án đúng', 'Giải thích', 'Hình ảnh']
export const template = '\ufeff' + [header, ...sample.slice(0,3).map(row=>[...row, row[7] || ''])].map(row=>row.map(cell=>'"'+cell.replaceAll('"','""')+'"').join(',')).join('\r\n')
export function normalizeImage(value) {
  const raw = String(value || '').trim()
  if (!raw) return ''
  if (/^(javascript|vbscript):/i.test(raw)) return ''
  if (/^data:/i.test(raw)) return /^data:image\/(png|jpe?g|gif|webp|avif|svg\+xml|bmp);/i.test(raw) ? raw : ''
  if (/^https?:\/\//i.test(raw)) return raw
  if (/^[a-z]:[\\/]/i.test(raw)) {
    const clean = raw.replaceAll('\\', '/')
    return 'file:///' + encodeURI(clean).replace(/#/g, '%23').replace(/\?/g, '%3F')
  }
  if (/^file:\/\/\//i.test(raw)) return raw
  if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) return ''
  return raw.replaceAll('\\', '/')
}
export function makeQuestion(row) {
  return {text:row[0], choices:row.slice(1,5), key:letters.indexOf(row[5]), explain:row[6] || '', image:normalizeImage(row[7])}
}
const normalize = str => str.toLowerCase().normalize('NFD').replace(/đ/g,'d').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]/g,'')
const known = [
  ['cauhoi','cau','question','questiontext','noidungcauhoi','noidung','de','q'],
  ...[...letters.toLowerCase()].map((c,i)=>[c,'dapan'+c,'phuongan'+c,'luachon'+c,'option'+c,'choice'+c,'answer'+c,'da'+c,'option'+(i+1),'answer'+(i+1),'dapan'+(i+1),'phuongan'+(i+1)]),
  ['dapandung','dapan','dung','luachondung','phuongandung','dachinhxac','da','answer','correct','correctanswer','key','answerkey','correctoption','correctchoice','ans','dapanchinhxac'],
  ['giaithich','loigiai','giaithichdapan','giaithichdapandung','diengiai','explain','explanation','solution','reason','giai'],
  ['hinhanh','hinh','anh','image','img','imageurl','imgurl','media','photo','picture','pic','urlanh','linkanh','anhminhhoa','hinhminhhoa']
]
function delimiter(text) {
  let quote = false
  const counts = new Map([[',',0],[';',0],['\t',0]])
  for(const ch of text) {
    if(ch === '"') quote = !quote
    if(quote) continue
    if(ch === '\n') break
    if(counts.has(ch)) counts.set(ch, counts.get(ch)+1)
  }
  return [...counts].sort((a,b)=>b[1]-a[1])[0][0]
}
function rowsOf(text,sep) {
  const rows=[]
  let quoted=false, field='', row=[], line=1, start=1
  for(let n=0;n<=text.length;n++) {
    const c=text[n] ?? '\n'
    if(c === '\n') line++
    if(quoted) {
      if(c!=='"') field+=c
      else if(text[n+1]==='"') {field+='"';n++}
      else quoted=false
    } else if(c==='"' && !field.trim()) {quoted=true;field=''}
    else if(c===sep || c==='\n') {
      row.push(field.trim());field=''
      if(c==='\n') {
        if(row.some(Boolean)) rows.push({start,cells:row})
        start=line; row=[]
      }
    } else field+=c
  }
  if(quoted) throw Error('Dòng '+start+' chưa đóng dấu ngoặc kép.')
  return rows
}
export function decodeTable(bytes) {
  const encoding=bytes[0]===255&&bytes[1]===254?'utf-16le':bytes[0]===254&&bytes[1]===255?'utf-16be':'utf-8'
  return new TextDecoder(encoding,{fatal:true}).decode(bytes)
}
export function parseQuiz(input) {
  const text=input.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').replace(/^\s*sep=([;,\t])\s*\n/i,'').replace(/^\s*\n/,'')
  const rows=rowsOf(text,delimiter(text))
  if(!rows.length) throw Error('Đề trống. Hãy thêm ít nhất một câu hỏi.')
  const first=rows[0].cells.map(normalize)
  let mapping=known.map(names=>first.findIndex(c=>names.includes(c)))
  const hasHeader=(mapping[0]>=0 && mapping[5]>=0) || (mapping.slice(1,5).every(i=>i>=0) && (mapping[0]>=0 || mapping[5]>=0))
  const startAt=hasHeader?1:0
  if(hasHeader) {
    const missing=header.slice(0,6).filter((_,i)=>mapping[i]<0)
    if(missing.length) throw Error('Thiếu cột '+missing.join(', ')+'. Kiểm tra lại hàng tiêu đề theo mẫu CSV.')
  } else mapping=header.map((_,i)=>i)
  if(rows.length===startAt) throw Error('Hãy thêm câu hỏi bên dưới hàng tiêu đề.')
  return rows.slice(startAt).map(({start,cells})=>{
    const fail=message=>{throw Error('Dòng '+start+' — '+message)}
    if((!hasHeader && cells.length>header.length) || (hasHeader && cells.length>first.length && cells.slice(first.length).some(Boolean))) fail('Dư cột. Hãy đặt nội dung có dấu phân cách trong ngoặc kép.')
    const row=mapping.map(i=>i>=0?(cells[i]||''):'')
    const missing=header.slice(0,6).filter((_,i)=>!row[i])
    if(missing.length) fail('Thiếu '+missing.join(', ')+'. Mỗi câu cần đủ 4 lựa chọn và 1 đáp án đúng.')
    const key=row[5].toUpperCase().replace(/^([A-D1-4])[.)]$/,'$1')
    if(/^[A-D]$/.test(key)) row[5]=key
    else if(/^[1-4]$/.test(key)) row[5]=letters[Number(key)-1]
    else {
      const matches=row.slice(1,5).map(c=>c.toUpperCase()===key)
      if(matches.filter(Boolean).length!==1) fail('Đáp án đúng cần là A, B, C hoặc D.')
      row[5]=letters[matches.indexOf(true)]
    }
    return makeQuestion(row)
  })
}
export function startSession(questions, order=questions.map((_,i)=>i)) {
  return {order,position:0,picks:order.map(()=>null),finished:false}
}
export function tally(deck) {
  const {order,picks}=deck.session
  let right=0, wrong=0
  for(let i=0;i<order.length;i++) {
    if(picks[i]==null) continue
    if(picks[i]===deck.questions[order[i]].key) right++
    else wrong++
  }
  return {right,wrong,left:order.length-wrong-right}
}
