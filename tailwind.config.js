/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        canvas: '#0B0E14',
        card: '#141923',
        elevated: '#1B2230',
        line: '#252E3E',
        ink: '#EDF2FA',
        muted: '#98A6BB',
        accent: '#8CB5FF',
        mint: '#78D9B1',
        danger: '#FF929C',
        amber: '#EAC28B',
      },
      fontFamily: {
        sans: [
          'Inter',
          '-apple-system',
          'BlinkMacSystemFont',
          '"Segoe UI"',
          '"Noto Sans SC"',
          'sans-serif',
        ],
      },
      boxShadow: { sheet: '0 -12px 64px #0008' },
    },
  },
  plugins: [],
};
