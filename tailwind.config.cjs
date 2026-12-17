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
        // Paper and olive ink
        slate: {
          50: '#F6F5EE',
          100: '#EDEDE2',
          200: '#D5D6C8',
          300: '#A3A68F',
          400: '#898D73',
          500: '#656951',
          600: '#50543F',
          700: '#383B29',
          800: '#323626',
          900: '#232619',
          950: '#14170D',
        },
        // Brand scale for light and dark surfaces
        brand: {
          50: '#EFF0DE',
          100: '#E3E6CB',
          200: '#D2D9AE',
          300: '#C8D393',
          400: '#BBC982',
          500: '#879450',
          600: '#535E32',
          700: '#3B4520',
          800: '#353B1F',
          900: '#282E18',
          950: '#1C200F',
        },
        msc: {
          brand: '#535E32',
          brandDark: '#BBC982',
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
