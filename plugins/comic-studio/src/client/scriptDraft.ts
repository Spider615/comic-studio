/**
 * 单集剧本的草稿状态：本集标题、本集梗概、本集分镜。
 *
 * 剧名 / 全剧主线 / 统一风格词 / 角色班底**不在这里**——那四样属于项目，
 * 见 seriesDraft.ts。分镜里的「出场角色」只能从项目班底里挑，所以班底是
 * 只读地传进来的。
 *
 * 从 ScriptEditor 里抽出来，是因为底部动作条（保存 / 生成本集 / 共 N 镜）
 * 归 StudioView 排版，但它要读的是编辑器里的草稿——把状态提到共同祖先，
 * 比让子组件回调往上抛一份镜像可靠得多。
 *
 * 换剧集时如何重新吃 props：用「渲染期调整 state」这一官方模式（比较
 * seedKey，变了就地重置），而不是旧版那种给 ScriptEditor 传 key 强制重挂载。
 * 旧版的 key 只含 episodeId + 几个长度，"生成剧本"写完库刷新 story 后
 * 组件不重挂载，界面会停在挂载那一刻的空表单——看上去像剧本没生成。
 * 这里的 seedKey 直接并入 episode.updatedAt，内容一变就重新播种。
 */
import * as React from 'react'

export interface DraftShot {
  id?: string
  characters: string[]
  /** 画面拆三段：场景 / 人物之间的站位 / 人物与场景的锚点。
   *  出图吃的是三段拼起来的那一句（服务端现拼），这里不存拼好的结果——
   *  两份会对不上，而对不上的后果是「改了站位却没效果」。 */
  scene: string
  blocking: string
  anchor: string
  motionPrompt: string
  duration: number
  subtitleText: string
  subtitleSize: number
  subtitleColor: string
  status?: string
  error?: string | null
  imageUrl?: string | null
  videoUrl?: string | null
}

/** 一键生成的下限（服务端 pipeline 同样要求 ≥ 4 镜）。 */
export const MIN_SHOTS = 4

const BLANK_SHOT: DraftShot = {
  characters: [], scene: '', blocking: '', anchor: '', motionPrompt: '', duration: 5,
  subtitleText: '', subtitleSize: 15, subtitleColor: '#FFFFFF', status: 'pending',
}

function seedOf(story: any): string {
  return [
    story?.episode?.id ?? '',
    story?.episode?.updatedAt ?? 0,
    story?.shots?.length ?? 0,
  ].join(':')
}

function normalizeShots(story: any): DraftShot[] {
  return (story?.shots ?? []).map((s: any) => ({
    id: s.id,
    characters: s.characters ?? [],
    scene: s.scene ?? '',
    blocking: s.blocking ?? '',
    anchor: s.anchor ?? '',
    motionPrompt: s.motionPrompt ?? '',
    duration: s.duration ?? 5,
    subtitleText: s.subtitleText ?? '',
    subtitleSize: s.subtitleSize ?? 15,
    subtitleColor: s.subtitleColor ?? '#FFFFFF',
    status: s.status,
    error: s.error,
    imageUrl: s.imageUrl,
    videoUrl: s.videoUrl,
  }))
}

/** 用于脏检查的指纹：只含会被保存的字段。 */
function fingerprint(title: string, logline: string, shots: DraftShot[]): string {
  return JSON.stringify([
    title, logline,
    shots.map((s) => [s.id ?? '', s.characters, s.scene, s.blocking, s.anchor, s.motionPrompt, s.duration, s.subtitleText, s.subtitleSize, s.subtitleColor]),
  ])
}

export interface ScriptDraft {
  title: string; setTitle(v: string): void
  logline: string; setLogline(v: string): void
  shots: DraftShot[]
  patchShot(index: number, key: keyof DraftShot, value: unknown): void
  toggleShotCharacter(index: number, name: string): void
  insertShotAfter(index: number): void
  removeShot(index: number): void
  dirty: boolean
  /** 返回第一条错误信息，无错则 null。 */
  validate(): string | null
  /** 落库用的 payload（只有本集的东西）。 */
  payload(): { episode: { title: string; logline: string }; shots: any[] }
  /** 保存成功后把基准线推到当前值（避免"保存完还显示未保存"）。 */
  markSaved(): void
}

export function useScriptDraft(story: any): ScriptDraft {
  const key = seedOf(story)
  const [seed, setSeed] = React.useState(key)
  const [title, setTitle] = React.useState<string>(story?.episode?.title ?? '')
  const [logline, setLogline] = React.useState<string>(story?.episode?.logline ?? '')
  const [shots, setShots] = React.useState<DraftShot[]>(() => normalizeShots(story))
  const [baseline, setBaseline] = React.useState<string>(() =>
    fingerprint(story?.episode?.title ?? '', story?.episode?.logline ?? '', normalizeShots(story)))

  // 渲染期重播种：剧集切换或剧本被服务端重写（updatedAt 变）时就地重置。
  if (seed !== key) {
    const nextShots = normalizeShots(story)
    setSeed(key)
    setTitle(story?.episode?.title ?? '')
    setLogline(story?.episode?.logline ?? '')
    setShots(nextShots)
    setBaseline(fingerprint(story?.episode?.title ?? '', story?.episode?.logline ?? '', nextShots))
  }

  const current = fingerprint(title, logline, shots)

  return {
    title, setTitle, logline, setLogline, shots,

    patchShot(index, key2, value) {
      setShots((ss) => ss.map((s, i) => (i === index ? { ...s, [key2]: value } : s)))
    },
    toggleShotCharacter(index, name) {
      setShots((ss) => ss.map((s, i) => {
        if (i !== index) return s
        const has = s.characters.includes(name)
        return { ...s, characters: has ? s.characters.filter((n) => n !== name) : [...s.characters, name] }
      }))
    },
    /** 在第 index 镜之后插入一个空镜（无 id，保存时由服务端新建）。 */
    insertShotAfter(index) {
      setShots((ss) => [...ss.slice(0, index + 1), { ...BLANK_SHOT }, ...ss.slice(index + 1)])
    },
    /** 删除第 index 镜。视频段是首尾帧链式的，服务端保存时会清掉受影响的 videoUrl。 */
    removeShot(index) {
      setShots((ss) => ss.filter((_, i) => i !== index))
    },
    dirty: current !== baseline,
    validate() {
      if (shots.length === 0) return '这一集还没有分镜'
      return null
    },
    payload() {
      return {
        episode: { title, logline },
        shots: shots.map((s) => ({
          id: s.id, characters: s.characters, scene: s.scene, blocking: s.blocking, anchor: s.anchor, motionPrompt: s.motionPrompt,
          duration: s.duration, subtitleText: s.subtitleText, subtitleSize: s.subtitleSize, subtitleColor: s.subtitleColor,
        })),
      }
    },
    markSaved() { setBaseline(current) },
  }
}
