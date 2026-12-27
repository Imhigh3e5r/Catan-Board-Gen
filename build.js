// Puts the whole site into one file: node build.js -> dist/index.html
const fs = require('fs'),
  path = require('path');
const src = path.join(__dirname, 'src'),
  out = path.join(__dirname, 'dist');
const read = name => fs.readFileSync(path.join(src, name), 'utf8');
const script = name =>
  read(name)
    .replace(/\nif \(typeof module[^\n]*\n?/g, '\n')
    .trimEnd(); // the last line of each file is only for Node

const waves =
  '<svg xmlns="http://www.w3.org/2000/svg" width="260" height="180"><g fill="none" stroke="#fff" stroke-opacity=".13" stroke-width="3" stroke-linecap="round"><path d="M20 40q9-9 18 0t18 0t18 0M150 96q9-9 18 0t18 0M60 150q9-9 18 0t18 0"/></g></svg>';
const parts = {
  '/*FONTS*/': read('fonts.css') + `:root{--waves:url("data:image/svg+xml,${encodeURIComponent(waves)}")}`,
  '/*STYLE*/': read('style.css').trimEnd(),
  '/*DIGITS*/':
    '// numerals from the National Park typeface (SIL Open Font License)\nconst DIG = ' + read('digits.json') + ';',
  '/*ENGINE*/': script('engine.js'),
  '/*SEA*/': script('sea.js'),
  '/*ADVICE*/': script('advice.js'),
  '/*ART*/': script('art.js'),
  '/*SCAN*/':
    '// the number reader for photos, trained by lab/reader\nconst NET = ' +
    read('reader.json') +
    ';\n' +
    script('scan.js'),
  '/*PHOTO*/': script('photo.js'),
  '/*APP*/': script('app.js')
};
let html = read('index.html');
for (const [mark, text] of Object.entries(parts)) {
  if (html.split(mark).length !== 2) throw new Error(`${mark} should be in src/index.html exactly once`);
  html = html.replace(mark, () => text);
}
html = html.replaceAll('%SITE%', (process.env.URL || '').replace(/\/$/, '')); // Netlify sets URL to the site's own address

fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(path.join(src, 'static'), out, { recursive: true });
fs.writeFileSync(path.join(out, 'index.html'), html);
console.log(`built dist/index.html, ${Math.round(html.length / 1024)} KB`);
