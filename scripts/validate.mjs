import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { contentSecurityPolicy } from './csp.mjs';
import pageTools from './page.cjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');

const document = read('index.html');
const html = pageTools.readPage(root); // index.html ile app.js birlikte denetlenir
const manifest = JSON.parse(read('manifest.webmanifest'));
const firebaseConfig = JSON.parse(read('firebase.json'));
const worker = read('service-worker.js');
const logic = read('app-logic.js');
const analytics = read('analytics-engine.js');
const productCatalog = read('product-catalog.js');
const ledger = read('ledger.js');
const cloud = read('cloud-sync.js');

assert.match(html, /<html lang="tr">/i, 'HTML document must declare Turkish language');
for (const file of ['chart.umd.js', 'supabase.js', 'icons.js']) {
  assert.ok(html.includes(`<script src="./vendor/${file}"></script>`), `vendor/${file} must load before app code`);
}
assert.ok(html.indexOf('./vendor/tailwind.css') > html.indexOf('./design-system.css'), 'Compiled utilities must load after the design system');
assert.doesNotMatch(html, /<(?:script|link|img)[^>]+(?:src|href)="https?:/i, 'The app must not depend on any remote asset');
// Every inline script must be allowed by the enforced policy; a stale hash would leave the live app blank.
const enforcedPolicy = firebaseConfig.hosting.headers.flatMap(entry => entry.headers).find(entry => entry.key === 'Content-Security-Policy');
assert.equal(enforcedPolicy?.value, contentSecurityPolicy(document), 'Content-Security-Policy is stale: run "npm run build"');
// Telefona app.js gider; src/ düzenlenip derleme unutulursa değişiklik canlıya çıkmaz.
assert.ok(read('app.js') === pageTools.readSource(root), 'app.js is stale: run "npm run build"');
assert.ok(ledger === pageTools.readLedger(root), 'ledger.js is stale: run "npm run build"');
// Parçalar tek kapsamda birleşir: aynı adlı ikinci işlev ilkini sessizce ezer. Ekran ile defter ayrı kapsamdır.
for (const [folder, files] of [['src/', pageTools.sourceFiles(root)], ['src/ledger/', pageTools.ledgerFiles(root)]]) {
  const functionHomes = new Map();
  for (const file of files) {
    new vm.Script(file.text, { filename: folder + file.name });
    for (const [, name] of file.text.matchAll(folder === 'src/' ? /^    (?:async )?function\*? *(\w+)/gm : /^  (?:async )?function\*? *(\w+)/gm)) {
      assert.ok(!functionHomes.has(name), `${name} işlevi iki kez tanımlı: ${folder}${functionHomes.get(name)} ve ${folder}${file.name}`);
      functionHomes.set(name, file.name);
    }
  }
}
assert.ok(firebaseConfig.hosting.ignore.includes('src/**'), 'Hosting must not publish the unbundled sources');
// "**/.*" yalnız gizli klasörün adını kapsar; içindekiler (ör. .git/config) ayrı kuralla dışarıda kalır.
assert.ok(firebaseConfig.hosting.ignore.includes('**/.*/**'), 'Hosting must not publish files inside hidden folders such as .git');
assert.match(html, /<script src="\.\/cloud-sync\.js"><\/script>/, 'Cloud sync adapter must load');
assert.match(html, /<script src="\.\/app-logic\.js"><\/script>/, 'app-logic.js must load before app code');
assert.match(html, /<script src="\.\/analytics-engine\.js"><\/script>/, 'Analytics engine must load before app code');
assert.match(html, /<script src="\.\/product-catalog\.js"><\/script>/, 'Dynamic product catalog must load before app code');
assert.match(html, /product-catalog\.js"><\/script>\s*<script src="\.\/ledger\.js"><\/script>/, 'Ledger must load after the logic and the catalog it depends on');
// Hesap dosyaları ekransız sınanır: sayfaya, depoya ve bildirime dokunamaz.
for (const [name, source] of [['app-logic.js', logic], ['product-catalog.js', productCatalog], ['ledger.js', ledger], ['analytics-engine.js', analytics]]) {
  const code = source.replace(/\/\/.*$/gm, '');
  assert.doesNotMatch(code, /\b(?:document|localStorage|sessionStorage)\s*[.[]|\bwindow\.(?!Hasat)|\b(?:showToast|saveState|renderAll|alert|confirm|prompt)\(/, name + ' ekrana veya depoya dokunmamalıdır');
}
// Para ve stok hesabı ekrana geri sızmasın: kayıt yalnız kayıt, yedek ve açılış dosyalarında yer değiştirir; içine hiçbir ekran yazmaz.
for (const file of pageTools.sourceFiles(root)) {
  const code = file.text.replace(/(^|\s)\/\/.*$/gm, '$1'), where = 'src/' + file.name + ': ';
  assert.doesNotMatch(code, /\bstate(?:\??\.\w+|\[[^\]]*\])+\s*(?:=(?![=>])|[-+*/|&?]{1,2}=|\+\+|--)|(?:\+\+|--|\bdelete\s+)state\b[.[]|\bObject\.assign\(\s*state\b|\bstate(?:\??\.\w+|\[[^\]]*\])+\.(?:push|unshift|splice|sort|pop|shift|reverse|fill)\(/, where + 'kayıt ekranda değiştirilmez; işlem src/ledger/ altına yazılır ve commitResult ile uygulanır');
  if (!['01-kayit.js', '07-yedek-ve-gorevler.js', '21-baslangic.js'].includes(file.name)) assert.doesNotMatch(code, /(?:^|[;{}(]\s*)state\s*=(?!=)|\bsaveState\(/m, where + 'kayıt yalnız commitResult ile yazılır');
}
assert.match(html, /id="orderForm"/, 'Order form must exist');
assert.match(html, /id="procForm"/, 'Procurement form must exist');
assert.match(html, /id="analyticsTrendGranularity"/, 'Analytics trend must expose daily, weekly and monthly views');
assert.match(html, /data-analytics-audit-index/, 'Audit findings must be individually actionable');
assert.match(analytics, /function aggregateTrend\(/, 'Analytics engine must provide tested calendar-bucket aggregation');
assert.match(html, /id="orderPartialPaymentWrap"/, 'Partial payment amount input must be present');
assert.match(html, /option value="Kısmen Ödendi"/, 'Partial payment status must be available');
assert.match(html, /data-order-collected=/, 'Order list must support inline collected amount updates');
assert.match(html, /function syncOrderPaymentForm\(\)/, 'Order form must synchronize partial payment amount visibility');
assert.match(html, /Yerel güvenlik kopyası oluşturulamadı; bulut verisi yüklenmedi/, 'Cloud state must not replace local data if the local safety backup fails');
assert.match(html, /Bulut geçiş yedeği oluşturulamadı; bulut verisi yüklenmedi/, 'Cloud schema migration must fail closed if its backup cannot be created');
assert.match(ledger, /const LAST_SCHEMA = 12;/, 'Schema 12 stable product-ID migration must be present');
assert.match(html, /id="productPackages"/, 'Product management must allow custom packaging definitions');
assert.match(ledger, /purchaseToStockFactorSnapshot/, 'Procurement stock conversion must be snapshotted per batch');
assert.match(html, /saleToStockFactorSnapshot/, 'Sales, waste and consignment conversion must be snapshotted per movement');
assert.match(ledger, /HasatProductCatalog\.attachProductIds\(book, book\.productCatalog\)/, 'Existing operational records must be linked to stable product IDs');
assert.match(logic, /if \(order && order\.payment === 'Kısmen Ödendi'\)/, 'Collected total must honor partial payment amount');

assert.match(html, /function getSupplierPayable\(record\)/, 'Supplier debt must use a single explicit payment-basis helper');
assert.match(html, /function getLegacyUnallocatedBalance\(record\)/, 'Legacy payment allocations must remain separately visible');
assert.match(html, /supplierPaidAmount/, 'New procurement records must store supplier-only payments');
assert.match(html, /getSupplierPayable\(p\)/, 'Procurement dashboards and reports must use the shared supplier payable calculation');
assert.match(html, /paymentBasis: Object\.prototype\.hasOwnProperty/, 'AI source export must identify legacy versus supplier-only payment basis');
assert.match(html, /data-line-unit=/, 'Order quantity unit must be explicit in each product line');
assert.match(html, /productQuantityStep\(line\.product\)/, 'Order quantity step must come from the selected product definition');
assert.match(html, /normalizeState\(candidate\)/, 'JSON import must use state normalization');
assert.match(html, /writeStoredState\(JSON\.stringify\(state\)\)/, 'Local persistence must be implemented');
assert.doesNotMatch(html, /payment\s+is\s+not\s+defined/i, 'A prior runtime error must not be hard-coded');

// All inline scripts must parse independently in Node's JavaScript parser.
const inlineScripts = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)]
  .map((match) => match[1])
  .filter((source) => source.trim());
assert.ok(inlineScripts.length >= 2, 'Expected inline application scripts');
inlineScripts.forEach((source, index) => new vm.Script(source, { filename: `index.inline.${index}.js` }));
new vm.Script(worker, { filename: 'service-worker.js' });
new vm.Script(logic, { filename: 'app-logic.js' });
new vm.Script(analytics, { filename: 'analytics-engine.js' });
new vm.Script(productCatalog, { filename: 'product-catalog.js' });
new vm.Script(ledger, { filename: 'ledger.js' });
new vm.Script(cloud, { filename: 'cloud-sync.js' });

// Catch duplicate IDs, which can silently bind controls to the wrong element.
const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1]);
const duplicateIds = ids.filter((id, index) => ids.indexOf(id) !== index);
assert.deepEqual([...new Set(duplicateIds)], [], `Duplicate HTML ids: ${duplicateIds.join(', ')}`);
const idSet = new Set(ids);
const staticIdReferences = [...html.matchAll(/getElementById\('([^']+)'\)/g)].map((match) => match[1]);
const missingIdReferences = [...new Set(staticIdReferences.filter((id) => !idSet.has(id)))];
assert.deepEqual(missingIdReferences, [], `getElementById references missing HTML ids: ${missingIdReferences.join(', ')}`);

// Packaging stock changes only through "Alım gir" and "Düzenle": cards hold no free inputs.
const pkgCards = html.match(/function renderPackagingCosts\(\) \{([\s\S]*?)\n    \}\n/);
assert.ok(pkgCards, 'Packaging card renderer must exist');
assert.doesNotMatch(pkgCards[1], /<input/, 'Packaging cards must not contain free stock or cost inputs');
// Typing a purchase must not rebuild the form or the page on every keystroke.
const pkgBuyPreview = html.match(/function renderPackageBuyPreview\(\) \{([\s\S]*?)\n    \}\n/);
assert.ok(pkgBuyPreview, 'Packaging purchase preview must exist');
assert.doesNotMatch(pkgBuyPreview[1], /innerHTML|renderAll\(|renderPackagingCosts\(/, 'Packaging purchase form must not be rebuilt while the user types');

// Verify every local PWA asset is present, including all precached files and icons.
for (const icon of manifest.icons || []) {
  const source = icon.src;
  assert.ok(!/^(https?:)?\/\//i.test(source), `Unexpected remote manifest icon: ${source}`);
  assert.ok(fs.existsSync(path.join(root, source.replace(/^\.\//, ''))), `Missing manifest icon: ${source}`);
}
const shellMatch = worker.match(/const APP_SHELL = \[([\s\S]*?)\];/);
assert.ok(shellMatch, 'Service worker app shell declaration must exist');
const shellAssets = [...shellMatch[1].matchAll(/'([^']+)'/g)].map((match) => match[1]);
assert.ok(shellAssets.includes('./app.js'), 'Screen code must be precached for offline startup');
assert.ok(shellAssets.includes('./app-logic.js'), 'App logic must be precached for offline startup');
assert.ok(shellAssets.includes('./analytics-engine.js'), 'Analytics engine must be precached for offline startup');
assert.ok(shellAssets.includes('./product-catalog.js'), 'Product catalog must be precached for offline startup');
for (const [, asset] of document.matchAll(/<(?:script src|link rel="stylesheet" href)="(\.\/[^"]+)"/g)) {
  assert.ok(shellAssets.includes(asset), `${asset} must be precached for offline startup`);
}
for (const [, font] of read('vendor/fonts.css').matchAll(/url\(\.\/([^)]+)\)/g)) {
  assert.ok(shellAssets.includes('./vendor/' + font), `Font must be precached: ${font}`);
}
assert.ok(shellAssets.includes('./cloud-sync.js'), 'Cloud adapter must be precached for offline startup');
for (const asset of shellAssets) {
  assert.ok(fs.existsSync(path.join(root, asset.replace(/^\.\//, ''))), `Missing service worker asset: ${asset}`);
}

assert.equal(firebaseConfig.hosting.public, '.', 'Firebase Hosting must publish the project root');
assert.ok(fs.existsSync(path.join(root, 'tests/app-logic.test.cjs')), 'Regression test suite must exist');
assert.ok(fs.existsSync(path.join(root, 'tests/cloud-sync.test.cjs')), 'Cloud sync regression tests must exist');
assert.match(read('.github/workflows/firebase-hosting.yml'), /node scripts\/validate\.mjs/);
assert.match(read('.github/workflows/firebase-hosting.yml'), /node --test tests\/\*\.test\.cjs/);

console.log(`HasatDefter validation passed: ${inlineScripts.length} inline script(s), ${ids.length} unique IDs, ${shellAssets.length} app-shell assets.`);

assert.doesNotMatch(html, /pendingWrite|pendingSave|__hasatAutoConfirmSaves/, 'Kayıtlar ek onay istemeden tek adımda yazılır');
assert.match(html, /function undoLastSave/, 'Son işlem bildirimden geri alınabilmelidir');
assert.match(html, /if \(storedElsewhere\(\)\) return failSave/, 'Başka sekmenin kaydı ezilmemelidir');
assert.match(html, /id="cloudConflictPanel"/, 'İki cihaz çakışınca kullanıcı tarafı seçebilmelidir');
assert.match(html, /id="safetyCopies"/, 'Cihazdaki güvenlik kopyaları ekrandan geri yüklenebilmelidir');
assert.match(html, /id="procAdvance"/, 'Procurement must have a separate supplier advance field');
assert.match(html, /supplierAdvanceAmount/, 'Supplier advances must be represented independently of payable debt');
assert.match(analytics, /supplierAdvanceTotal/, 'Analytics must total supplier advances separately');

for (const key of ['weeklyClosings', 'customerGroups', 'stockAuditIssues', 'consignments', 'wasteLogs']) {
  assert.ok(html.includes("key:'" + key + "'"), key + ' iki cihaz karşılaştırmasında gösterilmelidir');
}
assert.match(ledger, /supplierAdvanceApplications/, 'Every consumed advance must retain a source application ledger');
assert.match(ledger, /supplierAdvanceAppliedAmount/, 'Procurement must retain the applied advance total');
assert.match(ledger, /function buildSupplierAdvanceApplications/, 'Supplier advances must be applied by supplier and source balance');
assert.match(ledger, /getSupplierAdvanceUsed/, 'Advance sources used by later procurements must remain protected');
assert.match(html, /id="procAdvanceAppliedPreview"/, 'Procurement must preview the automatic advance offset');
assert.match(html, /Üreticiye Fazla Verilen \(₺\)/, 'New intentional overpayment must have its own labeled field');
for (const choice of ['Sonraki alımdan düş (avans)', 'Karar vermedim, geri isteyebilirim', 'Geri istemiyorum']) {
  assert.ok(html.includes('>' + choice + '</option>'), 'Overpayment choice must remain available: ' + choice);
}
assert.match(analytics, /supplierAdvanceAppliedTotal/, 'Analytics must report applied supplier advances separately');
assert.match(analytics, /advanceUseMap/, 'Analytics must reconcile advance usage against source balances');
assert.match(analytics, /farklı tedarikçiye mahsup edilmiş/, 'Audit must detect cross-supplier advance applications');
assert.match(worker, /const CACHE_NAME = `\$\{CACHE_PREFIX\}app-v\d+(?:\.\d+)*`;/, 'Service worker must declare a versioned cache name (bump the number when shipping app-shell changes)');
assert.match(read('design-system.css'), /Premium Nature/, 'Record-entry forms must use the approved Premium Nature design');
assert.match(html, /value="Kısmen Ödendi"/, 'Partial payment choice must remain available');
assert.match(html, /id="orderCollectedAmount"/, 'Partial payment amount must remain available');
