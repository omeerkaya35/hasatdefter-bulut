  // Ürün tanımı, liste fiyatı ve zeytinyağı katsayısı. Aynı değer iki yerde durduğu için hepsi birlikte yazılır:
  // fiyat `listPrices` ile ürün tanımında, katsayı `oilKgPerLiter` ile zeytinyağı tanımında.

  // Ürün tanımı kuralları hata atar; defterde bu, gerekçeli rettir.
  function changeCatalog(state, work) {
    return change(state, book => {
      book.productCatalog = book.productCatalog || [];
      book.listPrices = book.listPrices || {};
      try { return work(book); } catch (error) { return refuse(error.message || 'Ürün tanımı kaydedilemedi.'); }
    });
  }

  // id boşsa yeni ürün açılır. Adı değişen ürünün eski ada yazılmış fiyatı geçmiş için kalır.
  function saveProduct(state, id, fields) {
    if (id === 'prd_oil' && !isOilFactor(fields.saleToStockFactor)) {
      return refuse('Zeytinyağında "Satış → Stok" katsayısı 1 litrenin kaç kg olduğunu gösterir; 0,500 ile 1,000 arasında yazın. Ürün kaydedilmedi.');
    }
    return changeCatalog(state, book => {
      book.productCatalog = id ? HasatProductCatalog.updateProduct(book.productCatalog, id, fields) : HasatProductCatalog.createProduct(book.productCatalog, fields);
      const product = productCatalogEntry(book, id || fields.name);
      if (product) book.listPrices[product.name] = product.price;
      if (product && product.id === 'prd_oil') {
        book.oilKgPerLiter = product.saleToStockFactor;
        book.listPrices.ZeytinyağıBulk = product.bulkPrice;
      }
      return done(id ? 'Ürün tanımı güncellendi; ürün kimliği korundu.' : 'Yeni ürün tanımı oluşturuldu.');
    });
  }

  function archiveProduct(state, id) {
    return changeCatalog(state, book => {
      book.productCatalog = HasatProductCatalog.archiveProduct(book.productCatalog, id);
      return done('Ürün arşivlendi; geçmiş kayıtları korunuyor.');
    });
  }

  function restoreProduct(state, id) {
    return changeCatalog(state, book => {
      book.productCatalog = HasatProductCatalog.updateProduct(book.productCatalog, id, { active: true, archivedAt: null });
      return done('Ürün yeniden etkinleştirildi.');
    });
  }

  const isOilFactor = value => value >= 0.5 && value <= 1;

  // Yalnız yeni siparişlere uygulanır; eski kayıtlar kendi katsayısını saklar.
  function setOilFactor(state, value) {
    if (!isOilFactor(value)) return refuse('Dönüşüm katsayısı 0,500–1,000 kg/L arasında olmalıdır.');
    return changeCatalog(state, book => {
      book.oilKgPerLiter = Number(value.toFixed(3));
      if (productCatalogEntry(book, 'prd_oil', { includeArchived: true })) book.productCatalog = HasatProductCatalog.updateProduct(book.productCatalog, 'prd_oil', { saleToStockFactor: book.oilKgPerLiter });
      return done('Zeytinyağı dönüşüm katsayısı ' + num(book.oilKgPerLiter, 3, 3) + ' kg/L olarak kaydedildi.');
    });
  }

  // key: ürün adı veya zeytinyağının toptan fiyatı için "ZeytinyağıBulk".
  const priceOwner = (state, key) => productCatalogEntry(state, key === 'ZeytinyağıBulk' ? 'prd_oil' : key, { includeArchived: true });

  // Fiyat kutusunda, siparişe gerçekten uygulanan fiyat görünür.
  function listPriceOf(state, key) {
    const product = priceOwner(state, key);
    if (!product || key !== 'ZeytinyağıBulk') return getOrderListUnitPrice(state, key, '', 0);
    return product.bulkPrice > 0 && product.bulkPriceThreshold > 0 ? product.bulkPrice : getOrderListUnitPrice(state, 'prd_oil', '', 0);
  }

  function setListPrice(state, key, value) {
    return changeCatalog(state, book => {
      const price = positive(value), product = priceOwner(book, key), bulk = key === 'ZeytinyağıBulk';
      book.listPrices[key] = price;
      if (!product) return done();
      if (!bulk) book.listPrices[product.name] = price;
      book.productCatalog = HasatProductCatalog.updateProduct(book.productCatalog, product.id, bulk ? { bulkPrice: price, bulkPriceThreshold: product.bulkPriceThreshold || 3 } : { price });
      return done();
    });
  }
