// Login, register (with email code), forgot and reset in one place. Used by /dashboard/login and /admin/login.
import { Toast } from '../ui/Toast.jsx';
import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../../api/client.js';
import { useAction } from '../../lib/hooks.js';
import { AuthLayout } from '../layout/AuthLayout.jsx';
import { Alert, Button, Input, PasswordInput } from '../ui/index.js';

const link = 'text-tx underline underline-offset-2 hover:text-acc-t cursor-pointer';

export function AuthFlow({ realm, auth, home }) {
  const isAdmin = realm === 'admin';
  const prefix = isAdmin ? '/api/admin/auth' : '/api/auth';
  const { account, login, verifyRegistration } = auth.useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  const [params, setParams] = useSearchParams();
  const view = ['register', 'forgot', 'reset'].includes(params.get('view')) && (!isAdmin || params.get('view') !== 'register') ? params.get('view') : 'login';
  const go = (v) => setParams(v === 'login' ? {} : { view: v });
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState(1); // register: 1 = details, 2 = code
  const [done, setDone] = useState('');
  const [wait, setWait] = useState(0);

  useEffect(() => { if (account) nav(loc.state?.from?.startsWith(home) ? loc.state.from : home, { replace: true }); }, [account, nav, home, loc.state]);
  useEffect(() => { if (wait > 0) { const t = setTimeout(() => setWait(wait - 1), 1000); return () => clearTimeout(t); } }, [wait]);
  useEffect(() => { setStep(1); setCode(''); }, [view]);

  const doLogin = useAction(async () => { await login(email, password); });
  const doRegister = useAction(async () => { await api.post(`${prefix}/register`, { email, password, language: 'en' }); setStep(2); setWait(60); });
  const doVerify = useAction(async () => { await verifyRegistration(email, code); });
  const doResend = useAction(async () => { await api.post(`${prefix}/register/resend`, { email }); setWait(60); });
  const doForgot = useAction(async () => { await api.post(`${prefix}/forgot`, { email }); setDone(''); go('reset'); });
  const doReset = useAction(async () => { await api.post(`${prefix}/reset`, { email, code, password }); setDone('Password changed. Sign in with the new password.'); setPassword(''); setCode(''); go('login'); });
  const submit = (action) => (e) => { e.preventDefault(); action.run(); };
  const emailField = <Input label="Email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />;
  const who = isAdmin ? 'Admin' : 'Autorado';

  if (view === 'register') {
    return step === 1 ? (
      <AuthLayout title="Create your account" subtitle="7 days free. We send a 6-digit code to your email." footer={<>Already have an account? <button className={link} onClick={() => go('login')}>Sign in</button></>}>
        <form className="grid gap-4" onSubmit={submit(doRegister)}>
          {emailField}
          <PasswordInput label="Password" hint="At least 8 characters" autoComplete="new-password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} />
          <Toast tone="error">{doRegister.error}</Toast>
          <Button variant="primary" block loading={doRegister.loading}>Send code</Button>
        </form>
      </AuthLayout>
    ) : (
      <AuthLayout title="Check your email" subtitle={`We sent a 6-digit code to ${email}.`} footer={<button className={link} onClick={() => setStep(1)}>Use another email</button>}>
        <form className="grid gap-4" onSubmit={submit(doVerify)}>
          <Input label="Code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
          <Toast tone="error">{doVerify.error || doResend.error}</Toast>
          <Button variant="primary" block loading={doVerify.loading} disabled={code.length !== 6}>Verify and continue</Button>
          <Button type="button" variant="ghost" block disabled={wait > 0} loading={doResend.loading} onClick={() => doResend.run()}>{wait > 0 ? `Send again in ${wait}s` : 'Send the code again'}</Button>
        </form>
      </AuthLayout>
    );
  }
  if (view === 'forgot') {
    return (
      <AuthLayout title="Forgot password" subtitle="We email you a 6-digit code." footer={<button className={link} onClick={() => go('login')}>Back to sign in</button>}>
        <form className="grid gap-4" onSubmit={submit(doForgot)}>
          {emailField}
          <Toast tone="error">{doForgot.error}</Toast>
          <Button variant="primary" block loading={doForgot.loading}>Send code</Button>
          <button type="button" className={`${link} text-sm`} onClick={() => go('reset')}>I already have a code</button>
        </form>
      </AuthLayout>
    );
  }
  if (view === 'reset') {
    return (
      <AuthLayout title="Set a new password" subtitle="Enter the code from the email." footer={<button className={link} onClick={() => go('login')}>Back to sign in</button>}>
        <form className="grid gap-4" onSubmit={submit(doReset)}>
          {emailField}
          <Input label="Code" inputMode="numeric" maxLength={6} required value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
          <PasswordInput label="New password" hint="At least 8 characters" autoComplete="new-password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} />
          <Toast tone="error">{doReset.error}</Toast>
          <Button variant="primary" block loading={doReset.loading}>Change password</Button>
        </form>
      </AuthLayout>
    );
  }
  return (
    <AuthLayout title={`${who} sign in`} footer={!isAdmin && <>New here? <button className={link} onClick={() => go('register')}>Create an account</button></>}>
      <form className="grid gap-4" onSubmit={submit(doLogin)}>
        <Toast tone="ok">{done}</Toast>
        {emailField}
        <PasswordInput label="Password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        <Toast tone="error">{doLogin.error}</Toast>
        <Button variant="primary" block loading={doLogin.loading}>Sign in</Button>
        <button type="button" className={`${link} text-sm`} onClick={() => go('forgot')}>Forgot password?</button>
      </form>
      {isAdmin && <Link to="/" className="text-center text-sm text-mut">Back to the site</Link>}
    </AuthLayout>
  );
}
