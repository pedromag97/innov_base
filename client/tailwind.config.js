/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        // Identidade "+ INNOVATION": azul-aço (marca) + cinza-ardósia (fundos).
        brand: { DEFAULT: '#4e8ca8', dark: '#3d7391', light: '#72aec9' },
        ink: { DEFAULT: '#3e4c54', dark: '#333f46' },
      },
    },
  },
  plugins: [],
};
