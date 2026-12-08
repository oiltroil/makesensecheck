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
        // Chistovik calm Scandinavian-editorial neutrals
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
        // Deliberate pine-teal accent (WCAG AA verified on light & dark)
        blue: {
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
          punctuation: '#EA580C',
          logic: '#2563EB',
          style: '#7C3AED',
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
        'msc-card': '0 14px 32px -8px rgba(17, 24, 22, 0.22), 0 4px 12px -4px rgba(17, 24, 22, 0.08)',
        'msc-badge': '0 2px 8px rgba(17, 24, 22, 0.14)',
      },
    },
  },
  plugins: [],
};
