'use strict';
/*
 * Arayüz betiği src/ altında ekranlara göre parçalıdır; derleme parçaları ad sırasıyla
 * uç uca ekleyip app.js dosyasını yazar. Parçalar aynı kapsamı paylaşır, sıra önemlidir.
 */
const fs = require('node:fs');
const path = require('node:path');

const APP_TAG = '<script src="./app.js"></script>';
const sourceFiles = root => fs.readdirSync(path.join(root, 'src')).filter(name => name.endsWith('.js')).sort()
  .map(name => ({ name, text: fs.readFileSync(path.join(root, 'src', name), 'utf8') }));
const readSource = root => sourceFiles(root).map(file => file.text).join('');

/** index.html ile app.js tek metin olarak: testler ve denetimler ekranı betiğiyle birlikte görür. */
function readPage(root) {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  if (html.split(APP_TAG).length !== 2) throw new Error('index.html app.js dosyasını bir kez yüklemelidir.');
  const script = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
  return html.replace(APP_TAG, () => '<script>\n' + script + '</script>');
}

module.exports = { sourceFiles, readSource, readPage };
