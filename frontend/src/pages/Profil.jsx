import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useAuth } from '../app/AuthContext'
import Button from '../components/ui/Button'
import { TextField } from '../components/ui/Fields'
import { useToast } from '../components/ui/Feedback'
import { FormAlert, PasswordField } from '../features/auth/AuthParts'
import { authApi } from '../lib/api'
import { toAppError } from '../lib/errors'
import { normalizePhone } from '../lib/format'
import { useDocTitle } from '../lib/hooks'
import { passwordChangeSchema, profileSchema } from '../lib/schemas'

function DataForm() {
  const { user, updateUser } = useAuth()
  const toast = useToast()
  const [top, setTop] = useState('')
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting, isDirty },
  } = useForm({
    resolver: zodResolver(profileSchema),
    defaultValues: { name: user.name, phone: user.phone || '' },
  })
  const onSubmit = handleSubmit(async (v) => {
    setTop('')
    try {
      const next = await authApi.updateProfile({ name: v.name.trim(), phone: normalizePhone(v.phone) })
      updateUser({ ...user, ...next })
      reset({ name: next.name, phone: next.phone })
      toast.success('Profil diperbarui', 'Nama dan nomor WhatsApp tersimpan.')
    } catch (x) {
      const a = toAppError(x)
      if (a.fields) Object.entries(a.fields).forEach(([k, message]) => setError(k, { message }))
      else setTop(a.message)
    }
  })
  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5" aria-label="Data diri">
      <FormAlert>{top}</FormAlert>
      <TextField label="Nama lengkap" required autoComplete="name" error={errors.name?.message} {...register('name')} />
      <TextField
        label="Nomor WhatsApp"
        required
        type="tel"
        inputMode="tel"
        autoComplete="tel"
        hint="Dipakai untuk cek tiket (4 digit terakhir)."
        error={errors.phone?.message}
        {...register('phone')}
      />
      <TextField
        label="Email"
        value={user.email}
        readOnly
        hint="Email tidak bisa diubah di sini karena dipakai untuk verifikasi akun."
        inputClass="bg-beige"
      />
      <Button type="submit" loading={isSubmitting} disabled={!isDirty}>
        Simpan perubahan
      </Button>
    </form>
  )
}

function PasswordForm() {
  const toast = useToast()
  const [top, setTop] = useState('')
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(passwordChangeSchema),
    defaultValues: { current_password: '', new_password: '', confirm: '' },
  })
  const onSubmit = handleSubmit(async (v) => {
    setTop('')
    try {
      await authApi.changePassword({ current_password: v.current_password, new_password: v.new_password })
      reset()
      toast.success('Kata sandi diganti', 'Pakai kata sandi baru saat masuk berikutnya.')
    } catch (x) {
      const a = toAppError(x)
      if (a.fields) Object.entries(a.fields).forEach(([k, message]) => setError(k, { message }))
      else setTop(a.message)
    }
  })
  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5" aria-label="Ganti kata sandi">
      <FormAlert>{top}</FormAlert>
      <PasswordField
        label="Kata sandi saat ini *"
        error={errors.current_password?.message}
        {...register('current_password')}
      />
      <PasswordField
        label="Kata sandi baru *"
        autoComplete="new-password"
        hint="Minimal 8 karakter."
        error={errors.new_password?.message}
        {...register('new_password')}
      />
      <PasswordField
        label="Ulangi kata sandi baru *"
        autoComplete="new-password"
        error={errors.confirm?.message}
        {...register('confirm')}
      />
      <Button type="submit" variant="ink" loading={isSubmitting}>
        Ganti kata sandi
      </Button>
    </form>
  )
}

export default function Profil() {
  useDocTitle('Edit profil')
  return (
    <div className="container-page py-10 pb-20 md:py-14">
      <Link to="/tiket-saya" className="label-caps text-xs underline underline-offset-4">
        ← Tiket saya
      </Link>
      <h1 className="mt-3 text-[56px] leading-[.95] sm:text-[88px]">Edit profil</h1>
      <p className="mt-3 max-w-md">Perbarui nama dan nomor WhatsApp. Data ini terisi otomatis di form reservasi.</p>
      <div className="mt-10 grid gap-8 lg:grid-cols-2 [&>*]:min-w-0">
        <section aria-label="Data diri" className="border-2 border-ink bg-card p-6 shadow-card">
          <h2 className="mb-5 text-3xl">Data diri</h2>
          <DataForm />
        </section>
        <section aria-label="Kata sandi" className="border-2 border-ink bg-card p-6 shadow-card">
          <h2 className="mb-5 text-3xl">Kata sandi</h2>
          <PasswordForm />
        </section>
      </div>
    </div>
  )
}
