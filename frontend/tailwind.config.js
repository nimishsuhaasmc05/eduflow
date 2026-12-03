/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        background: {
          DEFAULT: '#121413',
          card: '#1C1F1D',
          hover: '#242825',
          glass: 'rgba(28, 31, 29, 0.82)',
          light: '#F4EBDD',
          'light-tint': '#EFE3D0',
          'light-card': '#FAF6EE',
          'light-border': '#E2D5C1',
          'light-border-subtle': '#D5C5AE',
        },
        brand: {
          terracotta: '#E76F45',
          'terracotta-deep': '#D45B32',
          'terracotta-bright': '#F0835A',
          forest: '#253B35',
          saffron: '#D9A441',
          amber: '#E6A65D',
          ivory: '#F4EBDD',
          sand: '#EFE3D0',
          cream: '#FAF6EE',
          ink: '#1D2421',
          'ink-body': '#2D3632',
          'ink-muted': '#5C6660',
          graphite: '#121413',
          'graphite-card': '#1C1F1D',
          'graphite-border': '#2C312E',
          primary: '#E76F45',
          secondary: '#253B35',
          accent: '#D9A441',
          warning: '#D9A441',
          danger: '#E11D48',
        },
        affect: {
          attention: '#253B35',
          confusion: '#D9A441',
          boredom: '#8B5CF6',
          engagement: '#10B981',
          distraction: '#E76F45',
          cognitive: '#EC4899',
        }
      },
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', 'Inter', 'system-ui', '-apple-system', 'sans-serif'],
        display: ['"Outfit"', '"Plus Jakarta Sans"', 'system-ui', 'sans-serif'],
        mono: ['"IBM Plex Mono"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      boxShadow: {
        'warm-sm': '0 4px 18px -8px rgba(37, 59, 53, 0.14)',
        'warm-md': '0 14px 36px -14px rgba(37, 59, 53, 0.2)',
        'warm-lg': '0 24px 60px -20px rgba(37, 59, 53, 0.24)',
        'glow-terracotta': '0 0 28px -4px rgba(231, 111, 69, 0.42)',
        'glow-amber': '0 0 25px rgba(217, 164, 65, 0.35)',
        'glow-purple': '0 0 25px rgba(139, 92, 246, 0.35)',
        'card-3d': '0 10px 30px -10px rgba(0, 0, 0, 0.7), 0 20px 40px -15px rgba(231, 111, 69, 0.14)',
        'glass': '0 8px 32px 0 rgba(37, 59, 53, 0.12)',
      }
    },
  },
  plugins: [],
}
