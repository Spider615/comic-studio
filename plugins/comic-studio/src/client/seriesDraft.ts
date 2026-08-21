/**
 * 全剧设定的草稿状态：剧名、全剧主线、统一风格词、角色班底。
 *
 * 与 scriptDraft（单集）分开，是因为它们的归属不同：这四样属于**项目**，
 * 一部剧只有一份，各集共用；单集草稿只管本集标题、梗概和分镜。v1 把两者
 * 混在一张「剧集信息」表里，结果就是每开一集都要重填一遍剧名和画风——
 * 也就等于每一集都是一部新剧。
 */
import * as React from 'react'

export interface DraftCastMember {
  id?: string
  name: string
  appearance: string
  refUrl?: string | null
  status?: string
}

function seedOf(series: any): string {
  return [
    series?.project?.id ?? '',
    series?.project?.updatedAt ?? 0,
    series?.characters?.length ?? 0,
  ].join(':')
}

function normalizeCast(series: any): DraftCastMember[] {
  return (series?.characters ?? []).map((c: any) => ({
    id: c.id, name: c.name ?? '', appearance: c.appearance ?? '', refUrl: c.refUrl, status: c.status,
  }))
}

function fingerprint(title: string, synopsis: string, stylePrefix: string, cast: DraftCastMember[]): string {
  return JSON.stringify([title, synopsis, stylePrefix, cast.map((c) => [c.name, c.appearance])])
}

export interface SeriesDraft {
  title: string; setTitle(v: string): void
  synopsis: string; setSynopsis(v: string): void
  stylePrefix: string; setStylePrefix(v: string): void
  cast: DraftCastMember[]
  renameMember(index: number, name: string): void
  setAppearance(index: number, appearance: string): void
  addMember(): void
  removeMember(index: number): void
  dirty: boolean
  /** 返回第一条错误信息，无错则 null。 */
  validate(): string | null
  payload(): { title: string; synopsis: string; stylePrefix: string; characters: { name: string; appearance: string }[] }
  markSaved(): void
}

export function useSeriesDraft(series: any): SeriesDraft {
  const key = seedOf(series)
  const [seed, setSeed] = React.useState(key)
  const [title, setTitle] = React.useState<string>(series?.project?.title ?? '')
  const [synopsis, setSynopsis] = React.useState<string>(series?.project?.synopsis ?? '')
  const [stylePrefix, setStylePrefix] = React.useState<string>(series?.project?.stylePrefix ?? '')
  const [cast, setCast] = React.useState<DraftCastMember[]>(() => normalizeCast(series))
  const [baseline, setBaseline] = React.useState<string>(() =>
    fingerprint(series?.project?.title ?? '', series?.project?.synopsis ?? '', series?.project?.stylePrefix ?? '', normalizeCast(series)))

  // 渲染期重播种：换项目或服务端改写了设定（updatedAt 变）时就地重置。
  if (seed !== key) {
    const nextCast = normalizeCast(series)
    setSeed(key)
    setTitle(series?.project?.title ?? '')
    setSynopsis(series?.project?.synopsis ?? '')
    setStylePrefix(series?.project?.stylePrefix ?? '')
    setCast(nextCast)
    setBaseline(fingerprint(series?.project?.title ?? '', series?.project?.synopsis ?? '', series?.project?.stylePrefix ?? '', nextCast))
  }

  const current = fingerprint(title, synopsis, stylePrefix, cast)

  return {
    title, setTitle, synopsis, setSynopsis, stylePrefix, setStylePrefix, cast,
    renameMember(index, name) {
      setCast((cs) => cs.map((c, i) => (i === index ? { ...c, name } : c)))
    },
    setAppearance(index, appearance) {
      setCast((cs) => cs.map((c, i) => (i === index ? { ...c, appearance } : c)))
    },
    addMember() {
      setCast((cs) => [...cs, { name: '', appearance: '' }])
    },
    removeMember(index) {
      setCast((cs) => cs.filter((_, i) => i !== index))
    },
    dirty: current !== baseline,
    validate() {
      const names = cast.map((c) => c.name.trim())
      if (names.some((n) => n === '')) return '角色名不能为空'
      if (new Set(names).size !== names.length) return '角色名不能重复'
      return null
    },
    payload() {
      return {
        title, synopsis, stylePrefix,
        characters: cast.map((c) => ({ name: c.name.trim(), appearance: c.appearance })),
      }
    },
    markSaved() { setBaseline(current) },
  }
}
