/**
 * 发信口 —— 上层只认识 `mailer.sendLoginCode(email, code)`，不认识 SMTP。
 *
 * 两个通道：
 *   · smtp    —— 真发，见 ./smtp.mjs
 *   · console —— 把验证码打进网关日志。用来在还没配好邮箱的时候先把
 *                「填邮箱 → 验码 → 起实例 → 隔离」四层跑通并回归。
 *                被一道启动期闸挡着（MENGXU_PUBLIC_ORIGIN 必须是回环），
 *                理由写在 config.mjs 的 loadMailConfig 里。
 */
import { sendMail, SmtpError } from './smtp.mjs'

/** 邮件里对产品的称呼。跟登录页保持一致。 */
const BRAND = '梦序'

export { SmtpError }

/**
 * 造一个发信器。
 * @param config 网关配置。
 * @returns { describe(), sendLoginCode(email, code, ttlMs), sendTest(email) }
 */
export function createMailer(config) {
  const { mail } = config

  /** 真正把一封信递出去。console 通道在这里岔开。 */
  async function deliver(message) {
    if (mail.transport === 'console') {
      console.log(
        `[gate] ✉ (console 通道，没有真发出去)\n`
        + `      收件人：${message.to}\n`
        + `      主题：${message.subject}\n`
        + `${message.text.split('\n').map((l) => `      ${l}`).join('\n')}`,
      )
      return { messageId: 'console' }
    }
    return sendMail(mail, message)
  }

  return {
    /** 启动日志里打一行，让人一眼看出信会走哪。 */
    describe() {
      if (mail.transport === 'console') return 'console（验证码只打进本进程日志）'
      const auth = mail.user ? `，账号 ${mail.user}` : '，不认证'
      return `smtp ${mail.host}:${mail.port}（${mail.security}${auth}），发件人 ${mail.from.address}`
    },

    /**
     * 发一封验证码信。
     * @throws SmtpError —— 调用方要转成「发送失败，稍后再试」这种模糊话，
     *         **不要**把服务器原话透给终端用户。
     */
    async sendLoginCode(email, code, ttlMs) {
      const minutes = Math.round(ttlMs / 60_000)
      return deliver({
        to: email,
        subject: `${BRAND}登录验证码 ${code}`,
        text: plainBody(code, minutes, config.publicOrigin),
        html: htmlBody(code, minutes, config.publicOrigin),
      })
    },

    /**
     * 发一封自检信。`node gateway/server.mjs --mail-test you@example.com`
     * 用它——发信配置对不对，值得在第一个用户之前就知道。
     */
    async sendTest(email) {
      return deliver({
        to: email,
        subject: `${BRAND}发信自检`,
        text: `这是一封自检信。收到它说明 ${BRAND}网关的 SMTP 配置是通的。\n\n${config.publicOrigin}\n`,
        html: `<p>这是一封自检信。收到它说明 ${BRAND}网关的 SMTP 配置是通的。</p>`
          + `<p style="color:#6B7691">${escapeHtml(config.publicOrigin)}</p>`,
      })
    },
  }
}

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
))

/**
 * 纯文本正文。
 *
 * 不是可有可无的备份：很多企业邮箱的网页版和手机通知栏只显示纯文本那一份，
 * 而验证码恰恰是「在通知栏里瞄一眼就想用」的东西。所以码放在第一屏。
 */
function plainBody(code, minutes, origin) {
  return [
    `你正在登录${BRAND}。验证码：`,
    '',
    `    ${code}`,
    '',
    `${minutes} 分钟内有效，只能用一次。`,
    '',
    `如果这不是你本人操作，忽略这封信即可 —— 没有验证码，别人进不去。`,
    '',
    origin,
  ].join('\n')
}

/** HTML 正文。刻意做得很素：邮件客户端的 CSS 支持参差，花样越多越容易崩。 */
function htmlBody(code, minutes, origin) {
  return `<div style="font:15px/1.7 -apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei','Segoe UI',sans-serif;color:#1B2233">
  <p>你正在登录<strong>${BRAND}</strong>。验证码：</p>
  <p style="margin:24px 0;font-size:32px;font-weight:700;letter-spacing:.28em;font-family:ui-monospace,SFMono-Regular,Menlo,monospace">${escapeHtml(code)}</p>
  <p style="color:#6B7691">${minutes} 分钟内有效，只能用一次。</p>
  <p style="color:#6B7691">如果这不是你本人操作，忽略这封信即可 —— 没有验证码，别人进不去。</p>
  <p style="margin-top:28px;padding-top:16px;border-top:1px solid #E3E9F5;color:#97A2BC;font-size:12px">${escapeHtml(origin)}</p>
</div>`
}
