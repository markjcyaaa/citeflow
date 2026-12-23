/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        canvas: '#F8F9FB',
        surface: '#FFFFFF',
        hairline: '#E7E9EE',
        ink: {
          DEFAULT: '#19202D',
          secondary: '#596273',
          muted: '#94A3B8',
        },
        brand: {
          DEFAULT: '#4338CA',
          tint: '#EEF2FF',
        },
        verified: {
          DEFAULT: '#15803D',
          bg: '#F0FDF4',
        },
        minor: {
          DEFAULT: '#1D4ED8',
          bg: '#EFF6FF',
        },
        conflict: {
          DEFAULT: '#C2410C',
          bg: '#FFF7ED',
        },
        error: {
          DEFAULT: '#B91C1C',
          bg: '#FEF2F2',
        },
        unmatched: {
          DEFAULT: '#475569',
          bg: '#F1F5F9',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        serif: ['Georgia', '"Noto Serif SC"', 'serif'],
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'Consolas', 'monospace'],
      },
      boxShadow: {
        card: '0 1px 2px rgba(15, 23, 42, 0.04), 0 6px 20px rgba(15, 23, 42, 0.04)',
      },
    },
  },
  plugins: [],
};
