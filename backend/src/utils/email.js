import nodemailer from 'nodemailer'
import { env } from '../config/env.js'

let transporter = null

function getTransporter() {
  if (transporter) return transporter
  if (!env.smtp.host) return null
  transporter = nodemailer.createTransport({
    host: env.smtp.host,
    port: env.smtp.port,
    secure: env.smtp.secure,
    auth: env.smtp.user
      ? {
          user: env.smtp.user,
          pass: env.smtp.pass,
        }
      : undefined,
  })
  return transporter
}

export async function sendOtpEmail({ to, code, purpose }) {
  const subject =
    purpose === 'email_verification'
      ? 'Verifikasi Email Akun Gain Circle Coffee'
      : 'Kode OTP Login Dashboard Gain Circle Coffee'

  const heading =
    purpose === 'email_verification'
      ? 'Verifikasi Email Pendaftaran'
      : 'Autentikasi Dua Faktor (2FA)'

  const desc =
    purpose === 'email_verification'
      ? 'Masukkan kode berikut untuk mengaktifkan akun pelanggan Anda:'
      : 'Masukkan kode berikut untuk melanjutkan login ke dashboard:'

  const text = `${heading}\n\n${desc}\n\nKode OTP: ${code}\nBerlaku selama ${env.otp.expiresMinutes} menit. Jangan bagikan kode ini kepada siapa pun.`
  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 480px; margin: 0 auto; padding: 24px; border: 2px solid #171210;">
      <h2 style="margin: 0 0 12px; color: #171210;">${heading}</h2>
      <p style="color: #171210; line-height: 1.5;">${desc}</p>
      <div style="margin: 20px 0; padding: 14px; background: #FDD923; border: 2px solid #171210; text-align: center; font-size: 28px; font-weight: bold; letter-spacing: 6px;">
        ${code}
      </div>
      <p style="font-size: 13px; color: #555;">Kode berlaku ${env.otp.expiresMinutes} menit. Abaikan email ini jika Anda tidak merasa melakukan permintaan ini.</p>
    </div>
  `

  const mailer = getTransporter()
  if (!mailer) {
    if (env.nodeEnv !== 'test') {
      console.log(`[OTP-DEV] Email: ${to} | Purpose: ${purpose} | Code: ${code}`)
    }
    return { delivered: false, mode: 'console' }
  }

  await mailer.sendMail({
    from: env.smtp.from,
    to,
    subject,
    text,
    html,
  })
  return { delivered: true, mode: 'smtp' }
}
