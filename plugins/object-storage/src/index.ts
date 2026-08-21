/**
 * dsh-object-storage —— 对象存储能力接缝（Service Definition + S3/MinIO Provider）。
 *
 * **刻意不注册任何模型可见的工具。**
 *
 * 上传是「有字节、且远端要拉」的机械后果，不是需要模型判断的事。
 * 做成模型工具会有三个坏处：让模型去学「何时该传」这条本该写在代码里的规则、
 * 诱导模型摆弄本地路径（它本就不该碰文件系统）、以及多一条把调用顺序搞错的路径。
 * 所以这里只提供 ctx.storage 给其他插件消费。
 *
 * 换供应商（阿里 OSS / 腾讯 COS / 七牛 / S3）只需改 endpoint 和凭据——
 * 它们都兼容 S3 签名，消费方代码和提示词都不用动。
 */

import path from 'node:path'
import { Service, type Context } from '@deepseek-ai/cordis'
import { S3Client, type S3Config } from './s3.js'

declare module '@deepseek-ai/cordis' {
  interface Context {
    /**
     * 键名必须避开官方的 ctx.storage（那是 DSH 的数据中枢服务，会话持久化挂在上面）。
     * 声明为可选：消费方用 `ctx.objectStorage?.` 软检测。
     * 若写成硬 inject，本插件缺失时消费方会永远等不到依赖而**静默不加载**——
     * 渲染器不该因为「没配对象存储」就整个消失。
     */
    objectStorage?: ObjectStorageService
  }
}

const MIME: Record<string, string> = {
  '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm',
  '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.wav': 'audio/wav', '.aac': 'audio/aac',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp',
  '.ass': 'text/plain; charset=utf-8', '.srt': 'text/plain; charset=utf-8',
}

function guessContentType(filePath: string): string {
  return MIME[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream'
}

export default class ObjectStorageService extends Service {
  private readonly client: S3Client
  private readonly bucket: string
  /** 桶只在首次上传时惰性创建，避免插件加载阶段就打网络 */
  private ready?: Promise<void>

  readonly configured: boolean
  /**
   * 对外基址是否是**外部服务也能拉到**的地址。
   *
   * 关键区分：本机 ffmpeg 自己下载素材时，127.0.0.1 完全可用；
   * 但把 URL 交给外部服务（火山方舟拉参考图 / capcut-mate 拉素材）时，
   * 127.0.0.1 指的是**对方自己**，必然失败。消费方要据此决定回传哪个 URL。
   */
  readonly publiclyReachable: boolean

  constructor(ctx: Context) {
    super(ctx, 'objectStorage')

    const endpoint = process.env.S3_ENDPOINT ?? 'http://127.0.0.1:9000'
    const cfg: S3Config = {
      endpoint,
      accessKey: process.env.S3_ACCESS_KEY ?? 'minioadmin',
      secretKey: process.env.S3_SECRET_KEY ?? 'minioadmin',
      region: process.env.S3_REGION ?? 'us-east-1',
      // 默认与 endpoint 同址；走反代/公网时用 S3_PUBLIC_BASE_URL 覆盖
      publicBaseUrl: process.env.S3_PUBLIC_BASE_URL ?? endpoint,
    }
    this.bucket = process.env.S3_BUCKET ?? 'comic'
    this.client = new S3Client(cfg)
    this.configured = true
    this.publiclyReachable = !/^https?:\/\/(127\.0\.0\.1|localhost|0\.0\.0\.0|\[::1\])/.test(cfg.publicBaseUrl)

    console.log(
      `[dsh-object-storage] 对象存储就绪：${endpoint} bucket=${this.bucket}`
      + `（对外基址 ${cfg.publicBaseUrl}）；未注册模型可见工具，供其他插件消费。`,
    )

    if (this.publiclyReachable) return
    console.warn(
      '[dsh-object-storage] 对外基址是本机地址——本机 ffmpeg 流程可用，'
      + '但**外部服务拉不到**（火山方舟取参考图、capcut-mate 取素材都会失败）。'
      + '需要时设 S3_PUBLIC_BASE_URL 为对方可达的地址。',
    )
  }

  /** 确保桶存在且可匿名读；只做一次。 */
  private ensureBucket(): Promise<void> {
    this.ready ??= (async () => {
      if (!(await this.client.bucketExists(this.bucket))) {
        await this.client.createBucket(this.bucket)
        await this.client.setPublicReadPolicy(this.bucket)
      }
    })()
    return this.ready
  }

  /**
   * 发布一个本地文件，返回可访问 URL。
   * @param filePath 本地路径
   * @param key 对象键；省略则用文件名
   */
  async publishFile(filePath: string, key?: string): Promise<string> {
    await this.ensureBucket()
    return this.client.putFile(
      this.bucket,
      key ?? path.basename(filePath),
      filePath,
      guessContentType(filePath),
    )
  }

  /** 发布内存中的字节。 */
  async publishBytes(key: string, body: Buffer, contentType?: string): Promise<string> {
    await this.ensureBucket()
    return this.client.putBytes(this.bucket, key, body, contentType ?? guessContentType(key))
  }
}
