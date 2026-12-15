/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: 'class',
  content: [
    './popup.html',
    './options.html',
    './src/**/*.{ts,tsx,css}',
  ],
  theme: {
    extend: {
      colors: {
        // Calm warm-editorial neutrals
        slate: {
          50: '#F6F7F4',
          100: '#ECEFEA',
          200: '#D8DFDC',
          300: '#B8C4BF',
          400: '#7F918B',
          500: '#54655F',
          600: '#42524D',
          700: '#2A3734',
          800: '#1E2826',
          900: '#171F1D',
          950: '#0F1413',
        },
        // Explicit brand pine-teal scale (WCAG AA verified: #FFFFFF on #0F766E = 5.47:1, #081715 on #2DD4BF = 9.86:1)
        brand: {
          50: '#F0FAF8',
          100: '#D8F3EE',
          200: '#B0E6DC',
          300: '#7AD3C6',
          400: '#2DD4BF',
          500: '#14B8A6',
          600: '#0F766E',
          700: '#0B5D56',
          800: '#0D4A45',
          900: '#113A37',
          950: '#0A2523',
        },
        msc: {
          brand: '#0F766E',
          brandDark: '#2DD4BF',
          spelling: '#DC2626',
          punctuation: '#C2410C',
          logic: '#1D4ED8',
          style: '#6D28D9',
          clean: '#15803D',
        },
      },
      fontFamily: {
        sans: [
          '"Golos Text"',
          '-apple-system',
          'BlinkMacSystemFont',
          '"Segoe UI"',
          'Roboto',
          'sans-serif',
        ],
      },
      boxShadow: {
        'msc-card': '0 12px 28px -8px rgba(17, 24, 22, 0.2), 0 2px 8px -2px rgba(17, 24, 22, 0.08)',
        'msc-badge': '0 2px 6px rgba(17, 24, 22, 0.14)',
      },
    },
  },
  plugins: [],
};
