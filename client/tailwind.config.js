import { readBrand } from '../shared/brand.js';

// Cores da marca (shared/brand.js): VITE_APP_COLOR*, VITE_APP_INK* no build.
// O vite.config.js põe as VITE_APP_* do client/.env em process.env antes daqui.
const brand = readBrand(process.env, ['VITE_APP_']);

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        brand: { DEFAULT: brand.color, dark: brand.colorDark, light: brand.colorLight },
        ink: { DEFAULT: brand.ink, dark: brand.inkDark },
      },
    },
  },
  plugins: [],
};
