import { Context } from '@deepseek-ai/cordis'
import { join } from 'node:path'
import { dshHomePath } from '@deepseek-ai/dsh-home-paths'
import { ComicDb } from './db.js'
import { arkClient, createCharacterPortrait, generateShotImage, submitShotVideo, waitShotVideo, softenMotionPrompt, cinematicPrefix, animeStylePrefix, explainPortraitError, downloadTo, type VideoWaitResult } from './ark-adapter.js'
import { synthBgm, uploadBgm } from './bgm.js'
import { assembleDraft } from './jcaigc-adapter.js'
import { renderFinalMp4, probeDuration } from './ffmpeg-render.js'
import { repairDraftBgm } from './repair.js'
import type { ShotRow, RunStage } from './types.js'
import { checkpoint, RunAborted, type RunHandle } from './runControl.js'

export const VIDEO_TIMEOUT_MIN = Number(process.env.COMIC_VIDEO_TIMEOUT_MIN ?? 20)

function assetsDir(episodeId: string) { return dshHomePath('comic-studio', 'assets', episodeId) }

/** 阶段进度写入 runs.progress（JSON：{stage, shotStatus:{idx:状态}, ...extra}）。 */
function progress(db: ComicDb, runId: string, stage: RunStage, shotStatus: Record<number, string>, extra?: Record<string, unknown>) {
  db.updateRun(runId, { stage, progress: JSON.stringify({ stage, shotStatus, ...extra }) })
}

/**
 * 跑完整条流水线。
 *
 * `h` 是运行句柄：带 AbortSignal（中断在飞的请求）和 mode（协作式检查点）。
 * 流水线本身幂等——角色有 refUrl、分镜有 imageUrl/videoUrl 就跳过——
 * 所以「暂停后恢复」不需要断点续传逻辑，重跑一次即可。
 */
export async function runPipeline(ctx: Context, db: ComicDb, episodeId: string, runId: string, h: RunHandle): Promise<string> {
  const ep = db.getEpisode(episodeId); if (!ep) throw new Error('episode not found')
  const project = db.getProject(ep.projectId); if (!project) throw new Error('project not found')
  const stylePrefix = project.stylePrefix
  // 本集的分辨率档。三个提交点（首投 / 软化重投 / 换画风重投）必须用同一个值，
  // 否则自愈重投出来的那一段会跟别的段拼不到一起。
  const resolution = ep.videoResolution
  const shots = db.listShots(episodeId)
  if (shots.length < 4) throw new Error('分镜数不足')
  const dir = assetsDir(episodeId)
  arkClient(ctx) // 提前校验 dsh-ark 已加载

  // 1) 角色定妆图（已就绪的跳过）。班底是**项目级**的，所以第 2 集开始
  //    这一步通常全部命中缓存：同一部剧的人物跨集长得一样，也不再重复烧积分。
  //
  // ⚠️ 这一步必须往 progress 里报数。它排在所有分镜之前，班底 5 人时要跑 3~5
  // 分钟，而界面上这段时间**没有任何东西在动**：分镜还全是 pending，右栏
  // 「分镜画面」是 0/N——跟卡死长得一模一样。第 2 集起全部命中缓存瞬间跳过，
  // 所以这个静默只在第 1 集出现，也就最容易被当成故障。
  const cast = db.listCharacters(ep.projectId)
  const portraits = new Map<string, string>()
  const castTotal = cast.length
  let castDone = cast.filter((c) => c.refUrl != null && c.refUrl !== '').length
  progress(db, runId, 'images', {}, { portraits: { done: castDone, total: castTotal } })
  //
  // 单张失败**不**炸整条 run：以前这里没有 try/catch，一位角色被风控拒，异常
  // 直接冒泡出 runPipeline，整集标 failed，而角色行连 error 都不写——界面上
  // 只剩一句笼统的「出图失败」，看不出是谁、也无从下手改。
  // 现在改成：错误落到那一行角色上，其余角色继续试完，让用户一轮就能看全。
  const failedCast: string[] = []
  for (const c of cast) {
    checkpoint(h)
    let url = c.refUrl
    if (!url) {
      try {
        url = await createCharacterPortrait(ctx, c, stylePrefix, h.signal)
        db.updateCharacter(c.id, { refUrl: url, archiveUrl: url, status: 'ready', error: null })
        castDone += 1
        progress(db, runId, 'images', {}, { portraits: { done: castDone, total: castTotal } })
      } catch (e) {
        if (e instanceof RunAborted) throw e   // 暂停/取消不是「这位角色失败」
        db.updateCharacter(c.id, { status: 'failed', error: explainPortraitError(c.name, (e as Error).message) })
        failedCast.push(c.name)
        continue
      }
    }
    portraits.set(c.name, url)
  }
  // 只有**本集真的有戏份**的角色缺图才拦得住这一集：定妆图是全剧班底，
  // 本集不出场的角色没出来，不该阻塞本集（错误已经记在他那一行上，
  // 剧设定页看得到，等他真要出场那一集再改也来得及）。
  const usedNames = new Set(shots.flatMap((s) => s.characters))
  const blocking = failedCast.filter((n) => usedNames.has(n))
  if (blocking.length > 0) {
    // 在这里就停，不往下走：分镜图必须拿定妆图当参考（generateShotImage 会直接
    // 抛「角色缺定妆图」），继续跑只会先烧掉一堆分镜图的钱，最后照样失败。
    throw new Error(
      `本集有戏份的角色还缺定妆图：${blocking.join('、')}。`
      + '去剧设定页改这几位的外貌描述，再重新生成本集——每位的具体原因就写在他那张角色卡上。'
      + '（分镜图要靠定妆图锁住同一张脸，缺一位就画不下去，所以这里先停，不继续花钱。）',
    )
  }
  // 2) 分镜图（并下载留存）
  const imageUrls: string[] = []
  let imageShotStatus: Record<number, string> = {}
  for (const s of shots) {
    checkpoint(h)
    if (s.imageUrl) { imageUrls[s.idx - 1] = s.imageUrl; imageShotStatus[s.idx] = 'image_ready'; continue }
    try {
      const url = await generateShotImage(ctx, s, portraits, stylePrefix, h.signal)
      db.updateShot(s.id, { imageUrl: url, status: 'image_ready', error: null })
      const local = join(dir, `shot_${String(s.idx).padStart(2, '0')}.png`)
      try {
        await downloadTo(ctx, url, local)
      } catch {
        /* 归档失败忽略：远端 imageUrl 才是流水线依赖，本地 PNG 仅留存 */
      }
      imageUrls[s.idx - 1] = url
      imageShotStatus[s.idx] = 'image_ready'
    } catch (e) {
      // 暂停/取消不是「这一镜失败」——原样抛出，别把 shot 标成 failed，
      // 否则恢复时它会被当成需要人工重试的坏镜。
      if (e instanceof RunAborted) throw e
      db.updateShot(s.id, { status: 'failed', error: (e as Error).message })
      imageShotStatus[s.idx] = 'failed'
    }
    progress(db, runId, 'images', { ...imageShotStatus }, { portraits: { done: castDone, total: castTotal } })
  }
  if (shots.some((s) => !imageUrls[s.idx - 1])) throw new Error('有分镜图生成失败：在右栏「分镜画面」里点那一格的「重出这张图」，再重新生成本集')

  // 3) 视频段（首尾帧链式，顺序提交、并行等待；已就绪跳过；审核误杀自动软化重投一次）
  progress(db, runId, 'videos', {})
  const videoPairs = shots.slice(0, -1).map((s) => ({ shot: s, first: imageUrls[s.idx - 1]!, last: imageUrls[s.idx]! }))
  const waiters: Promise<{ shot: ShotRow; first: string; last: string; r: VideoWaitResult }>[] = []
  for (const { shot, first, last } of videoPairs) {
    checkpoint(h)
    if (shot.videoUrl) { waiters.push(Promise.resolve({ shot, first, last, r: { ok: true as const, videoUrl: shot.videoUrl, seed: shot.seed != null ? Number(shot.seed) : undefined } })); continue }
    const sub = await submitShotVideo(ctx, first, last, shot.motionPrompt, shot.duration, resolution, h.signal)
    if (!sub.ok) { db.updateShot(shot.id, { status: 'failed', error: sub.error }); continue }
    waiters.push(waitShotVideo(ctx, sub.taskId, VIDEO_TIMEOUT_MIN * 60_000, h.signal).then((r) => ({ shot, first, last, r })))
  }
  const results = await Promise.all(waiters)
  checkpoint(h)
  // 每镜最多自愈一次真人照片误判（换画风重出图），防止无限重试烧积分。
  const imageRetried = new Set<number>()
  for (const { shot, first, last, r } of results) {
    checkpoint(h)
    let final: VideoWaitResult = r
    // 文字类敏感内容：软化运动提示词重投一次（问题在文字）。
    if (!r.ok && r.policyViolation) {
      const softened = softenMotionPrompt(shot.motionPrompt)
      if (softened !== shot.motionPrompt) {
        const sub2 = await submitShotVideo(ctx, first, last, softened, shot.duration, resolution, h.signal)
        if (sub2.ok) final = await waitShotVideo(ctx, sub2.taskId, VIDEO_TIMEOUT_MIN * 60_000, h.signal)
      }
    }
    // 真人照片误判：问题在首尾帧图。自愈分两层（各一次，防无限烧积分）：
    //   第 1 层 保写实：电影剧照/CG 化措辞重出图（观感仍是写实电影风）；
    //   第 2 层 兜底：动漫化措辞重出图（放弃写实但保证能出片）。
    // 重出的图回写 imageUrl，暂停/恢复后也会沿用新图（幂等）。
    if (!final.ok && final.imagePolicyViolation && !imageRetried.has(shot.idx)) {
      imageRetried.add(shot.idx)
      checkpoint(h)
      try {
        for (const styleFn of [cinematicPrefix, animeStylePrefix]) {
          const style = styleFn(stylePrefix)
          const newFirst = await generateShotImage(ctx, shot, portraits, style, h.signal)
          db.updateShot(shot.id, { imageUrl: newFirst })
          let newLast: string | undefined = last
          const tailShot = shots[shot.idx] // idx 为 1 基：shots[idx] 即下一镜（尾帧来源）
          if (tailShot) {
            const nl = await generateShotImage(ctx, tailShot, portraits, style, h.signal)
            db.updateShot(tailShot.id, { imageUrl: nl })
            newLast = nl
          }
          const sub3 = await submitShotVideo(ctx, newFirst, newLast, shot.motionPrompt, shot.duration, resolution, h.signal)
          if (!sub3.ok) { final = sub3; continue }
          const waited = await waitShotVideo(ctx, sub3.taskId, VIDEO_TIMEOUT_MIN * 60_000, h.signal)
          if (waited.ok || !waited.imagePolicyViolation) { final = waited; break }
          final = waited // 仍被真人照片拒审 → 进入下一层（动漫化兜底）
        }
      } catch (e) {
        final = { ok: false, error: '真人照片自愈重试失败：' + (e as Error).message }
      }
    }
    if (!final.ok) { db.updateShot(shot.id, { status: 'failed', error: final.error }); continue }
    const local = join(dir, `v${String(shot.idx).padStart(2, '0')}.mp4`)
    try {
      await downloadTo(ctx, final.videoUrl, local)
      db.updateShot(shot.id, { videoUrl: final.videoUrl, status: 'video_ready', seed: final.seed != null ? String(final.seed) : null, error: null, retryCount: shot.retryCount + (r !== final ? 1 : 0) })
    } catch (e) {
      db.updateShot(shot.id, { videoUrl: final.videoUrl, status: 'failed', error: '视频生成成功但本地下载失败：' + (e as Error).message, seed: final.seed != null ? String(final.seed) : null })
    }
  }
  const okShots0 = db.listShots(episodeId)
  if (okShots0.filter((s) => s.status === 'video_ready').length < shots.length - 1) {
    throw new Error('有视频段失败：在右栏「视频段」里点对应那一段的「重出」，再重新生成本集')
  }

  // 4) BGM：合成（总时长≈各镜请求时长和 + 5s 余量）→ 转 mp3 → 上传
  checkpoint(h)
  progress(db, runId, 'bgm', {})
  const totalDur = shots.reduce((a, s) => a + s.duration, 0)
  const bgmWav = join(dir, 'bgm.wav'), bgmMp3 = join(dir, 'bgm.mp3')
  await synthBgm(Math.min(totalDur + 5, 300), bgmWav)
  await ffmpegToMp3(bgmWav, bgmMp3)
  const bgmDirect = await uploadBgm(bgmMp3, 'bgm.mp3')
  db.putDeliverable(episodeId, 'bgm', bgmDirect)

  // 5) 剪映草稿（实际时长用本地 ffprobe 探测回填）
  checkpoint(h)
  progress(db, runId, 'draft', {})
  const okShots = db.listShots(episodeId)
  const draftShots = []
  for (const s of okShots.slice(0, -1)) {
    const dur = await probeDuration(join(dir, `v${String(s.idx).padStart(2, '0')}.mp4`)) ?? s.duration
    db.updateShot(s.id, { videoActualDuration: dur })
    draftShots.push({ videoUrl: s.videoUrl!, videoActualDuration: dur, subtitleText: s.subtitleText, subtitleSize: s.subtitleSize })
  }
  const draftUrl = await assembleDraft(ctx, { shots: draftShots, bgmUrl: bgmDirect }, h.signal)
  db.putDeliverable(episodeId, 'draft', draftUrl)

  // 6) 本地成片 MP4（逐镜烧字幕 → 拼接 → 混 BGM）
  checkpoint(h)
  progress(db, runId, 'mp4', {})
  const localFiles = okShots.slice(0, -1).map((s) => join(dir, `v${String(s.idx).padStart(2, '0')}.mp4`))
  const finalPath = join(dir, 'final.mp4')
  await renderFinalMp4({ localVideoFiles: localFiles, subtitles: okShots.slice(0, -1).map((s) => ({ text: s.subtitleText, size: s.subtitleSize, color: s.subtitleColor })), bgmMp3Path: bgmMp3, workDir: join(dir, 'work') }, finalPath)
  db.putDeliverable(episodeId, 'mp4', finalPath)

  // 7) 草稿 BGM 修复（草稿目录不存在则仅提示，不失败）
  checkpoint(h)
  progress(db, runId, 'repair', {})
  const repair = await repairDraftBgm(draftUrl, bgmMp3)
  db.updateRun(runId, { stage: 'repair', progress: JSON.stringify({ stage: 'repair', repaired: repair.repaired, missing: repair.missing }) })
  db.updateEpisode(episodeId, { status: 'done' })
  db.updateRun(runId, { status: 'completed', finishedAt: Date.now() })
  return draftUrl
}

async function ffmpegToMp3(wav: string, mp3: string): Promise<void> {
  const { spawn } = await import('node:child_process')
  const ff = process.env.COMIC_FFMPEG_BIN ?? dshHomePath('comic-studio', 'bin', 'ffmpeg')
  await new Promise<void>((resolve, reject) => {
    const p = spawn(ff, ['-y', '-i', wav, '-b:a', '192k', mp3])
    p.on('error', reject); p.on('close', (c) => c === 0 ? resolve() : reject(new Error('mp3 转换失败')))
  })
}
