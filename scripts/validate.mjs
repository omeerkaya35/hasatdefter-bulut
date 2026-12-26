import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { contentSecurityPolicy } from './csp.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');

const html = read('index.html');
const manifest = JSON.parse(read('manifest.webmanifest'));
const firebaseConfig = JSON.parse(read('firebase.json'));
const worker = read('service-worker.js');
const logic = read('app-logic.js');
const analytics = read('analytics-engine.js');
const productCatalog = read('product-catalog.js');
const cloud = read('cloud-sync.js');

assert.match(html, /<html lang="tr">/i, 'HTML document must declare Turkish language');
for (const file of ['chart.umd.js', 'supabase.js', 'icons.js']) {
  assert.ok(html.includes(`<script src="./vendor/${file}"></script>`), `vendor/${file} must load before app code`);
}
assert.ok(html.indexOf('./vendor/tailwind.css') > html.indexOf('./design-system.css'), 'Compiled utilities must load after the design system');
assert.doesNotMatch(html, /<(?:script|link|img)[^>]+(?:src|href)="https?:/i, 'The app must not depend on any remote asset');
// Every inline script must be allowed by the enforced policy; a stale hash would leave the live app blank.
const enforcedPolicy = firebaseConfig.hosting.headers.flatMap(entry => entry.headers).find(entry => entry.key === 'Content-Security-Policy');
assert.equal(enforcedPolicy?.value, contentSecurityPolicy(html), 'Content-Security-Policy is stale: run "npm run build"');
// "**/.*" yalnız gizli klasörün adını kapsar; içindekiler (ör. .git/config) ayrı kuralla dışarıda kalır.
assert.ok(firebaseConfig.hosting.ignore.includes('**/.*/**'), 'Hosting must not publish files inside hidden folders such as .git');
assert.match(html, /<script src="\.\/cloud-sync\.js"><\/script>/, 'Cloud sync adapter must load');
assert.match(html, /<script src="\.\/app-logic\.js"><\/script>/, 'app-logic.js must load before app code');
assert.match(html, /<script src="\.\/analytics-engine\.js"><\/script>/, 'Analytics engine must load before app code');
assert.match(html, /<script src="\.\/product-catalog\.js"><\/script>/, 'Dynamic product catalog must load before app code');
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
assert.match(html, /merged\.schemaVersion = 12/, 'Schema 12 stable product-ID migration must be present');
assert.match(html, /id="productPackages"/, 'Product management must allow custom packaging definitions');
assert.match(html, /purchaseToStockFactorSnapshot/, 'Procurement stock conversion must be snapshotted per batch');
assert.match(html, /saleToStockFactorSnapshot/, 'Sales, waste and consignment conversion must be snapshotted per movement');
assert.match(html, /HasatProductCatalog\.attachProductIds\(merged, merged\.productCatalog\)/, 'Existing operational records must be linked to stable product IDs');
assert.match(logic, /if \(order && order\.payment === 'Kısmen Ödendi'\)/, 'Collected total must honor partial payment amount');

assert.match(html, /function getSupplierPayable\(record\)/, 'Supplier debt must use a single explicit payment-basis helper');
assert.match(html, /function getLegacyUnallocatedBalance\(record\)/, 'Legacy payment allocations must remain separately visible');
assert.match(html, /supplierPaidAmount/, 'New procurement records must store supplier-only payments');
assert.match(html, /getSupplierPayable\(p\)/, 'Procurement dashboards and reports must use the shared supplier payable calculation');
assert.match(html, /paymentBasis: Object\.prototype\.hasOwnProperty/, 'AI source export must identify legacy versus supplier-only payment basis');
assert.match(html, /data-line-unit=/, 'Order quantity unit must be explicit in each product line');
assert.match(html, /productQuantityStep\(line\.product\)/, 'Order quantity step must come from the selected product definition');
assert.match(html, /normalizeState\(candidate\)/, 'JSON import must use state normalization');
assert.match(html, /localStorage\.setItem\(STORAGE_KEY, JSON\.stringify\(state\)\)/, 'Local persistence must be implemented');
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
new vm.Script(cloud, { filename: 'cloud-sync.js' });

// Catch duplicate IDs, which can silently bind controls to the wrong element.
const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1]);
const duplicateIds = ids.filter((id, index) => ids.indexOf(id) !== index);
assert.deepEqual([...new Set(duplicateIds)], [], `Duplicate HTML ids: ${duplicateIds.join(', ')}`);
const idSet = new Set(ids);
const staticIdReferences = [...html.matchAll(/getElementById\('([^']+)'\)/g)].map((match) => match[1]);
const missingIdReferences = [...new Set(staticIdReferences.filter((id) => !idSet.has(id)))];
assert.deepEqual(missingIdReferences, [], `getElementById references missing HTML ids: ${missingIdReferences.join(', ')}`);

// Editing packaging costs must not recreate the inputs on every keystroke.
const pkgInputHandler = html.match(/getElementById\('pkgCostGrid'\)\.addEventListener\('input', e => \{([\s\S]*?)\n    \}\);/);
assert.ok(pkgInputHandler, 'Packaging cost input listener must exist');
assert.doesNotMatch(pkgInputHandler[1], /renderPackagingCosts\(\)/, 'Packaging inputs must not be rebuilt while the user types');
assert.match(html, /getElementById\('pkgCostGrid'\)\.addEventListener\('change'/, 'Packaging grid should refresh after editing finishes');

// Verify every local PWA asset is present, including all precached files and icons.
for (const icon of manifest.icons || []) {
  const source = icon.src;
  assert.ok(!/^(https?:)?\/\//i.test(source), `Unexpected remote manifest icon: ${source}`);
  assert.ok(fs.existsSync(path.join(root, source.replace(/^\.\//, ''))), `Missing manifest icon: ${source}`);
}
const shellMatch = worker.match(/const APP_SHELL = \[([\s\S]*?)\];/);
assert.ok(shellMatch, 'Service worker app shell declaration must exist');
const shellAssets = [...shellMatch[1].matchAll(/'([^']+)'/g)].map((match) => match[1]);
assert.ok(shellAssets.includes('./app-logic.js'), 'App logic must be precached for offline startup');
assert.ok(shellAssets.includes('./analytics-engine.js'), 'Analytics engine must be precached for offline startup');
assert.ok(shellAssets.includes('./product-catalog.js'), 'Product catalog must be precached for offline startup');
for (const [, asset] of html.matchAll(/<(?:script src|link rel="stylesheet" href)="(\.\/[^"]+)"/g)) {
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

assert.match(html, /id="pendingSaveReviewModal"/, 'All record changes must wait for a final review and confirmation');
assert.match(html, /Onayla ve kaydet/, 'Review dialog must expose an explicit final confirmation');
assert.match(html, /pendingWriteOriginal/, 'The last committed state must be retained for rollback');
assert.match(html, /protectLocalChanges/, 'Cloud refreshes must not overwrite a pending local review');
assert.match(html, /id="procAdvance"/, 'Procurement must have a separate supplier advance field');
assert.match(html, /supplierAdvanceAmount/, 'Supplier advances must be represented independently of payable debt');
assert.match(analytics, /supplierAdvanceTotal/, 'Analytics must total supplier advances separately');

assert.match(html, /__hasatTestMode === true && window\.__hasatAutoConfirmSaves === true/, 'Auto-confirm must be isolated to the explicit test harness and unavailable in production');
assert.match(html, /key:'weeklyClosings'/, 'Weekly closing records must be included in the final review diff');
assert.match(html, /key:'customerGroups'/, 'Customer group changes must be included in the final review diff');
assert.match(html, /key:'stockAuditIssues'/, 'Stock audit record changes must be included in the final review diff');
assert.match(html, /function pendingNestedArrayText/, 'Nested order lines and stock movements must be shown in the review diff');
assert.match(html, /pendingWriteAction.toLocaleLowerCase\('tr-TR'\).includes\('güncelle'\)\?'Güncelle'/, 'Update confirmations must use the explicit Güncelle action');
assert.match(html, /return 'Kaydet';/, 'Unclassified business data changes must still require an explicit Kaydet confirmation');
for (const formId of ['orderForm','procForm','wasteForm','consForm','costPackageForm','operatingExpenseForm','customerForm','reminderForm','taskForm','pkgAddForm','groupForm']) {
  assert.match(html, new RegExp("id==='" + formId + "'"), formId + ' must map to a final confirmation action');
}
assert.match(html, /supplierAdvanceApplications/, 'Every consumed advance must retain a source application ledger');
assert.match(html, /supplierAdvanceAppliedAmount/, 'Procurement must retain the applied advance total');
assert.match(html, /function buildSupplierAdvanceApplications/, 'Supplier advances must be applied by supplier and source balance');
assert.match(html, /getSupplierAdvanceUsed/, 'Advance sources used by later procurements must remain protected');
assert.match(html, /id="procAdvanceAppliedPreview"/, 'Procurement must preview the automatic advance offset');
assert.match(html, /Üreticiye Fazla Verilen \(₺\)/, 'New intentional overpayment must have its own labeled field');
for (const choice of ['Sonraki alımdan düş (avans)', 'Karar vermedim, geri isteyebilirim', 'Geri istemiyorum']) {
  assert.ok(html.includes('>' + choice + '</option>'), 'Overpayment choice must remain available: ' + choice);
}
assert.match(analytics, /supplierAdvanceAppliedTotal/, 'Analytics must report applied supplier advances separately');
assert.match(analytics, /advanceUseMap/, 'Analytics must reconcile advance usage against source balances');
assert.match(analytics, /farklı tedarikçiye mahsup edilmiş/, 'Audit must detect cross-supplier advance applications');
assert.match(worker, /const CACHE_NAME = `\$\{CACHE_PREFIX\}app-v\d+(?:\.\d+)*`;/, 'Service worker must declare a versioned cache name (bump the number when shipping app-shell changes)');
assert.match(html, /Premium Nature/, 'Record-entry forms must use the approved Premium Nature design');
assert.match(html, /value="Kısmen Ödendi"/, 'Partial payment choice must remain available');
assert.match(html, /id="orderCollectedAmount"/, 'Partial payment amount must remain available');
