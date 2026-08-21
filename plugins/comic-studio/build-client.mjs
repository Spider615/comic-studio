// dsh-comic-studio 客户端构建链：esbuild 产出 CJS，再 wrap 成官方同构的
// `window.__ModuleLoader__.load({ id, factory: (require) => {...} })` 格式。
//
// 用法：
//   node build-client.mjs build   # 单次构建（正式交付）
//   node build-client.mjs watch   # 持续重建（开发热重载）
//
// watch 用 esbuild 的 context + watch 插件（onEnd 里重写 wrap 文件），
// 重建与 wrap 原子同拍，优于计划里 setInterval 轮询 rebuild 的简化实现。
// 常驻的 dsh-client-hmr 只 poll 最终 lib/client.js 的 hash，本脚本只要保证
// 每次重建后同步重写该文件即可。
import { build, context } from 'esbuild'
import { readFileSync, writeFileSync, mkdirSync, existsSync, copyFileSync } from 'node:fs'

const ID = 'dsh-comic-studio'
const RAW_OUT = 'lib/client.raw.js'
const OUT = 'lib/client.js'

const baseOptions = {
  entryPoints: ['src/client/index.tsx'],
  bundle: true,
  format: 'cjs',
  platform: 'browser',
  jsx: 'automatic',
  // React 与 @deepseek-ai/* 由 shell 提供（external），不得打进 bundle。
  // esbuild 的 external 只收字符串，scoped 包用 '*' 通配子路径。
  external: ['react', 'react/jsx-runtime', 'react-dom', '@deepseek-ai/*'],
  sourcemap: true,
  minify: false,
  logLevel: 'info',
}

/** 缩进 esbuild 的 CJS 产物，使其能嵌进 factory 闭包。 */
function indent(source, spaces) {
  const pad = ' '.repeat(spaces)
  return source.split('\n').map((line) => (line.length > 0 ? pad + line : line)).join('\n')
}

/**
 * 把 lib/client.raw.js 重写为 __ModuleLoader__ 工厂格式的 lib/client.js。
 * esbuild 的 CJS 产物内部直接引用 module.exports / exports，而 factory 闭包里
 * 并没有这两个标识符，直接嵌入会在浏览器装载时抛 ReferenceError: module is not defined。
 * 因此这里仿照官方 bundle，在 factory 内先声明 `var module = { exports: {} }` 与
 * `var exports = module.exports`，并在结尾 `return module.exports;`。
 * 同时移除 raw 文件自己的 sourceMappingURL（其行号相对 raw，嵌入后失效），
 * 在 wrapped 产物末尾补上 `//# sourceMappingURL=client.js.map`，并把 raw 的 map
 * 转发成 client.js.map 供浏览器抓取（行号有 wrapper 偏移，仅开发用）。
 */
function wrap() {
  const raw = readFileSync(RAW_OUT, 'utf8').replace(/\n?\/\/# sourceMappingURL=client\.raw\.js\.map\s*$/, '')
  const wrapped =
    `window.__ModuleLoader__.load({\n` +
    `  id: ${JSON.stringify(ID)},\n` +
    `  factory: (require) => {\n` +
    `var module = { exports: {} };\n` +
    `var exports = module.exports;\n` +
    `${indent(raw, 4)}\n` +
    `return module.exports;\n` +
    `  },\n` +
    `});\n` +
    `//# sourceMappingURL=client.js.map\n`
  writeFileSync(OUT, wrapped)
  if (existsSync(`${RAW_OUT}.map`)) {
    copyFileSync(`${RAW_OUT}.map`, `${OUT}.map`)
  }
  console.log(`[build-client] wrapped ${OUT}`)
}

mkdirSync('lib', { recursive: true })

const isWatch = process.argv.includes('watch')

if (isWatch) {
  const ctx = await context({
    ...baseOptions,
    outfile: RAW_OUT,
    plugins: [
      {
        name: 'wrap-on-end',
        setup(build) {
          // 每次（含首次）构建成功后同步重写 wrap 文件。
          build.onEnd(() => wrap())
        },
      },
    ],
  })
  await ctx.watch()
  console.log('[build-client] watching src/client for changes…')
} else {
  await build({ ...baseOptions, outfile: RAW_OUT })
  wrap()
}
