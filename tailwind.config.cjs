/** Derlenmiş yardımcı sınıflar: `npm run build` → vendor/tailwind.css */
module.exports = {
  content: ['./index.html', './app.js', './app-logic.js', './analytics-engine.js', './product-catalog.js', './ledger.js', './cloud-sync.js'],
  theme: {
    extend: {
      fontFamily: { sans: ['Inter', 'system-ui', 'sans-serif'] },
      colors: {
        olive: { 50: '#f5f7f2', 100: '#e7ede0', 200: '#cfdcc4', 300: '#aabf9c', 600: '#4d6b3c', 700: '#3c552f', 800: '#2f4326' },
        amberwarm: { 50: '#fdf8ee', 100: '#faedd2', 600: '#b46916', 700: '#8f500e' }
      }
    }
  }
};
