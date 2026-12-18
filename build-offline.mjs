import { readFileSync, writeFileSync } from 'node:fs'
import { template } from './dist/quiz.js'

const read = path => readFileSync(new URL('./dist/' + path, import.meta.url), 'utf8')
const write = (path, body) => writeFileSync(new URL(path, import.meta.url), body)
const fonts = read('fonts/OFL.txt')
const styles = read('style.css').replace(/url\((fonts\/[\w.-]+\.ttf)\)/g, (_, file) => {
  const content = readFileSync(new URL('./dist/' + file, import.meta.url))
  return 'url(data:font/ttf;base64,' + content.toString('base64') + ')'
})
// The inline script uses no module requests, so it can open directly from disk.
const script = ['quiz.js', 'icons.js', 'storage.js', 'app.js']
  .map(path => read(path).replace(/^import .*$/gm,'').replace(/^export /gm,''))
  .join('\n;\n')
  .replaceAll('crypto.randomUUID()', "(globalThis.crypto?.randomUUID?.() ?? 'deck-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2,8))")
if(/<\/script/i.test(script)) throw Error('Không thể nhúng chuỗi đóng thẻ script.')
const html = read('index.html')
  .replace(/^ *<link rel="(?:preload|manifest|icon|apple-touch-icon)".*\r?\n/gm,'')
  .replace('<link rel="stylesheet" href="style.css">', () => '<style>\n/*\n' + fonts + '\n*/\n' + styles + '\n</style>')
  .replace(/^ *<script type="module".*\n/m,'')
  .replace('</body>', () => '<script>\n(() => {\n"use strict";\n' + script + '\n})();\n</script>\n</body>')
write('TracNghiem.html', html)
write('Mau-de.csv', template)
