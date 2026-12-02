export default {
  darkMode: 'class',
  content: [
    "./index.html",
    "./src/**/*.{js,jsx}",
  ],
  theme: {
    extend: {
      // Used by the register wizard: a step that swaps in without a jump.
      keyframes: {
        stepIn: {
          '0%': { opacity: '0', transform: 'translateY(10px)' },
          '100%': { opacity: '1', transform: 'none' }
        }
      },
      animation: {
        'step-in': 'stepIn 220ms ease-out'
      }
    },
  },
  plugins: [],
}
