import forms from '@tailwindcss/forms'
/** KSR FIBER Navy & White design system (from Stitch design_system.md) */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        navy: { DEFAULT: '#142B4A', hover: '#1B3150', muted: '#324768' },
        accent: '#0866D9',
        canvas: '#F5F7FC',
        line: '#E4EAF2',
        ink: '#17243A',
        ink2: '#526075',
        muted: '#7B8798',
        tint: '#EBF1FF',
        success: { DEFAULT: '#16834A', bg: '#ECFDF3', fg: '#14532D' },
        warning: { DEFAULT: '#E58A16', bg: '#FFF7ED', fg: '#8B5000' },
        danger: { DEFAULT: '#DC3545', bg: '#FFEDEC', fg: '#92001F' },
      },
      fontFamily: {
        headline: ['"Red Hat Text"', 'sans-serif'],
        body: ['"Instrument Sans"', 'sans-serif'],
        mono: ['"Source Code Pro"', 'monospace'],
      },
    },
  },
  plugins: [forms],
}
