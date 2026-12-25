// @ts-check
import withNuxt from './.nuxt/eslint.config.mjs'

// oxfmt formats this folder from the root, so ESLint checks no layout here.
export default withNuxt({
  rules: {
    'vue/max-attributes-per-line': 'off',
    'vue/singleline-html-element-content-newline': 'off',
    'vue/html-self-closing': 'off',
    'vue/html-closing-bracket-newline': 'off',
  },
})
