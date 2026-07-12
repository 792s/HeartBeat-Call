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

// Extract body innerHTML from index.html (excluding <script src="..."> tags and HTML comments)
let cleanHtml = rawHtml.replace(/<!--[\s\S]*?-->/g, '');
const bodyMatch = cleanHtml.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
let bodyContent = bodyMatch ? bodyMatch[1] : cleanHtml;
bodyContent = bodyContent
  .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
  .trim();

// Encode payloads to Base64 (UTF-8 safe)
const cssB64 = Buffer.from(cleanCss, 'utf8').toString('base64');
const htmlB64 = Buffer.from(bodyContent, 'utf8').toString('base64');
const jsB64 = Buffer.from(cleanJs, 'utf8').toString('base64');

const encryptedStandaloneHtml = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>课堂互动系统 Pro</title>
  <style>
    body { margin: 0; background: #090d16; overflow: hidden; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
  </style>
</head>
<body>
<script>
/* Secure Virtual Engine Loader */
(function(){
  var _0xc1 = "${cssB64}";
  var _0xc2 = "${htmlB64}";
  var _0xc3 = "${jsB64}";

  function _dec(s) {
    var raw = atob(s);
    var bytes = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) {
      bytes[i] = raw.charCodeAt(i);
    }
    return new TextDecoder('utf-8').decode(bytes);
  }

  var st = document.createElement('style');
  st.textContent = _dec(_0xc1);
  document.head.appendChild(st);

  document.body.innerHTML = _dec(_0xc2);

  var sc = document.createElement('script');
  sc.textContent = _dec(_0xc3);
  document.body.appendChild(sc);
})();
</script>
</body>
</html>`;

const outName = '课堂互动系统Pro-单文件便携版.html';
const outPath = path.join(__dirname, outName);
fs.writeFileSync(outPath, encryptedStandaloneHtml, 'utf8');
console.log(`Successfully generated encrypted standalone HTML file: ${outName} (${(encryptedStandaloneHtml.length / 1024).toFixed(1)} KB)`);

const outNameEn = 'Interactive-Classroom-Pro-Standalone.html';
const outPathEn = path.join(__dirname, outNameEn);
fs.writeFileSync(outPathEn, encryptedStandaloneHtml, 'utf8');
console.log(`Successfully generated encrypted standalone HTML file: ${outNameEn} (${(encryptedStandaloneHtml.length / 1024).toFixed(1)} KB)`);
