# 梦序 Logo Assets Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 依据已确认的 A1「柔性序带」规范，交付可复用的梦序 SVG 与 1024px PNG 正式品牌资产。

**Architecture:** SVG 是唯一设计源，分别提供渐变、单色和珍珠雾蓝背景三个版本；PNG 由本地 `sharp` 从 SVG 确定性渲染，避免生成式图像的模糊边缘与形状漂移。一个 Node 测试锁定路径、颜色、尺寸、透明通道和背景像素。

**Tech Stack:** SVG 1.1、Node.js `node:test`、Sharp 0.35.3

---

## File Structure

- Create `plugins/comic-studio/assets/brand/mengxu-logo.svg`: 透明背景渐变主标，是正式设计源。
- Create `plugins/comic-studio/assets/brand/mengxu-logo-solid.svg`: 透明背景柔钴蓝单色版，用于小尺寸。
- Create `plugins/comic-studio/assets/brand/mengxu-logo-on-mist-blue.svg`: 珍珠雾蓝背景应用版。
- Create `plugins/comic-studio/assets/brand/mengxu-logo-1024.png`: 从渐变 SVG 渲染的透明 PNG。
- Create `plugins/comic-studio/assets/brand/mengxu-logo-on-mist-blue-1024.png`: 从背景版 SVG 渲染的 PNG。
- Create `plugins/comic-studio/test/brand-assets.test.ts`: 验证 SVG 契约与 PNG 输出。
- Move `plugins/comic-studio/assets/brand/mengxu-logo-blue.png` to `plugins/comic-studio/assets/brand/drafts/mengxu-logo-blue-star-draft.png`: 归档已否决的星芒草稿，避免误当正式资产。

### Task 1: Add the brand asset contract test

**Files:**
- Create: `plugins/comic-studio/test/brand-assets.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const brandDir = new URL('../assets/brand/', import.meta.url)
const asset = (name: string) => new URL(name, brandDir)
const assetPath = (name: string) => fileURLToPath(asset(name))

test('mengxu SVG assets match the approved brand contract', async () => {
  const gradient = await readFile(asset('mengxu-logo.svg'), 'utf8')
  const solid = await readFile(asset('mengxu-logo-solid.svg'), 'utf8')
  const mist = await readFile(asset('mengxu-logo-on-mist-blue.svg'), 'utf8')

  for (const svg of [gradient, solid, mist]) {
    assert.match(svg, /viewBox="0 0 180 180"/)
    assert.match(svg, /M43 48h63c17 0 30 13 30 30v12H83c-14 0-25 11-25 25v19h79/)
    assert.doesNotMatch(svg, /<text|<image|星|play|clapper/i)
  }

  assert.match(gradient, /#93B8F4/)
  assert.match(gradient, /#5E79D4/)
  assert.match(gradient, /#6D66C9/)
  assert.match(solid, /stroke="#5E79D4"/)
  assert.match(mist, /fill="#EDF3FF"/)
})

test('mengxu PNG assets are 1024px and preserve the required backgrounds', async () => {
  const transparent = sharp(assetPath('mengxu-logo-1024.png'))
  const transparentMeta = await transparent.metadata()
  assert.equal(transparentMeta.width, 1024)
  assert.equal(transparentMeta.height, 1024)
  assert.equal(transparentMeta.hasAlpha, true)

  const mist = sharp(assetPath('mengxu-logo-on-mist-blue-1024.png'))
  const mistMeta = await mist.metadata()
  assert.equal(mistMeta.width, 1024)
  assert.equal(mistMeta.height, 1024)
  const corner = await mist.extract({ left: 0, top: 0, width: 1, height: 1 })
    .removeAlpha().raw().toBuffer()
  assert.deepEqual([...corner], [237, 243, 255])
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run:

```bash
node --experimental-strip-types --test plugins/comic-studio/test/brand-assets.test.ts
```

Expected: FAIL with `ENOENT` for `mengxu-logo.svg`.

- [ ] **Step 3: Commit the test**

```bash
git add plugins/comic-studio/test/brand-assets.test.ts
git commit -m "test: define mengxu brand asset contract"
```

### Task 2: Create the approved SVG masters

**Files:**
- Create: `plugins/comic-studio/assets/brand/mengxu-logo.svg`
- Create: `plugins/comic-studio/assets/brand/mengxu-logo-solid.svg`
- Create: `plugins/comic-studio/assets/brand/mengxu-logo-on-mist-blue.svg`

- [ ] **Step 1: Create the transparent gradient master**

Use this complete SVG in `mengxu-logo.svg`:

```svg
<svg xmlns="http://www.w3.org/2000/svg" width="180" height="180" viewBox="0 0 180 180" fill="none">
  <defs>
    <linearGradient id="mengxu-gradient" x1="34" y1="36" x2="145" y2="146" gradientUnits="userSpaceOnUse">
      <stop stop-color="#93B8F4"/>
      <stop offset="0.48" stop-color="#5E79D4"/>
      <stop offset="1" stop-color="#6D66C9"/>
    </linearGradient>
  </defs>
  <path d="M43 48h63c17 0 30 13 30 30v12H83c-14 0-25 11-25 25v19h79" stroke="url(#mengxu-gradient)" stroke-width="22" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
```

- [ ] **Step 2: Create the transparent solid master**

Use this complete SVG in `mengxu-logo-solid.svg`:

```svg
<svg xmlns="http://www.w3.org/2000/svg" width="180" height="180" viewBox="0 0 180 180" fill="none">
  <path d="M43 48h63c17 0 30 13 30 30v12H83c-14 0-25 11-25 25v19h79" stroke="#5E79D4" stroke-width="22" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
```

- [ ] **Step 3: Create the mist-blue application master**

Use this complete SVG in `mengxu-logo-on-mist-blue.svg`:

```svg
<svg xmlns="http://www.w3.org/2000/svg" width="180" height="180" viewBox="0 0 180 180" fill="none">
  <defs>
    <linearGradient id="mengxu-gradient" x1="34" y1="36" x2="145" y2="146" gradientUnits="userSpaceOnUse">
      <stop stop-color="#93B8F4"/>
      <stop offset="0.48" stop-color="#5E79D4"/>
      <stop offset="1" stop-color="#6D66C9"/>
    </linearGradient>
  </defs>
  <rect width="180" height="180" fill="#EDF3FF"/>
  <path d="M43 48h63c17 0 30 13 30 30v12H83c-14 0-25 11-25 25v19h79" stroke="url(#mengxu-gradient)" stroke-width="22" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
```

- [ ] **Step 4: Run the SVG contract test**

Run:

```bash
node --experimental-strip-types --test --test-name-pattern="SVG assets" plugins/comic-studio/test/brand-assets.test.ts
```

Expected: the SVG subtest PASS; the PNG subtest is skipped by the name pattern.

- [ ] **Step 5: Commit the SVG masters**

```bash
git add plugins/comic-studio/assets/brand/mengxu-logo.svg plugins/comic-studio/assets/brand/mengxu-logo-solid.svg plugins/comic-studio/assets/brand/mengxu-logo-on-mist-blue.svg
git commit -m "feat: add mengxu logo SVG masters"
```

### Task 3: Render and validate the PNG deliverables

**Files:**
- Create: `plugins/comic-studio/assets/brand/mengxu-logo-1024.png`
- Create: `plugins/comic-studio/assets/brand/mengxu-logo-on-mist-blue-1024.png`
- Move: `plugins/comic-studio/assets/brand/mengxu-logo-blue.png` → `plugins/comic-studio/assets/brand/drafts/mengxu-logo-blue-star-draft.png`

- [ ] **Step 1: Render both PNG files deterministically**

Run from the repository root:

```bash
node -e "const sharp=require('sharp'); Promise.all([sharp('plugins/comic-studio/assets/brand/mengxu-logo.svg').resize(1024,1024).png().toFile('plugins/comic-studio/assets/brand/mengxu-logo-1024.png'),sharp('plugins/comic-studio/assets/brand/mengxu-logo-on-mist-blue.svg').resize(1024,1024).png().toFile('plugins/comic-studio/assets/brand/mengxu-logo-on-mist-blue-1024.png')]).catch(error=>{console.error(error);process.exitCode=1})"
```

Expected: command exits 0 and writes two 1024 × 1024 PNG files.

- [ ] **Step 2: Archive the rejected star draft**

```bash
mkdir -p plugins/comic-studio/assets/brand/drafts
mv plugins/comic-studio/assets/brand/mengxu-logo-blue.png plugins/comic-studio/assets/brand/drafts/mengxu-logo-blue-star-draft.png
```

Expected: the rejected draft remains recoverable under `drafts/` and is absent from the formal asset directory root.

- [ ] **Step 3: Run the complete brand asset test**

```bash
node --experimental-strip-types --test plugins/comic-studio/test/brand-assets.test.ts
```

Expected: 2 tests PASS, 0 FAIL.

- [ ] **Step 4: Inspect file types and dimensions**

```bash
file plugins/comic-studio/assets/brand/mengxu-logo*.svg plugins/comic-studio/assets/brand/mengxu-logo*.png
```

Expected: three SVG documents and two 1024 × 1024 PNG images.

- [ ] **Step 5: Run repository hygiene checks**

```bash
git diff --check
git status --short
```

Expected: no whitespace errors; only the planned brand assets, test, plan, and unrelated pre-existing user changes appear.

- [ ] **Step 6: Commit the PNG assets and archived draft**

```bash
git add plugins/comic-studio/assets/brand/mengxu-logo-1024.png plugins/comic-studio/assets/brand/mengxu-logo-on-mist-blue-1024.png plugins/comic-studio/assets/brand/drafts/mengxu-logo-blue-star-draft.png
git commit -m "feat: add mengxu logo PNG deliverables"
```
