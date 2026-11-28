import { useEffect, useState, type FormEvent } from 'react';
import { BrandIcon } from './icons.js';
import { login } from '../sync/engine.js';
import { useSyncStatus } from '../sync/status.js';

export function AuthGate() {
  const status = useSyncStatus((s) => s.status);
  const message = useSyncStatus((s) => s.message);
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true); setError('');
    try { await login(username, password); }
    catch (reason) { setError(reason instanceof Error ? reason.message : '登录失败'); }
    finally { setBusy(false); }
  };

  if (status === 'loading') {
    return <div className="auth-gate"><div className="auth-loading"><BrandIcon size={32} /><span>正在恢复本地账本…</span></div></div>;
  }
  return (
    <div className="auth-gate">
      <form className="auth-card" onSubmit={submit}>
        <div className="auth-brand"><span className="brand-logo"><BrandIcon size={25} /></span><div><h1>口袋记账</h1><p>你的私人云端账本</p></div></div>
        <div className="auth-copy"><h2>欢迎回来</h2><p>登录后可同步多设备数据。登录过此设备时，断网也能继续记账。</p></div>
        <label className="auth-field"><span>用户名</span><input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" required /></label>
        <label className="auth-field"><span>密码</span><input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required autoFocus /></label>
        {(error || message) && <p className="auth-error" role="alert">{error || message}</p>}
        <button className="btn primary auth-submit" disabled={busy || !username || !password}>{busy ? '正在登录…' : '登录并同步'}</button>
        <small className="auth-note">仅限管理员账号，公开注册已关闭</small>
      </form>
    </div>
  );
}
