/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        // "Calm Slate" palette: cool neutral surfaces (most of the screen), one
        // calm blue accent for primary actions, links and selection. Green,
        // amber and red are kept for status only (done / warning / overdue).
        brand: {
          50: '#EFF4FE',
          100: '#DDE7FC',
          200: '#C2D4FA',
          300: '#98B6F5',
          400: '#6A93EE',
          500: '#4473E3',
          600: '#2F5BCB',
          700: '#2649A6',
          800: '#223E85',
          900: '#1F3566',
        },
        // Page background and quiet fills (kept under the old "cream" name so
        // every screen picks the new colours up without edits).
        cream: {
          DEFAULT: '#F4F6F9',
          50: '#FAFBFC',
          100: '#F7F9FB',
          200: '#EDF1F5',
          300: '#DFE5EC',
        },
        // Cool grey text and border scale. 400 is darkened a little so hints
        // stay readable on white.
        slate: {
          50: '#F8FAFC',
          100: '#F1F4F8',
          200: '#E4E9EF',
          300: '#CDD5DF',
          400: '#7C889A',
          500: '#5F6B7D',
          600: '#465264',
          700: '#334050',
          800: '#1F2937',
          900: '#121A26',
          950: '#0B111A',
        },
      },
      borderRadius: {
        // One radius scale everywhere: 8px controls, 12px cards, 16px dialogs.
        lg: '8px',
        xl: '12px',
        '2xl': '16px',
      },
      boxShadow: {
        card: '0 1px 2px rgba(16,24,40,.04), 0 1px 3px rgba(16,24,40,.04)',
        pop: '0 12px 32px rgba(16,24,40,.14)',
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'Segoe UI', 'Roboto', 'Helvetica', 'Arial', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
