'use strict';
/*
 * Arayüz betiği src/ altında ekranlara göre parçalıdır; derleme parçaları ad sırasıyla
 * uç uca ekleyip app.js dosyasını yazar. Parçalar aynı kapsamı paylaşır, sıra önemlidir.
 */
const fs = require('node:fs');
const path = require('node:path');

const APP_TAG = '<script src="./app.js"></script>';
const sourceFiles = (root, folder = 'src') => fs.readdirSync(path.join(root, folder)).filter(name => name.endsWith('.js')).sort()
  .map(name => ({ name, text: fs.readFileSync(path.join(root, folder, name), 'utf8') }));
const readSource = root => sourceFiles(root).map(file => file.text).join('');

/** Hesap dosyası ledger.js: src/ledger parçaları tek kapsamda birleşir, üst düzey bütün işlevler dışarı açılır. */
const ledgerFiles = root => sourceFiles(path.join(root, 'src'), 'ledger');
function readLedger(root) {
  const body = ledgerFiles(root).map(file => file.text).join('\n');
  const names = [...body.matchAll(/^  function (\w+)/gm)].map(match => match[1]);
  return `// npm run build üretir, elle düzenlenmez: kaynak src/ledger/ altındadır.
(function (root, factory) {
  const inNode = typeof module === 'object' && module.exports;
  const api = inNode ? factory(require('./app-logic.js'), require('./product-catalog.js')) : factory(root.HasatLogic, root.HasatProductCatalog);
  if (inNode) module.exports = api;
  root.HasatLedger = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (HasatLogic, HasatProductCatalog) {
  'use strict';

${body}
  return Object.freeze({
    ${names.join(',\n    ')}
  });
});
`;
}

/** index.html ile app.js tek metin olarak: testler ve denetimler ekranı betiğiyle birlikte görür. */
function readPage(root) {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  if (html.split(APP_TAG).length !== 2) throw new Error('index.html app.js dosyasını bir kez yüklemelidir.');
  const script = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
  return html.replace(APP_TAG, () => '<script>\n' + script + '</script>');
}

module.exports = { sourceFiles, ledgerFiles, readSource, readLedger, readPage };
