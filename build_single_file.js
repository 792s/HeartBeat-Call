const fs = require('fs');
const path = require('path');

const htmlPath = path.join(__dirname, 'index.html');
const cssPath = path.join(__dirname, 'index.css');
const studentsPath = path.join(__dirname, 'students.js');
const appPath = path.join(__dirname, 'app.js');

let html = fs.readFileSync(htmlPath, 'utf8');
const css = fs.readFileSync(cssPath, 'utf8');
const studentsJs = fs.readFileSync(studentsPath, 'utf8');
const appJs = fs.readFileSync(appPath, 'utf8');

// Embed CSS
html = html.replace(
  '<link rel="stylesheet" href="index.css">',
  `<style>\n${css}\n</style>`
);

// Clean comments from JS to prevent students inspecting secrets
function stripComments(code) {
  return code
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
}

const combinedJs = `
${stripComments(studentsJs)}
${stripComments(appJs)}
`;

html = html.replace(
  '<script src="students.js"></script>\n  <script src="app.js"></script>',
  `<script>\n${combinedJs}\n</script>`
);

html = html.replace(
  /<script src="students\.js"><\/script>[\r\n\s]*<script src="app\.js"><\/script>/,
  `<script>\n${combinedJs}\n</script>`
);

// Strip all HTML comments
html = html.replace(/<!--[\s\S]*?-->/g, '');

const outName = '课堂互动系统Pro-单文件便携版.html';
const outPath = path.join(__dirname, outName);
fs.writeFileSync(outPath, html, 'utf8');
console.log(`Successfully generated standalone HTML file: ${outName} (${(html.length / 1024).toFixed(1)} KB)`);
