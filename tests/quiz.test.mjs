import test from 'node:test'
import assert from 'node:assert/strict'
import {template, sample, makeQuestion, normalizeImage, parseQuiz, decodeTable, startSession, tally} from '../dist/quiz.js'

test('CSV mẫu giữ dấu tiếng Việt và khớp đáp án',()=>{
  const data=decodeTable(new TextEncoder().encode(template))
  assert.deepEqual(parseQuiz(data),sample.slice(0,3).map(makeQuestion))
})
test('Các bảng dùng dấu chấm phẩy, dấu phẩy, tab và mã số đáp án',()=>{
  for(const sep of [';',',','\t']) {
    const line=['2 + 2 = ?','0','2','4','6','3','Hai cộng hai bằng bốn.'].join(sep)
    const input=['Câu hỏi','Đáp án A','Đáp án B','Đáp án C','Đáp án D','Đáp án đúng','Giải thích'].join(sep)+'\r\n'+line
    assert.deepEqual(parseQuiz(input),parseQuiz(line))
    assert.equal(parseQuiz(input)[0].key,2)
  }
})
test('Hỗ trợ bảng có cột STT và cột ở thứ tự khác',()=>{
  const data='STT;Đáp án đúng;Câu hỏi;A;B;C;D;Giải thích\n1;b;Một giờ có bao nhiêu phút?;30;60;80;90;Vì 1 giờ = 60 phút.'
  assert.equal(parseQuiz(data)[0].choices[1],'60')
  assert.equal(parseQuiz(data)[0].key,1)
})
test('Mã UTF-16 LE và tiêu đề tiếng Anh',()=>{
  const data='\ufeffQuestion,Option A,Option B,Option C,Option D,Correct Answer,Explanation\n1 + 1 = ?,2,3,4,5,a,'
  assert.equal(parseQuiz(decodeTable(Buffer.from(data,'utf16le')))[0].key,0)
})
test('Đọc dấu phẩy, dấu nháy kép và xuống dòng bên trong trường',()=>{
  const data='sep=;\n"Tính 1,5 + 2,5";1;2;3;4;D;"Dòng một; có ""ngoặc kép"".\nDòng hai."\n\n'
  assert.equal(parseQuiz(data)[0].explain,'Dòng một; có "ngoặc kép".\nDòng hai.')
})
test('Chấp nhận đề không tiêu đề hoặc không có lời giải',()=>{
  const data='Một năm thường có mấy ngày?,364,365,366,367,b'
  const first=parseQuiz(data)[0]
  assert.equal(first.explain,'')
  assert.equal(first.key,1)
})
test('Lỗi chỉ rõ dòng và cột thiếu hoặc khóa đáp án sai',()=>{
  assert.throws(()=>parseQuiz('Câu hỏi,A,B,C,D,Đáp án đúng\nMột cộng hai?,1,2,,4,C'),/Dòng 2.*Thiếu C/)
  assert.throws(()=>parseQuiz('Một cộng hai?,1,2,3,4,X'),/Dòng 1.*Đáp án đúng/)
  assert.throws(()=>parseQuiz('Một cộng hai?,1,2,3,4,C,"chưa đóng'),/Dòng 1.*ngoặc kép/)
  assert.throws(()=>parseQuiz('Câu hỏi,A,B,C,D,Đáp án đúng'),/thêm câu hỏi/)
  assert.throws(()=>parseQuiz('\n\n'),/trống/)
})
test('Chấm câu đã làm, câu bỏ qua và vòng ôn sai đúng thứ tự',()=>{
  const questions=sample.map(makeQuestion)
  const session=startSession(questions)
  session.picks[0]=0;session.picks[1]=2;session.picks[7]=0
  assert.deepEqual(tally({questions,session}),{right:1,wrong:2,left:7})
  const practice=startSession(questions,[0,7])
  practice.picks=[1,3]
  assert.deepEqual(tally({questions,session:practice}),{right:2,wrong:0,left:0})
})
test('Bộ đề 1000 câu đọc đủ và không đổi thứ tự',()=>{
  const rows=Array.from({length:1000},(_,i)=>'Câu thứ '+(i+1)+',X,Y,Z,T,D,Đáp án T.')
  const quiz=parseQuiz(rows.join('\n'))
  assert.equal(quiz.length,1000)
  assert.equal(quiz[999].text,'Câu thứ 1000')
})
test('Hỗ trợ cột Hình ảnh (URL, đường dẫn cục bộ, data URI) và chặn đường dẫn không an toàn',()=>{
  const csv=[
    'Câu hỏi,Hình ảnh,A,B,C,D,Đáp án đúng,Giải thích',
    'Câu 1,https://example.com/chart.png,1,2,3,4,A,Xem biểu đồ.',
    'Câu 2,images\\cau2.webp,1,2,3,4,B,',
    'Câu 3,javascript:alert(1),1,2,3,4,C,',
    'Câu 4,,1,2,3,4,D,'
  ].join('\n')
  const quiz=parseQuiz(csv)
  assert.equal(quiz[0].image,'https://example.com/chart.png')
  assert.equal(quiz[1].image,'images/cau2.webp')
  assert.equal(quiz[2].image,'')
  assert.equal(quiz[3].image,'')
  const noHeader=parseQuiz('Câu ảnh?,A1,B1,C1,D1,A,Lời giải,"data:image/png;base64,AAAA"')
  assert.equal(noHeader[0].image,'data:image/png;base64,AAAA')
  assert.equal(normalizeImage('D:\\UEH\\vimo\\de-on-csv\\images\\ch10_bang_gdp_gao_caphe.png'),'file:///D:/UEH/vimo/de-on-csv/images/ch10_bang_gdp_gao_caphe.png')
  assert.equal(normalizeImage('D:\\Tài Liệu\\ảnh #1.png'),'file:///D:/T%C3%A0i%20Li%E1%BB%87u/%E1%BA%A3nh%20%231.png')
  assert.equal(normalizeImage('data:text/html,<script>'),'')
})
