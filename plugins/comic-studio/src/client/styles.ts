/**
 * 短剧工场的样式表。
 *
 * 为什么是一个大字符串而不是 .css 文件：build-client.mjs 走的是纯 JS 的
 * esbuild → __ModuleLoader__ wrap 链路，没有 CSS loader；官方插件（如
 * dsh-client-ui-sidebar）的做法也是把 CSS module 编译成字符串后在 factory
 * 里 appendChild 一个 <style>。这里照抄那套约定，附带 data-plugin 标记，
 * 便于 HMR 卸载时清理。
 *
 * 颜色一律走 shell 的 `--dsw-*` 设计令牌（design-platform.css 定义在 body
 * 与 body[data-ds-dark-theme] 上），所以亮/暗主题自动跟随，不需要自己写
 * 两套配色。禁止在这里写死十六进制色，唯一的例外是需要压在图片上的
 * 半透明黑（图片本身没有主题）。
 */

const TAG_ID = 'dsh-comic-studio/studio.css'

export const STUDIO_CSS = `
/* 骨架屏的两个色：底色 + 扫过去的那道亮带。
   原来底色用 --dsw-alias-bg-skeleton、亮带直接写 transparent，亮带于是
   露出的是卡片背景——浅色主题下两者差不到 4%，整条骨架几乎看不见，等于
   没有加载动画。改成同一支中性灰的两个透明度：浅色主题上是"更深的灰"，
   深色主题上是"更亮的灰"，两边都有对比度，且不必写两套配色。

   定义在 :root 而不是 .cs-root：首屏遮罩（见 heroBoot.ts）画的骨架在官方
   hero 里，够不着工场自己的根容器。 */
:root{
  --cs-skel-base:rgba(128,128,128,.16);
  --cs-skel-shine:rgba(128,128,128,.32);
}

/* ══════════════ 根容器与外壳 ══════════════ */
.cs-root{
  position:absolute; inset:0; z-index:10;
  display:flex; flex-direction:column;
  box-sizing:border-box;
  background:var(--dsw-alias-bg-base);
  color:var(--dsw-alias-label-primary);
  font-family:var(--dsw-font-family);
  font-size:14px; line-height:22px;
  pointer-events:auto;
  animation:cs-fade .18s var(--ds-ease-in-out);
}
.cs-root *{box-sizing:border-box}
/* 覆盖层里没有页面级 reset，标题/段落的浏览器默认外边距会把留白撑歪。 */
.cs-root h1,.cs-root h2,.cs-root h3,.cs-root p{margin:0;font-size:inherit;font-weight:inherit}
@keyframes cs-fade{from{opacity:0}}
@keyframes cs-rise{from{opacity:0;transform:translateY(4px)}}
@keyframes cs-spin{to{transform:rotate(360deg)}}
@keyframes cs-pulse{50%{opacity:.45}}
@keyframes cs-shimmer{from{background-position:100% 50%}to{background-position:0 50%}}
@media (prefers-reduced-motion:reduce){
  .cs-root,.cs-root *{animation:none!important;transition:none!important}
  /* 但**加载指示不能一起掐掉**：这条规则原来是一刀切的 !important，
     结果把全站唯一表示"正在忙"的动效（转圈、骨架扫光）也停成了静止图形——
     转圈停住就是个死掉的图标，用户只会以为界面卡了。
     减少动效要避免的是位移/旋转这类前庭刺激，不是"别告诉我在加载"，
     所以这里把它们换成纯不透明度的呼吸，既不动也仍然在动。 */
  .cs-root .cs-spin,
  .cs-root .cs-skel i,
  .cs-root .cs-cell-skel{animation:cs-pulse 1.6s ease-in-out infinite!important}
}

/* ══════════════ 顶栏 ══════════════ */
.cs-topbar{
  flex:none; height:52px; display:flex; align-items:center; gap:12px;
  padding:0 14px 0 18px;
  border-bottom:1px solid var(--dsw-alias-border-l1);
}
.cs-brand{display:flex;align-items:center;gap:8px;flex:none;font-size:15px;font-weight:600;letter-spacing:.01em}
/* 品牌标直接露出图形本身，不再套 shell 品牌色的方块底：那个底色是
   --dsw-alias-brand-primary（DeepSeek 的蓝），套在梦序的标下面等于两个牌子
   叠在一起。图形自带柔钴蓝，浅色深色两套底上都站得住。 */
.cs-brand-mark{width:26px;height:26px;display:grid;place-items:center;flex:none}
.cs-sep{flex:none;width:1px;height:18px;background:var(--dsw-alias-border-l2)}
.cs-crumbs{display:flex;align-items:center;gap:6px;min-width:0;flex:1;font-size:13px;color:var(--dsw-alias-label-tertiary)}
.cs-crumb{max-width:240px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cs-crumb-cur{color:var(--dsw-alias-label-primary);font-weight:500}
.cs-crumb-link{
  border:none;background:transparent;font:inherit;font-size:13px;padding:2px 6px;margin-left:-6px;
  border-radius:7px;color:var(--dsw-alias-label-tertiary);cursor:pointer;
}
.cs-crumb-link:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.cs-topbar-right{flex:none;display:flex;align-items:center;gap:8px}

/* ══════════════ 三栏主体 ══════════════ */
/* grid-template-rows:100% 是必须的：不写死行高时这一行按 auto 计算，
   等于"跟着内容长"，中栏内部那条 flex:1 的滚动区就永远撑不出滚动条，
   底部动作条会被顶到视口以外。AppFrame 自己也是这么写的。 */
.cs-body{
  flex:1; min-height:0; display:grid;
  grid-template-columns:var(--cs-rail,250px) minmax(0,1fr) var(--cs-aside,352px);
  grid-template-rows:100%;
  transition:grid-template-columns .26s var(--ds-ease-in-out);
}
.cs-body > *{min-height:0}
/* 收起时列宽归零，border-box 会把 1px 左边框留在零宽列里显成一根竖线。 */
.cs-body[data-aside="closed"] .cs-aside{border-left-color:transparent}

/* ── 左栏：项目 ─────────────────────── */
.cs-rail{
  min-width:0; display:flex; flex-direction:column; overflow:hidden;
  border-right:1px solid var(--dsw-alias-border-l1);
  background:var(--dsw-specific-sidebar-fill);
}
.cs-rail-head{flex:none;display:flex;align-items:center;gap:6px;padding:14px 10px 6px 16px}
.cs-rail-title{flex:1;font-size:12px;font-weight:600;letter-spacing:.03em;color:var(--dsw-alias-label-tertiary)}
.cs-rail-list{flex:1;min-height:0;overflow-y:auto;padding:2px 8px 16px}
.cs-rail-empty{padding:28px 16px;text-align:center;font-size:12px;line-height:20px;color:var(--dsw-alias-label-caption)}
/* 「加载失败」跟「还没有剧目」必须长得不一样：前者是能重试的错误，后者是
   叫你去建一部。原来两种情况都渲染成同一句空态文案，网络断了看着像账号空的。 */
.cs-rail-empty[data-tone="err"],.cs-empty[data-tone="err"]{color:var(--dsw-alias-state-error-primary)}
.cs-rail-retry{
  margin-top:8px;padding:4px 10px;border-radius:8px;font:inherit;font-size:12px;cursor:pointer;
  border:1px solid var(--dsw-alias-border-l2);background:transparent;color:var(--dsw-alias-label-secondary);
}
.cs-rail-retry:hover{background:var(--dsw-specific-sidebar-nav-item-hover)}
.cs-rail-retry:disabled{cursor:default;opacity:.55}

/* ── 图片：等它真的解码完再淡入 ────────────────────────────────────
   原来淡入挂的是 CSS animation，一挂载就播——慢网下用户先看到一个空框
   优雅地淡进来，图片字节到齐时再"啪"地硬跳出来，等于把加载反馈用在了
   最没用的地方。改成由 <Img>（Loading.tsx）在 onLoad 时翻 data-load，
   淡入这才对应"图好了"。 */
.cs-root img[data-load]{transition:opacity .28s var(--ds-ease-in-out)}
.cs-root img[data-load="loading"]{opacity:0}
.cs-root img[data-load="ready"]{opacity:1}
@media (prefers-reduced-motion:reduce){.cs-root img[data-load]{transition:none}}

.cs-proj{margin-bottom:1px}
.cs-proj-row{
  display:flex;align-items:center;gap:4px;height:34px;padding:0 4px 0 4px;
  border-radius:10px;cursor:pointer;color:var(--dsw-alias-label-primary);
  transition:background .12s var(--ds-ease-in-out);
}
.cs-proj-row:hover{background:var(--dsw-specific-sidebar-nav-item-hover)}
.cs-proj-row[data-active="true"]{background:var(--dsw-specific-sidebar-nav-item-active)}
/* 这部剧被选中、但当前看的是它下面某一集：剧名行只加一道左侧标尺，
   不抢集行的高亮——两级导航要能一眼看出"在哪一层"。 */
.cs-proj-row[data-within="true"]{box-shadow:inset 2px 0 0 var(--dsw-alias-border-l4)}
.cs-twisty{
  flex:none;width:18px;height:18px;display:grid;place-items:center;border:none;padding:0;
  background:transparent;color:var(--dsw-alias-label-caption);cursor:pointer;border-radius:5px;
  transition:transform .16s var(--ds-ease-in-out);
}
.cs-twisty[data-open="true"]{transform:rotate(90deg)}
.cs-proj-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px;font-weight:500}
.cs-proj-count{
  flex:none;font-size:11px;color:var(--dsw-alias-label-caption);
  font-variant-numeric:tabular-nums;padding-right:2px;
}
.cs-row-more{
  flex:none;width:24px;height:24px;display:grid;place-items:center;border:none;padding:0;
  background:transparent;color:var(--dsw-alias-label-tertiary);border-radius:7px;cursor:pointer;
  opacity:0;transition:opacity .12s,background .12s;
}
.cs-proj-row:hover .cs-row-more,.cs-row-more[data-open="true"]{opacity:1}
.cs-row-more:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}

.cs-eps{display:flex;flex-direction:column;gap:1px;padding:1px 0 4px}
.cs-ep{
  display:flex;align-items:center;gap:7px;width:calc(100% - 20px);height:30px;margin-left:20px;
  padding:0 6px 0 8px;border:none;background:transparent;text-align:left;font:inherit;
  border-radius:8px;cursor:pointer;font-size:13px;color:var(--dsw-alias-label-secondary);
  transition:background .12s var(--ds-ease-in-out);
}
.cs-ep:focus-visible,.cs-shot-head:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-2px}
.cs-ep:hover{background:var(--dsw-specific-sidebar-nav-item-hover)}
.cs-ep-row[data-active="true"] .cs-ep{background:var(--dsw-specific-sidebar-nav-item-active-accent);color:var(--dsw-alias-label-primary);font-weight:500}
.cs-ep-idx{flex:none;min-width:16px;text-align:right;font-size:11px;color:var(--dsw-alias-label-caption);font-variant-numeric:tabular-nums}
.cs-ep-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:left}
.cs-ep-empty{margin-left:20px;padding:4px 8px;font-size:12px;color:var(--dsw-alias-label-dimmed)}
/* 剧集行 = 导航按钮 + hover 才出现的 ⋯ 菜单。按钮不能套按钮，所以外面包一层。 */
.cs-ep-row{display:flex;align-items:center;gap:2px;padding-right:4px}
.cs-ep-row .cs-ep{flex:1;width:auto;margin-right:0}
.cs-ep-row .cs-row-more{width:22px;height:22px;border-radius:6px}
.cs-ep-row:hover .cs-row-more,.cs-ep-row .cs-row-more[data-open="true"]{opacity:1}
.cs-rename-ep{margin-left:20px}
.cs-rename{
  width:100%;height:26px;padding:0 6px;border-radius:7px;font:inherit;font-size:13px;
  border:1px solid var(--dsw-alias-brand-primary);background:var(--dsw-specific-input-major);
  color:var(--dsw-alias-label-primary);outline:none;
}

/* ── 中栏：编辑区 ───────────────────── */
.cs-main{min-width:0;display:flex;flex-direction:column;position:relative;overflow:hidden}
.cs-scroll{flex:1;min-height:0;overflow-y:auto;padding:20px 24px 28px}
.cs-canvas{max-width:880px;margin:0 auto;display:flex;flex-direction:column;gap:14px}

.cs-hero{
  flex:1;min-height:0;display:flex;flex-direction:column;align-items:center;justify-content:center;
  gap:14px;padding:32px 40px 64px;text-align:center;animation:cs-rise .22s var(--ds-ease-in-out);
}
.cs-hero-mark{
  width:56px;height:56px;border-radius:18px;display:grid;place-items:center;
  background:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-label-secondary);
}
.cs-hero-title{font:var(--dsw-font-l-20);font-weight:600}
.cs-hero-sub{max-width:430px;font-size:13px;line-height:21px;color:var(--dsw-alias-label-tertiary)}
.cs-hero-form{width:min(560px,100%);margin-top:6px;display:flex;flex-direction:column;gap:10px}

/* 一句话梗概输入条：对齐 shell 的 composer 语汇 */
.cs-composer{
  display:flex;align-items:center;gap:8px;padding:6px 6px 6px 16px;
  border:1px solid var(--dsw-alias-border-l2);border-radius:23px;
  background:var(--dsw-alias-bg-layer-1);box-shadow:var(--dsw-shadow-lv2);
  transition:border-color .16s var(--ds-ease-in-out),box-shadow .16s var(--ds-ease-in-out);
}
.cs-composer:focus-within{border-color:var(--dsw-alias-border-l4);box-shadow:var(--dsw-shadow-lv3)}
.cs-composer input{
  flex:1;min-width:0;height:34px;border:none;outline:none;background:transparent;
  font:inherit;font-size:14px;color:var(--dsw-alias-label-primary);
}
.cs-composer input::placeholder{color:var(--dsw-alias-label-dimmed)}
.cs-composer-hint{padding:0 14px;font-size:12px;color:var(--dsw-alias-label-caption);text-align:center}

/* 卡片 */
.cs-card{
  border:1px solid var(--dsw-alias-border-l2);border-radius:14px;
  background:var(--dsw-alias-bg-layer-1);padding:14px 16px 16px;
}
.cs-card-head{display:flex;align-items:center;gap:8px;min-height:24px;margin-bottom:12px}
.cs-card-title{font-size:13px;font-weight:600;letter-spacing:.01em}
.cs-card-note{font-size:12px;color:var(--dsw-alias-label-caption)}
.cs-card-actions{margin-left:auto;display:flex;align-items:center;gap:6px}

.cs-grid2{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:12px}
.cs-field{display:flex;flex-direction:column;gap:5px;min-width:0}
.cs-field-wide{grid-column:1/-1}
.cs-label{font-size:12px;color:var(--dsw-alias-label-tertiary)}
.cs-in{
  width:100%;height:34px;padding:0 10px;font:inherit;font-size:13px;
  border:1px solid var(--dsw-alias-border-l2);border-radius:9px;
  background:var(--dsw-specific-input-major);color:var(--dsw-alias-label-primary);
  outline:none;transition:border-color .14s,box-shadow .14s;
}
.cs-in::placeholder{color:var(--dsw-alias-label-dimmed)}
.cs-in:hover:not(:disabled):not(:focus){border-color:var(--dsw-alias-border-l3)}
.cs-in:focus{border-color:var(--dsw-alias-brand-primary);box-shadow:0 0 0 3px var(--dsw-alias-interactive-bg-hover)}
.cs-in:disabled{opacity:.55;cursor:not-allowed}
textarea.cs-in{height:auto;min-height:56px;padding:8px 10px;line-height:20px;resize:vertical}
.cs-in-num{width:64px;text-align:center;font-variant-numeric:tabular-nums}
.cs-in-color{
  width:34px;height:28px;padding:2px;border:1px solid var(--dsw-alias-border-l2);
  border-radius:8px;background:var(--dsw-specific-input-major);cursor:pointer;
}
.cs-in-color::-webkit-color-swatch-wrapper{padding:0}
.cs-in-color::-webkit-color-swatch{border:none;border-radius:6px}

/* 角色行 */
.cs-char{display:flex;align-items:center;gap:8px;padding:4px 0}
.cs-char-face{
  flex:none;width:34px;height:34px;border-radius:10px;overflow:hidden;
  background:var(--dsw-alias-bg-module-platform);display:grid;place-items:center;
  color:var(--dsw-alias-label-caption);font-size:11px;
}
.cs-char-face img{width:100%;height:100%;object-fit:cover;display:block}
.cs-char-face-btn{position:relative;padding:0;border:none;cursor:zoom-in;overflow:hidden}
.cs-char-name{width:120px;flex:none}
.cs-char-look{flex:1;min-width:0}

/* 剧集页里「继承自剧设定」的只读区：视觉上要明显比可编辑字段轻。 */
.cs-inherit{
  display:flex;flex-direction:column;align-items:flex-start;gap:8px;
  margin-top:12px;padding:10px 12px;border-radius:11px;
  background:var(--dsw-alias-bg-module-platform);
}
.cs-inherit-row{display:flex;align-items:baseline;gap:10px;width:100%;min-width:0}
.cs-inherit-row .cs-label{flex:none;width:60px}
.cs-inherit-text{flex:1;min-width:0;font-size:12px;line-height:19px;color:var(--dsw-alias-label-secondary);word-break:break-word}

/* 剧设定页的分集列表 */
.cs-eplist{display:flex;flex-direction:column;gap:6px}
.cs-eprow{display:flex;align-items:center;gap:4px}
.cs-eprow-main{
  flex:1;min-width:0;display:flex;align-items:center;gap:12px;padding:10px 12px;
  border:1px solid var(--dsw-alias-border-l2);border-radius:11px;
  background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);
  font:inherit;text-align:left;cursor:pointer;
  transition:border-color .14s var(--ds-ease-in-out),background .14s var(--ds-ease-in-out);
}
.cs-eprow-main:hover{border-color:var(--dsw-alias-border-l4);background:var(--dsw-alias-interactive-bg-hover)}
.cs-eprow-idx{
  flex:none;padding:3px 8px;border-radius:7px;font-size:11px;font-weight:600;
  font-variant-numeric:tabular-nums;white-space:nowrap;
  background:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-label-secondary);
}
.cs-eprow-body{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}
.cs-eprow-title{font-size:13px;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cs-eprow-log{font-size:12px;color:var(--dsw-alias-label-caption);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cs-eprow-meta{flex:none}
/* 批量写作的横幅：卡片顶部一条，说清"正在写第几集、还要多久、去哪停"。 */
.cs-batchbar{
  display:flex;align-items:center;gap:7px;margin-bottom:10px;padding:8px 10px;
  border-radius:9px;font-size:12px;line-height:18px;
  background:var(--dsw-alias-state-business-tertiary);color:var(--dsw-alias-state-business-primary);
}
.cs-batchbar[data-tone="err"]{
  background:var(--dsw-alias-interactive-bg-hover-danger);color:var(--dsw-alias-state-error-primary);
}
.cs-batchbar[data-tone="warn"]{
  background:var(--dsw-alias-state-warn-tertiary);color:var(--dsw-alias-state-warn-label);
}

/* 一键成片的选项弹窗 */
/* 做到哪一步，是这个弹窗里最贵的一个选择——所以不用下拉也不用单选圆点，
   摊成两张卡片，各自把"会发生什么"写在脸上。 */
.cs-scope{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.cs-scope-card{
  display:flex;flex-direction:column;gap:4px;align-items:flex-start;text-align:left;
  padding:11px 12px;border-radius:10px;cursor:pointer;
  border:1px solid var(--dsw-alias-border-primary);background:var(--dsw-alias-bg-module-platform);
  transition:border-color .14s,background .14s;
}
.cs-scope-card:hover:not(:disabled){border-color:var(--dsw-alias-border-secondary)}
.cs-scope-card[data-on="true"]{
  border-color:var(--dsw-alias-button-primary-fill);
  background:var(--dsw-alias-state-business-tertiary);
}
.cs-scope-card:disabled{opacity:.5;cursor:not-allowed}
.cs-scope-title{font-size:13px;font-weight:600;color:var(--dsw-alias-label-primary)}
.cs-scope-note{font-size:11.5px;line-height:17px;color:var(--dsw-alias-label-tertiary)}
.cs-batch-summary > div + div{margin-top:3px}
.cs-batch{display:flex;flex-direction:column;gap:14px}
.cs-batch-row{display:flex;align-items:center;gap:8px}
.cs-batch-label{font-size:13px;color:var(--dsw-alias-label-secondary)}
.cs-batch-check{display:flex;align-items:flex-start;gap:8px;font-size:13px;line-height:20px;cursor:pointer}
.cs-batch-check input{flex:none;width:15px;height:15px;margin:3px 0 0;accent-color:var(--dsw-alias-button-primary-fill);cursor:pointer}
.cs-batch-summary{
  padding:9px 11px;border-radius:9px;font-size:12px;line-height:19px;
  background:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-label-secondary);
}
.cs-batch-summary[data-empty="true"]{color:var(--dsw-alias-state-warn-label);background:var(--dsw-alias-state-warn-tertiary)}

/* 状态徽标 */
/* max-width 是必须的：失败态的 error 文本可能有一整段（方舟风控那种），
   不封顶的话这一枚徽标会把整行的标题、时长、折叠箭头全挤出可视区。 */
.cs-tag{
  display:inline-flex;align-items:center;gap:4px;flex:none;height:20px;padding:0 7px;
  border-radius:6px;font-size:11px;font-weight:500;line-height:1;
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:160px;
  background:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-label-tertiary);
}
.cs-tag[data-tone="ok"]{background:var(--dsw-alias-state-success-tertiary);color:var(--dsw-alias-state-success-primary)}
.cs-tag[data-tone="run"]{background:var(--dsw-alias-state-business-tertiary);color:var(--dsw-alias-state-business-primary)}
.cs-tag[data-tone="warn"]{background:var(--dsw-alias-state-warn-tertiary);color:var(--dsw-alias-state-warn-label)}
.cs-tag[data-tone="err"]{background:var(--dsw-alias-interactive-bg-hover-danger);color:var(--dsw-alias-state-error-primary)}

/* 分镜卡 */
.cs-shots{display:flex;flex-direction:column;gap:8px}
.cs-shot{
  border:1px solid var(--dsw-alias-border-l2);border-radius:13px;
  background:var(--dsw-alias-bg-layer-1);overflow:hidden;
  transition:border-color .14s var(--ds-ease-in-out),box-shadow .14s var(--ds-ease-in-out);
}
.cs-shot:hover{border-color:var(--dsw-alias-border-l3)}
.cs-shot[data-open="true"]{border-color:var(--dsw-alias-border-l3);box-shadow:var(--dsw-shadow-lv1)}
.cs-shot-head{display:flex;align-items:center;gap:10px;padding:8px 10px 8px 10px;cursor:pointer;user-select:none}
.cs-shot-head:hover{background:var(--dsw-alias-interactive-bg-hover)}
.cs-shot-no{
  flex:none;width:26px;height:26px;border-radius:8px;display:grid;place-items:center;
  background:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-label-secondary);
  font-size:12px;font-weight:600;font-variant-numeric:tabular-nums;
}
.cs-shot-thumb{
  flex:none;width:18px;height:32px;border-radius:4px;object-fit:cover;display:block;
  background:var(--dsw-alias-bg-module-platform);
}
/* 底色给在**按钮**上而不是 <img> 上：图片在加载期间是 opacity:0（见
   img[data-load]），连它自己的背景一起透明掉，于是缩略图位置会空一块。
   把占位色放在容器上，图淡入时才有东西垫底。 */
.cs-shot-thumb-btn{
  position:relative;flex:none;padding:0;border:none;background:var(--cs-skel-base);cursor:zoom-in;
  display:block;line-height:0;border-radius:4px;overflow:hidden;
}
.cs-shot-line{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px;color:var(--dsw-alias-label-secondary)}
.cs-shot-line[data-empty="true"]{color:var(--dsw-alias-label-dimmed)}
.cs-shot-dur{flex:none;font-size:11px;color:var(--dsw-alias-label-caption);font-variant-numeric:tabular-nums}
.cs-shot-body{padding:2px 12px 12px;display:flex;flex-direction:column;gap:10px;animation:cs-rise .16s var(--ds-ease-in-out)}
.cs-shot-err{
  padding:8px 10px;border-radius:9px;font-size:12px;line-height:19px;
  border:1px solid var(--dsw-alias-state-error-secondary);
  background:var(--dsw-alias-interactive-bg-hover-danger);
  color:var(--dsw-alias-state-error-primary);word-break:break-word;
}
.cs-shot-foot{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding-top:2px}
.cs-shot-foot-right{margin-left:auto;display:flex;align-items:center;gap:4px}
.cs-inline{display:flex;align-items:center;gap:6px;font-size:12px;color:var(--dsw-alias-label-tertiary)}

/* 角色 chip */
.cs-chips{display:flex;align-items:center;gap:5px;flex-wrap:wrap}
.cs-chip{
  height:24px;padding:0 9px;border-radius:12px;font:inherit;font-size:12px;cursor:pointer;
  border:1px solid var(--dsw-alias-border-l2);background:transparent;
  color:var(--dsw-alias-label-tertiary);transition:all .13s var(--ds-ease-in-out);
}
.cs-chip:hover{border-color:var(--dsw-alias-border-l4);color:var(--dsw-alias-label-primary)}
.cs-chip[data-on="true"]{
  background:var(--dsw-alias-button-ghost-active-fill);
  border-color:var(--dsw-alias-button-ghost-active-border);
  color:var(--dsw-alias-label-primary);font-weight:500;
}
.cs-chip:disabled{cursor:not-allowed;opacity:.5}
/* 只读 chip（剧集页里展示继承来的班底）：不响应指针，带一张小定妆头像。 */
.cs-chip[data-static="true"]{
  display:inline-flex;align-items:center;gap:5px;padding-left:4px;cursor:default;
  background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);
}
/* 底色不是装饰：没有它，定妆图到齐之前这里是个 16px 的空洞，一排 chip 会
   先塌一块再补上。给个占位灰，图淡入时位置早就占好了。 */
.cs-chip-face{width:16px;height:16px;border-radius:50%;object-fit:cover;display:block;background:var(--cs-skel-base)}

/* 底部动作条 */
.cs-dock{
  flex:none;display:flex;align-items:center;gap:10px;
  padding:10px 24px;border-top:1px solid var(--dsw-alias-border-l1);
  background:var(--dsw-alias-bg-base);
}
.cs-dock-inner{max-width:880px;width:100%;margin:0 auto;display:flex;align-items:center;gap:10px}
.cs-dock-meta{flex:1;min-width:0;display:flex;align-items:center;gap:8px;font-size:12px;color:var(--dsw-alias-label-tertiary)}
.cs-dock-msg{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cs-dock-saved{
  display:inline-flex;align-items:center;gap:3px;flex:none;
  font-size:12px;color:var(--dsw-alias-label-caption);
}
/* 清晰度选择器：坐在「保存本集」左边，让人在点生成之前就看见自己在花哪一档的钱。 */
.cs-dock-select{
  display:inline-flex;align-items:center;gap:6px;flex:none;
  font-size:12px;color:var(--dsw-alias-label-tertiary);
}
.cs-dock-select select{
  font:inherit;color:var(--dsw-alias-label-primary);
  background:var(--dsw-alias-bg-base);
  border:1px solid var(--dsw-alias-border-l1);border-radius:6px;
  padding:4px 6px;cursor:pointer;
}
.cs-dock-select select:disabled{cursor:not-allowed;opacity:.5}

/* 定妆失败的原因整行写出来——用户要照着它改外貌描述，藏在 title 里没用。 */
.cs-char-err{
  margin:-4px 0 8px 0;padding:8px 10px;
  font-size:12px;line-height:1.6;
  color:var(--dsw-alias-state-error-primary);
  background:var(--dsw-alias-state-error-bg, transparent);
  border:1px solid var(--dsw-alias-state-error-primary);
  border-radius:8px;
  word-break:break-word;
}

/* ── 右栏：预览与进度 ───────────────── */
.cs-aside{
  min-width:0;display:flex;flex-direction:column;overflow:hidden;
  border-left:1px solid var(--dsw-alias-border-l1);
  background:var(--dsw-specific-sidebar-fill);
}
.cs-aside-head{
  flex:none;display:flex;align-items:center;gap:8px;height:44px;padding:0 10px 0 16px;
  border-bottom:1px solid var(--dsw-alias-border-l1);
}
.cs-aside-title{flex:1;font-size:12px;font-weight:600;letter-spacing:.03em;color:var(--dsw-alias-label-tertiary)}
.cs-aside-scroll{flex:1;min-height:0;overflow-y:auto;padding:14px}
.cs-aside-sec{margin-bottom:16px}
.cs-aside-sec:last-child{margin-bottom:0}
.cs-aside-sec-title{
  display:flex;align-items:center;gap:6px;margin-bottom:8px;
  font-size:11px;font-weight:600;letter-spacing:.04em;color:var(--dsw-alias-label-caption);
}

/* 阶段进度条 */
.cs-stages{display:flex;align-items:flex-start;margin:2px 0 4px}
.cs-stage{position:relative;flex:1;display:flex;flex-direction:column;align-items:center;gap:5px}
.cs-stage::before,.cs-stage::after{
  content:"";position:absolute;top:4px;height:2px;background:var(--dsw-alias-border-l2);
}
.cs-stage::before{left:0;right:50%}
.cs-stage::after{left:50%;right:0}
.cs-stage:first-child::before,.cs-stage:last-child::after{display:none}
.cs-stage[data-state="done"]::before,.cs-stage[data-state="done"]::after,
.cs-stage[data-state="active"]::before{background:var(--dsw-alias-state-success-primary)}
.cs-stage-dot{
  position:relative;z-index:1;width:10px;height:10px;border-radius:50%;
  background:var(--dsw-alias-border-l4);
  box-shadow:0 0 0 3px var(--dsw-specific-sidebar-fill);
}
.cs-stage[data-state="done"] .cs-stage-dot{background:var(--dsw-alias-state-success-primary)}
.cs-stage[data-state="active"] .cs-stage-dot{background:var(--dsw-alias-state-business-primary);animation:cs-pulse 1.3s ease-in-out infinite}
.cs-stage[data-state="error"] .cs-stage-dot{background:var(--dsw-alias-state-error-primary)}
.cs-stage-label{font-size:10px;line-height:14px;color:var(--dsw-alias-label-caption);white-space:nowrap}
.cs-stage[data-state="active"] .cs-stage-label{color:var(--dsw-alias-state-business-primary);font-weight:600}
.cs-stage[data-state="done"] .cs-stage-label{color:var(--dsw-alias-label-tertiary)}
.cs-stage[data-state="error"] .cs-stage-label{color:var(--dsw-alias-state-error-primary);font-weight:600}

.cs-runcard{
  border:1px solid var(--dsw-alias-border-l2);border-radius:12px;padding:12px;
  background:var(--dsw-alias-bg-layer-1);
}
.cs-runcard-top{display:flex;align-items:center;gap:8px;margin-bottom:10px}
.cs-runcard-msg{font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary);word-break:break-word}

/* 分镜缩略网格 */
.cs-cells{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
.cs-cell{
  position:relative;aspect-ratio:9/16;border-radius:9px;overflow:hidden;
  border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-module-platform);
}
.cs-cell img{width:100%;height:100%;object-fit:cover;display:block}
/* 图还在下载时，格子底下那层骨架继续扫——图淡入后自然把它盖住。 */
.cs-cell-open:has(img[data-load="loading"]){background:linear-gradient(90deg,var(--cs-skel-base) 25%,var(--cs-skel-shine) 37%,var(--cs-skel-base) 63%);background-size:400% 100%;animation:cs-shimmer 1.5s ease infinite}
/* 图挂了（外链过期 / media 路由取不到）：别露一个破图图标，给一句人话。 */
.cs-cell-broken{
  position:absolute;inset:0;display:grid;place-items:center;padding:6px;text-align:center;
  font-size:10px;line-height:14px;color:var(--dsw-alias-state-warn-label);
  background:var(--dsw-alias-state-warn-tertiary);
}
/* 整格就是"看大图"的按钮；播放钮是右上角标，两者不抢点击。 */
.cs-cell-open{position:absolute;inset:0;padding:0;border:none;background:none;cursor:zoom-in;display:block}
.cs-cell-open:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-2px}

/* ── 悬浮的小眼睛：告诉你"这张图点得开" ──────────────────────────
   贴在每个可点图片按钮内部，默认透明，父按钮 hover / 键盘聚焦时淡入。
   压一层半透明黑，既让白色图标在浅色画面上也看得清，又暗示"进入查看"。 */
.cs-eye{
  position:absolute;inset:0;display:grid;place-items:center;
  color:#fff;background:rgba(0,0,0,.34);
  opacity:0;transition:opacity .14s var(--ds-ease-in-out);pointer-events:none;
}
.cs-eye > svg{
  filter:drop-shadow(0 1px 2px rgba(0,0,0,.5));
  transform:scale(.82);transition:transform .14s var(--ds-ease-in-out);
}
button:hover > .cs-eye,button:focus-visible > .cs-eye{opacity:1}
button:hover > .cs-eye > svg,button:focus-visible > .cs-eye > svg{transform:scale(1)}
@media (prefers-reduced-motion:reduce){.cs-eye,.cs-eye > svg{transition:none}}
.cs-cell[data-tone="err"]{border-color:var(--dsw-alias-state-error-primary)}
/* 已标记重做：跟"从没生成过"的空格子要一眼分开——虚线换成琥珀色实线。 */
.cs-cell[data-tone="warn"]{border-color:var(--dsw-alias-state-warn-primary);background:var(--dsw-alias-state-warn-tertiary)}
.cs-cell-empty[data-tone="warn"]{color:var(--dsw-alias-state-warn-label);font-weight:600}
.cs-cell-skel{position:absolute;inset:0;background:linear-gradient(90deg,var(--cs-skel-base) 25%,var(--cs-skel-shine) 37%,var(--cs-skel-base) 63%);background-size:400% 100%;animation:cs-shimmer 1.5s ease infinite}
.cs-cell-idx{
  position:absolute;top:5px;left:5px;height:16px;padding:0 5px;border-radius:5px;
  display:inline-flex;align-items:center;font-size:10px;font-weight:600;
  font-variant-numeric:tabular-nums;color:#fff;background:rgba(0,0,0,.5);
  -webkit-backdrop-filter:blur(4px);backdrop-filter:blur(4px);
}
.cs-cell-foot{
  position:absolute;left:0;right:0;bottom:0;padding:3px 5px;font-size:9px;line-height:12px;
  color:#fff;background:linear-gradient(transparent,rgba(0,0,0,.62));
  overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
}
.cs-cell-retry{
  position:absolute;left:0;right:0;bottom:0;height:22px;border:none;
  display:inline-flex;align-items:center;justify-content:center;
  font:inherit;font-size:10px;font-weight:600;cursor:pointer;
  background:var(--dsw-alias-state-error-primary);color:var(--dsw-static-neutral-00);
}
.cs-cell-retry:disabled{opacity:.6;cursor:progress}
.cs-cell-empty{position:absolute;inset:0;display:grid;place-items:center;font-size:10px;color:var(--dsw-alias-label-caption)}
/* 出片成功的镜：中间一个半透明播放钮，点开看这一段 */
/* 出片成功的镜：右上角一个播放角标。
   以前它是盖满整格的遮罩，等于把"看大图"的点击区整块吃掉；缩成角标后
   格子中间归"看大图"，角标归"看视频"，各管各的。角标常驻不隐藏——
   哪几镜已经出片，不该非得 hover 才知道。 */
.cs-cell-play{
  position:absolute;top:4px;right:4px;z-index:2;width:22px;height:22px;
  display:grid;place-items:center;border:none;padding:0;border-radius:50%;cursor:pointer;
  background:rgba(0,0,0,.55);color:#fff;
  -webkit-backdrop-filter:blur(3px);backdrop-filter:blur(3px);
  transition:background .13s var(--ds-ease-in-out),transform .13s var(--ds-ease-in-out);
}
.cs-cell-play:hover,.cs-cell-play:focus-visible{background:rgba(0,0,0,.8);transform:scale(1.08)}

/* 交付物 */
/* 视频段：一行一段，两端是它的首帧和尾帧，中间一个箭头——
   "N 张图连出 N-1 段"这件事靠列表本身说清楚，不靠文字解释。 */
.cs-segs{display:flex;flex-direction:column;gap:6px}
.cs-seg-row{
  display:flex;align-items:center;gap:8px;padding:6px 8px;border-radius:10px;
  border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);
}
.cs-seg-row[data-tone="err"]{border-color:var(--dsw-alias-state-error-secondary)}
.cs-seg-row[data-tone="ok"]{border-color:var(--dsw-alias-state-success-secondary)}
.cs-seg-pair{flex:none;display:flex;align-items:center;gap:3px}
.cs-seg-pair img,.cs-seg-pair i{
  width:22px;height:39px;border-radius:4px;object-fit:cover;display:block;
  background:var(--dsw-alias-bg-module-platform);
}
.cs-seg-thumb{
  position:relative;padding:0;border:none;background:var(--cs-skel-base);cursor:zoom-in;
  display:block;line-height:0;border-radius:4px;overflow:hidden;
}
.cs-seg-arrow{font-size:10px;color:var(--dsw-alias-label-caption)}
.cs-seg-body{flex:1;min-width:0;display:flex;flex-direction:column;gap:1px}
.cs-seg-label{font-size:12px;font-weight:600;font-variant-numeric:tabular-nums}
.cs-seg-sub{font-size:10px;color:var(--dsw-alias-label-caption);font-variant-numeric:tabular-nums}
.cs-seg-btn{
  flex:none;display:inline-flex;align-items:center;gap:3px;height:24px;padding:0 9px;
  border:1px solid var(--dsw-alias-border-l2);border-radius:12px;background:transparent;
  font:inherit;font-size:11px;color:var(--dsw-alias-label-primary);cursor:pointer;
  transition:background .13s,border-color .13s;
}
.cs-seg-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover);border-color:var(--dsw-alias-border-l4)}
.cs-seg-btn:disabled{opacity:.5;cursor:progress}
.cs-seg-btn-err{color:var(--dsw-alias-state-error-primary);border-color:var(--dsw-alias-state-error-secondary)}
.cs-seg-btn-err:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover-danger)}

.cs-deliver{display:flex;flex-direction:column;gap:6px}
.cs-deliver-row{
  display:flex;align-items:flex-start;gap:8px;padding:9px 10px;border-radius:10px;
  border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);font-size:12px;line-height:18px;
}
.cs-deliver-body{min-width:0;flex:1}
.cs-deliver-k{font-weight:600;margin-bottom:2px}
.cs-deliver-v{color:var(--dsw-alias-label-tertiary);word-break:break-all;font-family:var(--ds-font-family-code);font-size:11px}
.cs-deliver-video{width:100%;border-radius:9px;background:#000;display:block;margin:6px 0}
.cs-deliver-actions{display:flex;align-items:center;gap:4px;margin-bottom:6px}
/* 大图查看器：竖屏素材为主，所以给高度让路、宽度收窄 */
.cs-viewer-dialog{width:min(560px,92vw)}
.cs-viewer{display:flex;flex-direction:column;gap:10px;align-items:center}
.cs-viewer img,.cs-viewer video{
  max-width:100%;max-height:64vh;border-radius:12px;background:#000;display:block;object-fit:contain;
}
/* 媒体位：图/视频还没到时先占住这块地方，弹窗不会先塌成一条再跳开。
   9:16 是分镜的固有比例，成片和视频段也都是竖的。 */
.cs-viewer-stage{position:relative;width:100%;display:flex;justify-content:center;min-height:200px}
.cs-viewer-busy{
  position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;
  border-radius:12px;background:var(--cs-skel-base);
  font-size:12px;color:var(--dsw-alias-label-tertiary);
}
.cs-viewer-caption{
  width:100%;font-size:13px;line-height:20px;color:var(--dsw-alias-label-secondary);
  text-align:center;word-break:break-word;
}
.cs-viewer-nav{display:flex;align-items:center;gap:10px}
.cs-viewer-count{font-size:12px;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums;min-width:48px;text-align:center}
.cs-link{color:var(--dsw-alias-state-business-primary);text-decoration:none}
.cs-link:hover{text-decoration:underline}

/* ══════════════ 骨架屏 ══════════════
   一套形状，四个尺码。原来只有"中栏三大块"这一种，于是左栏、右栏、分集
   列表这些同样要等网络的地方只能干等着——甚至先闪一屏"还没有…"的空态。
   每处列表各自复制一遍灰条的写法容易走形，所以统一收在 .cs-skel 下，
   由 data-shape 选形状，条数由调用方给。 */
.cs-skel{display:flex;flex-direction:column;gap:14px}
.cs-skel i{
  display:block;border-radius:14px;height:64px;
  background:linear-gradient(90deg,var(--cs-skel-base) 25%,var(--cs-skel-shine) 37%,var(--cs-skel-base) 63%);
  background-size:400% 100%;animation:cs-shimmer 1.5s ease infinite;
}

/* card：中栏那三张大卡的位置。高度错落，看着才像"内容"而不是三根一样的棍。 */
.cs-skel[data-shape="card"] i:nth-child(3n+1){height:150px}
.cs-skel[data-shape="card"] i:nth-child(3n+2){height:210px}
.cs-skel[data-shape="card"] i:nth-child(3n+3){height:260px}

/* rail：左栏导航行，与 .cs-proj-row 同高同圆角，数据到了不会跳版。 */
.cs-skel[data-shape="rail"]{gap:5px;padding:2px 0}
.cs-skel[data-shape="rail"] i{height:34px;border-radius:10px}
/* 每隔几行缩一点宽：剧名长短本来就参差，等宽的一列灰条像进度条不像列表。 */
.cs-skel[data-shape="rail"] i:nth-child(3n+2){width:76%}
.cs-skel[data-shape="rail"] i:nth-child(3n+3){width:88%}

/* row：卡片内的列表行（分集、班底），与 .cs-eprow / .cs-char 同高。 */
.cs-skel[data-shape="row"]{gap:8px}
.cs-skel[data-shape="row"] i{height:52px;border-radius:10px}

/* line：一行文字的占位，用在标题/说明这种细长的地方。 */
.cs-skel[data-shape="line"]{gap:7px}
.cs-skel[data-shape="line"] i{height:13px;border-radius:5px}
.cs-skel[data-shape="line"] i:nth-child(2n){width:62%}

/* cells：右栏 9:16 缩略格，跟 .cs-cells 用同一套网格，占位不会错位。 */
.cs-skel[data-shape="cells"]{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
.cs-skel[data-shape="cells"] i{height:auto;aspect-ratio:9/16;border-radius:9px}

.cs-empty{
  display:flex;flex-direction:column;align-items:center;gap:8px;
  padding:36px 16px;text-align:center;font-size:12px;line-height:19px;color:var(--dsw-alias-label-caption);
}

/* ══════════════ 模式切换（对话 ⟷ 短剧工场）══════════════ */
.cs-seg{
  display:inline-flex;align-items:center;gap:2px;flex:none;padding:2px;
  border:1px solid transparent;border-radius:16px;
  background:var(--dsw-alias-bg-module-platform);
}
.cs-seg-btn{
  display:inline-flex;align-items:center;gap:5px;height:26px;padding:0 11px;
  border:none;border-radius:14px;background:transparent;font:inherit;font-size:13px;font-weight:500;
  color:var(--dsw-alias-label-tertiary);cursor:pointer;white-space:nowrap;
  transition:color .15s var(--ds-ease-in-out),background .15s var(--ds-ease-in-out),box-shadow .15s var(--ds-ease-in-out);
}
.cs-seg-btn:hover{color:var(--dsw-alias-label-primary)}
.cs-seg-btn[data-on="true"]{
  background:var(--dsw-alias-button-floating-fill);
  color:var(--dsw-alias-label-primary);
  box-shadow:var(--dsw-shadow-lv1);
  cursor:default;
}
.cs-seg-float{
  position:absolute;top:11px;right:16px;
  border-color:var(--dsw-alias-border-l2);
  box-shadow:var(--dsw-shadow-lv2);
  animation:cs-fade .2s var(--ds-ease-in-out);
}

/* ══════════════ 通用小件 ══════════════ */
.cs-iconbtn{
  display:inline-grid;place-items:center;flex:none;width:28px;height:28px;padding:0;
  border:none;border-radius:8px;background:transparent;cursor:pointer;
  color:var(--dsw-alias-label-tertiary);transition:background .13s,color .13s;
}
.cs-iconbtn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.cs-iconbtn:disabled{opacity:.4;cursor:not-allowed}
.cs-btn-danger{color:var(--dsw-alias-state-error-primary)}
.cs-btn-danger:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover-danger)}
/* 确认弹窗里的破坏性主按钮。primitives 的 Button 没有 danger 变体，这里
   覆盖 primary 的填充色；本表在 <head> 里排在 shell 样式之后，同特异度后来居上。 */
.cs-btn-confirm-danger{background:var(--dsw-alias-state-error-primary);color:var(--dsw-static-neutral-00)}
.cs-btn-confirm-danger:hover:not(:disabled){background:var(--dsw-alias-state-error-secondary)}
.cs-spin{display:inline-block;animation:cs-spin 1s linear infinite}
.cs-grow{flex:1}
/* 危险区：不可逆操作单独一张卡，说清后果再给按钮。 */
.cs-danger{display:flex;align-items:center;gap:16px}
.cs-danger-body{flex:1;min-width:0}
.cs-danger-title{font-size:13px;font-weight:600;margin-bottom:2px;color:var(--dsw-alias-state-error-primary)}

.cs-alert{
  display:flex;gap:10px;align-items:flex-start;padding:14px 16px;border-radius:12px;
  border:1px solid var(--dsw-alias-state-warn-secondary);background:var(--dsw-alias-state-warn-tertiary);
  color:var(--dsw-alias-state-warn-label);font-size:13px;line-height:20px;
}
.cs-code{font-family:var(--ds-font-family-code);font-size:12px;word-break:break-all}

/* ══════════════ 首屏：按住「选择工作区」那一下 ══════════════ */
/* 标记由插件 apply 同步打在 <html> 上，会话就位或三秒兜底后撤掉。为什么要
   按、为什么用 CSS 而不是插槽组件、为什么必须有兜底，全部见 heroBoot.ts。
   这里只解释选择器：heroWorkspaceRow / cardWorkspaceTrigger 是官方
   CSS module 的哈希类名（wSkVaW_… / uV2eYG_…），哈希里保留了源码类名，
   所以用子串匹配——写死整串会在下次改版时静默失效。 */
[data-cs-hero-boot] [class*="heroWorkspaceRow"]>button[class*="workspace"]{display:none}
[data-cs-hero-boot] [class*="heroWorkspaceRow"]::before{
  content:'';display:block;width:104px;height:22px;border-radius:6px;
  background:linear-gradient(90deg,var(--cs-skel-base) 25%,var(--cs-skel-shine) 37%,var(--cs-skel-base) 63%);
  background-size:400% 100%;
  /* 先什么都不画。绝大多数时候数据在半秒内就到，那时最好的加载指示是**没有
     加载指示**——闪一下骨架跟闪一下占位一样是闪。拖过 .45s 才算这次是慢的，
     那时候画出来才是信息而不是噪音。 */
  opacity:0;
  animation:cs-shimmer 1.5s ease infinite,cs-hero-boot-in .18s var(--ds-ease-in-out) .45s forwards;
}
/* 输入框那句「选择一个工作区开始」同样在撒谎。文字留着（读屏仍拿得到，
   而且它在语义上没错——只是时机不对），只是不显示。inert 态的输入卡自带
   cardWorkspaceTrigger 这个类，比匹配文案稳：文案有中英两份，还会随版本改。

   两条声明缺一不可。官方那条规则是
     .uV2eYG_input::placeholder{color:…;-webkit-text-fill-color:…}
   而在 Blink 里 -webkit-text-fill-color **压过** color——只写 color:transparent
   的话 getComputedStyle 会如实报 transparent，但屏幕上那行字纹丝不动。 */
[data-cs-hero-boot] [class*="cardWorkspaceTrigger"] textarea::placeholder{
  color:transparent;-webkit-text-fill-color:transparent;
}
@keyframes cs-hero-boot-in{to{opacity:1}}
@media (prefers-reduced-motion:reduce){
  /* 这条骨架只活几百毫秒，静止就够，不必像 .cs-root 里那样换成呼吸。 */
  [data-cs-hero-boot] [class*="heroWorkspaceRow"]::before{
    animation:cs-hero-boot-in .18s linear .45s forwards!important;
  }
}

/* ── 新建剧目的生产线选择 ──────────────────────────────────────────────
   两张卡并排。窄屏落成一列——弹窗宽度由 shell 的 Modal 定，这里不硬撑。
   颜色全走 --dsw-* 令牌，亮暗主题自动跟随（见本文件头的约定）。 */
.cs-modepick { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
@media (max-width: 640px) { .cs-modepick { grid-template-columns: 1fr; } }

.cs-modecard {
  display: flex; flex-direction: column; gap: 6px;
  padding: 14px; text-align: left; cursor: pointer;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 10px;
  background: var(--dsw-alias-bg-layer-1);
  color: inherit; font: inherit;
  transition: border-color .15s var(--ds-ease-in-out), background .15s var(--ds-ease-in-out);
}
.cs-modecard:hover:not([data-off="true"]) { border-color: var(--dsw-alias-border-l4); }
.cs-modecard[data-sel="true"] {
  border-color: var(--dsw-alias-border-primary);
  background: var(--dsw-alias-interactive-bg-hover);
}
/* 禁用的那张仍然读得完——它要回答的是「这是什么、为什么还不能选」，
   压到看不清就等于没写。 */
.cs-modecard[data-off="true"] { cursor: not-allowed; opacity: .62; }

/* 标题不许被徽标挤断行：两行的「画 / 布」比不带徽标还难看。
   徽标自己换行落到下一行，标题永远整行。 */
.cs-modecard-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.cs-modecard-title { font-size: 15px; font-weight: 600; white-space: nowrap; }
.cs-modecard-soon {
  font-size: 11px; padding: 1px 6px; border-radius: 4px;
  border: 1px solid var(--dsw-alias-border-l3);
  color: var(--dsw-alias-text-3);
}
.cs-modecard-tag { font-size: 12.5px; color: var(--dsw-alias-text-2); }
.cs-modecard-list { margin: 4px 0 0; padding-left: 16px; display: grid; gap: 3px; }
.cs-modecard-list li { font-size: 12px; line-height: 1.5; color: var(--dsw-alias-text-2); }
.cs-modecard-warn {
  font-size: 11px; line-height: 1.5; padding: 6px 8px; border-radius: 6px;
  background: var(--dsw-alias-bg-base); color: var(--dsw-alias-text-2);
}
.cs-modecard-engine {
  margin-top: auto; padding-top: 8px; font-size: 11px;
  color: var(--dsw-alias-text-3); font-family: var(--ds-font-family-code);
}

/* 剧目树上的画布标。表单式不挂标——它是绝大多数，每行挂一个只是噪声。 */
.cs-proj-mode {
  flex: none; font-size: 10.5px; line-height: 1; padding: 2px 5px;
  border-radius: 4px; border: 1px solid var(--dsw-alias-border-primary);
  color: var(--dsw-alias-brand-primary);
}


/* ── 画布（胶片台）────────────────────────────────────────────────────
   一镜一列 × 一类产物一泳道。列宽固定、横向滚动——列宽随镜数变的话，
   同一部剧不同集的格子大小会不一样，扫一眼比不出来。 */
.cs-film { display: flex; flex-direction: column; gap: 12px; min-height: 0; }

.cs-film-head { display: flex; align-items: baseline; gap: 12px; flex-wrap: wrap; }
.cs-film-title { font-size: 16px; font-weight: 600; }
.cs-film-ep {
  margin-left: 8px; font-size: 12px; font-weight: 400;
  color: var(--dsw-alias-text-2);
}
.cs-film-stat {
  margin-left: auto; font-size: 12px; color: var(--dsw-alias-text-3);
  font-family: var(--ds-font-family-code);
}

/* 班底横在最上面、不属于任何一列：定妆图是全剧共用的，挂到某一镜下面就错了。 */
.cs-film-cast {
  display: flex; align-items: center; gap: 10px; flex-wrap: wrap;
  padding: 10px 12px; border-radius: 10px;
  background: var(--dsw-alias-bg-layer-1);
  border: 1px solid var(--dsw-alias-border-l2);
}
.cs-film-chip { display: flex; align-items: center; gap: 6px; }
.cs-film-chip img {
  width: 30px; height: 30px; border-radius: 6px; object-fit: cover; cursor: zoom-in;
  border: 1px solid var(--dsw-alias-border-l2);
}
.cs-film-chip-blank {
  width: 30px; height: 30px; border-radius: 6px; display: grid; place-items: center;
  border: 1px dashed var(--dsw-alias-border-l3); color: var(--dsw-alias-text-3); font-size: 13px;
}
.cs-film-chip-name { font-size: 12.5px; }
.cs-film-empty-inline { font-size: 12.5px; color: var(--dsw-alias-text-3); }

.cs-film-scroll { overflow-x: auto; overflow-y: hidden; padding-bottom: 6px; }
.cs-film-grid {
  display: grid;
  grid-template-columns: 56px repeat(var(--cs-film-cols), 132px);
  gap: 8px; align-items: start; width: max-content;
}
/* 泳道名字贴在左侧，跟着横向滚动一起走——粘住反而会盖住第一列。 */
.cs-film-lane-name {
  font-size: 11.5px; color: var(--dsw-alias-text-3);
  padding-top: 8px; white-space: nowrap;
}
.cs-film-colhead {
  text-align: center; font-size: 12px; color: var(--dsw-alias-text-2);
  font-family: var(--ds-font-family-code);
}

.cs-film-cell { display: flex; flex-direction: column; gap: 4px; }
/* 末镜没有视频段：这一格**不画**而不是画个灰的。
   「N 镜出 N-1 段」这条规则在网格上就此自明，不需要一句说明文字。 */
.cs-film-cell-none { visibility: hidden; }

.cs-film-thumb {
  position: relative; aspect-ratio: 9 / 16; border-radius: 8px; overflow: hidden;
  display: grid; place-items: center;
  border: 1px solid var(--dsw-alias-border-l2);
  background: var(--dsw-alias-bg-layer-1);
}
.cs-film-thumb[data-clickable="true"] { cursor: zoom-in; }
.cs-film-thumb img, .cs-film-thumb video { width: 100%; height: 100%; object-fit: cover; }
.cs-film-state { font-size: 11.5px; color: var(--dsw-alias-text-3); text-align: center; padding: 0 6px; }

.cs-film-cell[data-state="done"]   .cs-film-thumb { border-color: var(--dsw-alias-border-primary); }
.cs-film-cell[data-state="failed"] .cs-film-thumb { border-color: var(--dsw-alias-border-danger, #d98a8a); }
.cs-film-cell[data-state="failed"] .cs-film-state { color: var(--dsw-alias-text-danger, #d98a8a); }
/* blocked 是「等 ComfyUI」——虚线边框，跟「跑失败了」区分开：
   一个是还没轮到它，一个是试过了不行，救法完全不同。 */
.cs-film-cell[data-state="blocked"] .cs-film-thumb { border-style: dashed; }

.cs-film-cap {
  font-size: 11px; color: var(--dsw-alias-text-3); text-align: center;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.cs-film-sub {
  font-size: 11.5px; line-height: 1.45; color: var(--dsw-alias-text-2);
  display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden;
}
.cs-film-dim { color: var(--dsw-alias-text-3); }

.cs-film-blank {
  display: grid; gap: 10px; justify-items: center; text-align: center;
  padding: 40px 20px; border-radius: 12px;
  border: 1px dashed var(--dsw-alias-border-l3);
}
.cs-film-blank p { margin: 0; max-width: 380px; font-size: 12.5px; color: var(--dsw-alias-text-2); line-height: 1.6; }

.cs-film-foot {
  display: flex; align-items: center; gap: 12px; flex-wrap: wrap;
  padding-top: 10px; border-top: 1px solid var(--dsw-alias-border-l2);
}
.cs-film-note { font-size: 12px; line-height: 1.6; color: var(--dsw-alias-text-2); max-width: 720px; }
.cs-film-note code {
  font-family: var(--ds-font-family-code); font-size: 11.5px;
  padding: 1px 4px; border-radius: 4px; background: var(--dsw-alias-bg-base);
}
.cs-film-grow { flex: 1 1 auto; }

`

/**
 * 把样式表挂到 <head>。幂等（同 id 已存在就不重复插入），返回卸载器供
 * ctx.effect 收口——HMR 重载插件时旧表会被撤掉，不会层层堆积。
 */
export function installStyles(): () => void {
  if (typeof document === 'undefined') return () => {}
  const selector = `style[data-plugin-css=${JSON.stringify(TAG_ID)}]`
  const existing = document.querySelector(selector)
  if (existing !== null) existing.remove()
  const tag = document.createElement('style')
  tag.dataset.plugin = 'dsh-comic-studio'
  tag.dataset.pluginCss = TAG_ID
  tag.textContent = STUDIO_CSS
  document.head.appendChild(tag)
  return () => { tag.remove() }
}
