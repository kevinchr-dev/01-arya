import { useState, type FormEvent } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router';
import type { Me, PublicConfig } from '@pelacak/shared';
import { api, ApiFailure } from '../lib/api.ts';
import { useSetMe } from '../lib/session.ts';
import { EnvBadge } from '../ui/AppShell.tsx';
import { Button, Field } from '../ui/index.ts';
import './AuthPage.css';

/** Hanya alamat di dalam aplikasi, supaya ?next= tidak bisa dipakai untuk mengarahkan ke situs lain. */
function safeNext(value: string | null): string {
  return value && value.startsWith('/') && !value.startsWith('//') ? value : '/';
}

export function LoginPage({ config, me }: { config: PublicConfig; me: Me | null }) {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const setMe = useSetMe();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const next = safeNext(params.get('next'));

  if (me) return <Navigate to={me.mustChangePassword ? '/ganti-password' : next} replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    setFields({});
    try {
      const result = await api<Me>('/auth/login', { method: 'POST', body: { username, password } });
      setMe(result);
      navigate(result.mustChangePassword ? '/ganti-password' : next, { replace: true });
    } catch (err) {
      if (err instanceof ApiFailure) {
        setError(err.body.fields ? null : err.message);
        setFields(err.body.fields ?? {});
      } else setError('Terjadi kesalahan. Coba lagi.');
      setPassword('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="auth-page">
      <div className="auth-card">
        <div className="auth-brand">
          <EnvBadge appEnv={config.appEnv} />
          <span className="auth-app">{config.appName}</span>
        </div>
        <h1 className="auth-title">Masuk</h1>
        <form className="auth-form" onSubmit={submit} noValidate>
          {error && (
            <p className="notice notice-error" role="alert">
              {error}
            </p>
          )}
          <Field
            label="Username"
            name="username"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            error={fields.username}
            required
            autoFocus
          />
          <Field
            label="Password"
            name="password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            error={fields.password}
            required
          />
          <Button type="submit" variant="primary" block disabled={busy}>
            {busy ? 'Memeriksa…' : 'Masuk'}
          </Button>
        </form>
        <p className="auth-text">Lupa password? Hubungi admin aplikasi.</p>
      </div>
    </main>
  );
}
