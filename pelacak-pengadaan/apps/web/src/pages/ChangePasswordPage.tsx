import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import type { Me } from '@pelacak/shared';
import { api, ApiFailure } from '../lib/api.ts';
import { useSetMe } from '../lib/session.ts';
import { Button, Field, useToast } from '../ui/index.ts';
import './AuthPage.css';

export function ChangePasswordPage({ me }: { me: Me }) {
  const navigate = useNavigate();
  const setMe = useSetMe();
  const toast = useToast();
  const [currentPassword, setCurrent] = useState('');
  const [newPassword, setNew] = useState('');
  const [repeat, setRepeat] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    if (newPassword !== repeat) {
      setFields({ repeat: 'Isinya harus sama dengan password baru.' });
      return;
    }
    setBusy(true);
    setFields({});
    try {
      const result = await api<Me>('/auth/password', {
        method: 'POST',
        body: { currentPassword, newPassword },
      });
      setMe(result);
      toast('Password diganti. Sesi di perangkat lain sudah dikeluarkan.');
      navigate('/', { replace: true });
    } catch (err) {
      if (err instanceof ApiFailure) {
        setError(err.body.fields ? null : err.message);
        setFields(err.body.fields ?? {});
      } else setError('Terjadi kesalahan. Coba lagi.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={me.mustChangePassword ? 'auth-page' : undefined}>
      <div className="auth-card" style={me.mustChangePassword ? undefined : { margin: '0 auto' }}>
        <h1 className="auth-title">Ganti password</h1>
        <p className="auth-text">
          {me.mustChangePassword
            ? `Halo ${me.name}. Ganti password awal Anda sebelum mulai memakai aplikasi.`
            : 'Setelah diganti, sesi di perangkat lain akan dikeluarkan.'}
        </p>
        <form className="auth-form" onSubmit={submit} noValidate>
          {error && (
            <p className="notice notice-error" role="alert">
              {error}
            </p>
          )}
          <Field
            label="Password sekarang"
            type="password"
            autoComplete="current-password"
            value={currentPassword}
            onChange={(e) => setCurrent(e.target.value)}
            error={fields.currentPassword}
            required
            autoFocus
          />
          <Field
            label="Password baru"
            type="password"
            autoComplete="new-password"
            value={newPassword}
            onChange={(e) => setNew(e.target.value)}
            error={fields.newPassword}
            required
          />
          <Field
            label="Ulangi password baru"
            type="password"
            autoComplete="new-password"
            value={repeat}
            onChange={(e) => setRepeat(e.target.value)}
            error={fields.repeat}
            required
          />
          <Button type="submit" variant="primary" block disabled={busy}>
            {busy ? 'Menyimpan…' : 'Simpan password'}
          </Button>
        </form>
      </div>
    </div>
  );
}
