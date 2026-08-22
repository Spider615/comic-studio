/**
 * 本机媒体文件的 HTTP 出口。
 *
 * 为什么需要它：成片 MP4、下载留存的分镜图和视频段都是**本机文件**，而界面
 * 跑在浏览器里——`file://` 是打不开的，页面只能拿到一串路径干看着。所以在
 * dsh 自己的 web 服务上开一条只读路由，把 comic-studio 目录下的文件喂出去。
 *
 * 安全边界：只允许 `$DSH_HOME/comic-studio/` 之内的真实文件。请求路径先
 * resolve 再比对前缀，`..` 穿越会在比对这一步被挡掉；符号链接用 realpath
 * 再确认一次，免得目录里放了个指向别处的链接就把整个磁盘暴露出去。
 *
 * 支持 Range：`<video>` 拖进度条会发 206 请求，不实现的话只能从头播。
 */
import type { Context } from '@deepseek-ai/cordis'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { createReadStream } from 'node:fs'
import { stat, realpath } from 'node:fs/promises'
import { resolve, sep, extname } from 'node:path'
import { dshHomePath } from '@deepseek-ai/dsh-home-paths'

/** 路由前缀。客户端用同一个常量拼 URL。 */
export const MEDIA_ROUTE = '/comic-studio/media'

/** ctx.webServer 的最小面。不直接依赖 dsh-host-webserver 的类型增强——
 *  它不是本包的依赖，装上只为了一个 declare module 不划算。 */
interface WebServerLike {
  register(route: {
    kind: 'exact' | 'prefix'
    path: string
    handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>
  }): () => void
}

const MIME: Record<string, string> = {
  '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4',
}

/** 请求的文件是否落在允许的根目录内（软链也要落在里面）。 */
async function resolveInside(root: string, candidate: string): Promise<string | null> {
  const abs = resolve(candidate)
  const rootWithSep = root.endsWith(sep) ? root : root + sep
  if (abs !== root && !abs.startsWith(rootWithSep)) return null
  try {
    const real = await realpath(abs)
    if (real !== root && !real.startsWith(rootWithSep)) return null
    return real
  } catch { return null }
}

export function installMediaRoute(ctx: Context): () => void {
  const root = resolve(dshHomePath('comic-studio'))
  const webServer = (ctx as unknown as { webServer: WebServerLike }).webServer
  return webServer.register({
    kind: 'prefix',
    path: MEDIA_ROUTE,
    handler: async (req, res) => {
      const url = new URL(req.url ?? '', 'http://localhost')
      const wanted = url.searchParams.get('p')
      if (wanted === null || wanted === '') { res.writeHead(400).end('missing ?p='); return }

      const file = await resolveInside(root, wanted)
      if (file === null) { res.writeHead(403).end('path outside comic-studio home'); return }

      let size: number
      try {
        const st = await stat(file)
        if (!st.isFile()) { res.writeHead(404).end('not a file'); return }
        size = st.size
      } catch { res.writeHead(404).end('not found'); return }

      const type = MIME[extname(file).toLowerCase()] ?? 'application/octet-stream'
      const range = req.headers.range
      // 浏览器给 <video> 拖进度条时会发 `Range: bytes=start-end`。
      const m = typeof range === 'string' ? /^bytes=(\d*)-(\d*)$/.exec(range.trim()) : null
      if (m) {
        const start = m[1] === '' ? Math.max(0, size - Number(m[2])) : Number(m[1])
        const end = m[1] === '' || m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1)
        if (!Number.isFinite(start) || start >= size || end < start) {
          res.writeHead(416, { 'Content-Range': `bytes */${size}` }).end()
          return
        }
        res.writeHead(206, {
          'Content-Type': type,
          'Content-Length': String(end - start + 1),
          'Content-Range': `bytes ${start}-${end}/${size}`,
          'Accept-Ranges': 'bytes',
          'Cache-Control': 'no-store',
        })
        createReadStream(file, { start, end }).pipe(res)
        return
      }

      res.writeHead(200, {
        'Content-Type': type,
        'Content-Length': String(size),
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'no-store',
      })
      createReadStream(file).pipe(res)
    },
  })
}
