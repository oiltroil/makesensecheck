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
        msc: {
          brand: '#2563EB',
          brandDark: '#3B82F6',
          spelling: '#EF4444',
          punctuation: '#F97316',
          logic: '#3B82F6',
          style: '#8B5CF6',
          clean: '#10B981',
        },
      },
      fontFamily: {
        sans: [
          'Inter',
          '-apple-system',
          'BlinkMacSystemFont',
          '"Segoe UI"',
          'Roboto',
          'sans-serif',
        ],
      },
      boxShadow: {
        'msc-card': '0 12px 32px -4px rgba(15, 23, 42, 0.18), 0 4px 12px -2px rgba(15, 23, 42, 0.08)',
        'msc-badge': '0 4px 14px rgba(15, 23, 42, 0.16)',
      },
    },
  },
  plugins: [],
};
