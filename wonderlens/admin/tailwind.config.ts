/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  darkMode: 'class',
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        display: ['Space Grotesk', 'system-ui', 'sans-serif'],
      },
      colors: {
        wl: {
          primary: 'hsl(258 90% 65%)',
          accent: 'hsl(195 100% 55%)',
          success: 'hsl(142 76% 45%)',
          warning: 'hsl(38 92% 55%)',
          danger: 'hsl(0 84% 60%)',
        },
      },
      animation: {
        'fade-in-up': 'fadeInUp 0.4s ease forwards',
        'pulse-glow': 'pulseGlow 3s ease-in-out infinite',
        'shimmer': 'shimmer 1.5s infinite',
      },
    },
  },
  plugins: [],
};
