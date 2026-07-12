const fs = require('fs');
const path = require('path');

const htmlPath = path.join(__dirname, 'index.html');
const cssPath = path.join(__dirname, 'index.css');
const studentsPath = path.join(__dirname, 'students.js');
const appPath = path.join(__dirname, 'app.js');

let rawHtml = fs.readFileSync(htmlPath, 'utf8');
const rawCss = fs.readFileSync(cssPath, 'utf8');
const studentsJs = fs.readFileSync(studentsPath, 'utf8');
const appJs = fs.readFileSync(appPath, 'utf8');

// Strip comments function
function stripComments(code) {
  return code
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
}

const cleanCss = stripComments(rawCss);
const cleanJs = `${stripComments(studentsJs)}\n${stripComments(appJs)}`;

// Strip all HTML comments from index.html
let cleanHtml = rawHtml.replace(/<!--[\s\S]*?-->/g, '');

// Embed CSS
cleanHtml = cleanHtml.replace(
  '<link rel="stylesheet" href="index.css">',
  `<style>\n${cleanCss}\n</style>`
);

// Embed JS
cleanHtml = cleanHtml.replace(
  '<script src="students.js"></script>\n  <script src="app.js"></script>',
  `<script>\n${cleanJs}\n</script>`
);

// Fallback replace if newline format differs
cleanHtml = cleanHtml.replace(
  /<script src="students\.js"><\/script>[\r\n\s]*<script src="app\.js"><\/script>/,
  `<script>\n${cleanJs}\n</script>`
);

const outName = '课堂互动系统Pro-单文件便携版.html';
const outPath = path.join(__dirname, outName);
fs.writeFileSync(outPath, cleanHtml, 'utf8');
console.log(`Successfully generated standalone HTML file: ${outName} (${(cleanHtml.length / 1024).toFixed(1)} KB)`);

const outNameEn = 'Interactive-Classroom-Pro-Standalone.html';
const outPathEn = path.join(__dirname, outNameEn);
fs.writeFileSync(outPathEn, cleanHtml, 'utf8');
console.log(`Successfully generated standalone HTML file: ${outNameEn} (${(cleanHtml.length / 1024).toFixed(1)} KB)`);
