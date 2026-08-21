/**
 * 最小 S3 兼容客户端（SigV4），无第三方依赖。
 *
 * 只实现流水线真正要用的几个操作：建桶、设公开读策略、上传对象。
 * 之所以不引 aws-sdk：它有几十个传递依赖，而我们用到的是 S3 协议里最窄的一小块；
 * 而且 MinIO / 阿里 OSS / 腾讯 COS / 七牛 都兼容这套签名，换供应商只改 endpoint。
 */

import { createHash, createHmac } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { Readable } from 'node:stream'

const sha256hex = (d: Buffer | string) => createHash('sha256').update(d).digest('hex')
const hmac = (k: Buffer | string, d: string) => createHmac('sha256', k).update(d).digest()

/** 空 body 的 sha256，签名时反复用到 */
const EMPTY_SHA256 = sha256hex('')

export interface S3Config {
  endpoint: string
  accessKey: string
  secretKey: string
  region: string
  /**
   * 对外可访问的基址。与 endpoint 分开是因为二者常常不同：
   * 内网用 http://127.0.0.1:9000 上传，对外可能是反代后的域名。
   */
  publicBaseUrl: string
}

interface SignedRequest {
  url: string
  headers: Record<string, string>
}

function sign(
  cfg: S3Config,
  method: string,
  path: string,
  query: string,
  payloadHash: string,
  extraHeaders: Record<string, string> = {},
): SignedRequest {
  const url = new URL(cfg.endpoint)
  const now = new Date()
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '')
  const dateStamp = amzDate.slice(0, 8)

  const headers: Record<string, string> = {
    host: url.host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
    ...extraHeaders,
  }

  const sortedKeys = Object.keys(headers).map((h) => h.toLowerCase()).sort()
  const lower: Record<string, string> = {}
  for (const [k, v] of Object.entries(headers)) lower[k.toLowerCase()] = v

  const signedHeaders = sortedKeys.join(';')
  const canonicalHeaders = sortedKeys.map((h) => `${h}:${lower[h]}\n`).join('')
  const canonicalRequest = [method, path, query, canonicalHeaders, signedHeaders, payloadHash].join('\n')

  const scope = `${dateStamp}/${cfg.region}/s3/aws4_request`
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256hex(canonicalRequest)].join('\n')

  let k = hmac(`AWS4${cfg.secretKey}`, dateStamp)
  k = hmac(k, cfg.region)
  k = hmac(k, 's3')
  k = hmac(k, 'aws4_request')
  const signature = createHmac('sha256', k).update(stringToSign).digest('hex')

  headers.Authorization = `AWS4-HMAC-SHA256 Credential=${cfg.accessKey}/${scope},`
    + `SignedHeaders=${signedHeaders},Signature=${signature}`

  return { url: `${url.origin}${path}${query ? `?${query}` : ''}`, headers }
}

export class S3Error extends Error {
  constructor(readonly status: number, readonly operation: string, body: string) {
    // S3 错误体是 XML，把 <Message> 抠出来，否则日志里全是尖括号
    const msg = /<Message>([^<]+)<\/Message>/.exec(body)?.[1] ?? body.slice(0, 200)
    super(`S3 ${operation} 失败 (HTTP ${status}): ${msg}`)
    this.name = 'S3Error'
  }
}

export class S3Client {
  constructor(private readonly cfg: S3Config) {}

  /** 桶是否已存在 */
  async bucketExists(bucket: string): Promise<boolean> {
    const req = sign(this.cfg, 'HEAD', `/${bucket}`, '', EMPTY_SHA256)
    const res = await fetch(req.url, { method: 'HEAD', headers: req.headers })
    return res.ok
  }

  async createBucket(bucket: string): Promise<void> {
    const req = sign(this.cfg, 'PUT', `/${bucket}`, '', EMPTY_SHA256)
    const res = await fetch(req.url, { method: 'PUT', headers: req.headers })
    // 409 = 桶已存在（并发建桶时的正常竞态），不算错误
    if (!res.ok && res.status !== 409) throw new S3Error(res.status, 'CreateBucket', await res.text())
  }

  /**
   * 给整桶开匿名只读。
   *
   * 为什么用公开读而不是预签名 URL：素材要被 ffmpeg / capcut-mate 反复拉取，
   * 预签名会过期——那正是我们想避免的失效来源。作用域限定在这一个专用桶。
   */
  async setPublicReadPolicy(bucket: string): Promise<void> {
    const policy = JSON.stringify({
      Version: '2012-10-17',
      Statement: [{
        Effect: 'Allow',
        Principal: { AWS: ['*'] },
        Action: ['s3:GetObject'],
        Resource: [`arn:aws:s3:::${bucket}/*`],
      }],
    })
    const req = sign(this.cfg, 'PUT', `/${bucket}`, 'policy=', sha256hex(policy), {
      'content-type': 'application/json',
    })
    const res = await fetch(req.url, { method: 'PUT', headers: req.headers, body: policy })
    if (!res.ok) throw new S3Error(res.status, 'PutBucketPolicy', await res.text())
  }

  /**
   * 上传本地文件。
   *
   * 先流式算 sha256 再流式发送——两遍读盘，但内存恒定。
   * 一集漫剧成片可能上百 MB，整个读进内存是不必要的风险。
   */
  async putFile(bucket: string, key: string, filePath: string, contentType: string): Promise<string> {
    const { size } = await stat(filePath)

    const hash = createHash('sha256')
    for await (const chunk of createReadStream(filePath)) hash.update(chunk as Buffer)
    const payloadHash = hash.digest('hex')

    const req = sign(this.cfg, 'PUT', `/${bucket}/${key}`, '', payloadHash, {
      'content-type': contentType,
      'content-length': String(size),
    })

    const res = await fetch(req.url, {
      method: 'PUT',
      headers: req.headers,
      body: Readable.toWeb(createReadStream(filePath)) as ReadableStream,
      // Node 的 fetch 用流式 body 时必须显式声明半双工
      duplex: 'half',
    } as RequestInit & { duplex: 'half' })

    if (!res.ok) throw new S3Error(res.status, 'PutObject', await res.text())
    return this.publicUrl(bucket, key)
  }

  /** 上传内存中的字节 */
  async putBytes(bucket: string, key: string, body: Buffer, contentType: string): Promise<string> {
    const req = sign(this.cfg, 'PUT', `/${bucket}/${key}`, '', sha256hex(body), {
      'content-type': contentType,
      'content-length': String(body.byteLength),
    })
    const res = await fetch(req.url, { method: 'PUT', headers: req.headers, body: new Uint8Array(body) })
    if (!res.ok) throw new S3Error(res.status, 'PutObject', await res.text())
    return this.publicUrl(bucket, key)
  }

  publicUrl(bucket: string, key: string): string {
    return `${this.cfg.publicBaseUrl.replace(/\/$/, '')}/${bucket}/${key}`
  }
}
