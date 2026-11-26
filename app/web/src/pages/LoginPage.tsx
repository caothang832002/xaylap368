// GD-1 (docs/60 mục 4): trang đăng nhập — nửa trái hình minh họa công trình cầu đường (tự vẽ), nửa phải khung đăng nhập có
// biểu trưng; trên điện thoại chỉ còn khung đăng nhập. Chế độ thử thì ghi rõ "Bản chạy thử — dữ liệu giả".
import { useState, type ReactNode } from 'react';
import { api, setToken } from '../api';
import { BRAND, isTrialMode } from '../brand';
import { errorText } from '../components/common';
import { Button, Notice, TextInput } from '../components/ui';
import { BrandLockup } from '../layout/Brand';
import { LoginIllustration } from './LoginIllustration';

export function LoginPage({ onLoggedIn, footer, trial = isTrialMode() }: { onLoggedIn: () => void; footer?: ReactNode; trial?: boolean }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  return (
    <div className="dang-nhap">
      <div className="dang-nhap-hinh">
        <LoginIllustration />
        <div className="dang-nhap-khau-hieu">
          <p>Một nơi cho hợp đồng, nhật ký, nghiệm thu và thanh toán của công trình.</p>
          <p>Ghi tại công trường, số liệu về văn phòng trong ngày.</p>
        </div>
      </div>
      <main className="dang-nhap-khung">
        <BrandLockup />
        <h1>
          {BRAND.name} — {BRAND.product}
        </h1>
        {trial && <p className="dang-nhap-ban-thu">Bản chạy thử — dữ liệu giả</p>}
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError(null);
            try {
              const res = await api.post<{ token: string }>('/dang-nhap', { tenDangNhap: username, matKhau: password });
              setToken(res.token);
              onLoggedIn();
            } catch (err) {
              setError(errorText(err));
            } finally {
              setBusy(false);
            }
          }}
        >
          <h2>Đăng nhập</h2>
          <TextInput label="Tên đăng nhập" autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} required />
          <TextInput label="Mật khẩu" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          {error && <Notice tone="loi">{error}</Notice>}
          <Button type="submit" disabled={busy}>
            {busy ? 'Đang đăng nhập…' : 'Đăng nhập'}
          </Button>
        </form>
        {footer && <div className="dang-nhap-chan">{footer}</div>}
      </main>
    </div>
  );
}
