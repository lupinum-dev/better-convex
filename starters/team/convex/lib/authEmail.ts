import { sendViaSequenzy } from './sequenzy'

type EmailContent = {
  html: string
  subject: string
  text: string
}

const htmlEscapes = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
} as const

export function escapeEmailHtml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (character) => htmlEscapes[character as keyof typeof htmlEscapes],
  )
}

function isLocalEmailFallbackAllowed(siteUrl: string) {
  try {
    const parsed = new URL(siteUrl)
    return (
      parsed.origin === siteUrl &&
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' ||
        parsed.hostname === '127.0.0.1' ||
        parsed.hostname === '[::1]')
    )
  } catch {
    return false
  }
}

async function sendResendEmail(recipient: string, content: EmailContent) {
  const from = process.env.RESEND_FROM_EMAIL
  const apiKey = process.env.RESEND_API_KEY

  if (!from || !apiKey) {
    throw new Error('Resend email delivery is not configured')
  }

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from,
      to: [recipient],
      subject: content.subject,
      text: content.text,
      html: content.html,
    }),
  })

  if (!response.ok) {
    throw new Error(`Email delivery failed: ${response.status} ${response.statusText}`)
  }
}

function shouldUseSequenzy() {
  const provider = process.env.EMAIL_PROVIDER?.toLowerCase()
  if (provider === 'sequenzy') return true
  if (provider === 'resend') return false
  return Boolean(process.env.SEQUENZY_API_KEY && !process.env.RESEND_API_KEY)
}

export async function sendStarterEmail(args: {
  recipient: string
  siteUrl: string
  fallbackLabel: string
  fallbackUrl: string
  content: EmailContent
}) {
  const { recipient, siteUrl, fallbackLabel, fallbackUrl, content } = args

  if (shouldUseSequenzy()) {
    const apiKey = process.env.SEQUENZY_API_KEY
    const from = process.env.SEQUENZY_FROM_EMAIL || process.env.RESEND_FROM_EMAIL
    if (!apiKey || !from) {
      if (!isLocalEmailFallbackAllowed(siteUrl)) {
        throw new Error(`${fallbackLabel} delivery is not configured`)
      }
      console.info(`[team-starter] ${fallbackLabel} ${recipient}: ${fallbackUrl}`)
      return
    }
    await sendViaSequenzy(
      {
        from,
        to: [recipient],
        subject: content.subject,
        html: content.html,
      },
      { apiKey, apiUrl: process.env.SEQUENZY_API_URL },
    )
    return
  }

  if (!process.env.RESEND_FROM_EMAIL || !process.env.RESEND_API_KEY) {
    if (!isLocalEmailFallbackAllowed(siteUrl)) {
      throw new Error(`${fallbackLabel} delivery is not configured`)
    }

    console.info(`[team-starter] ${fallbackLabel} ${recipient}: ${fallbackUrl}`)
    return
  }

  await sendResendEmail(recipient, content)
}
