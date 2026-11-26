import { useEffect, useState } from 'react';
import { api, fetchHealth, getToken, setToken, setUnauthorizedHandler } from './api';
import { BoqImportPage } from './pages/BoqImportPage';
import { ContractPage } from './pages/ContractPage';
import { GuaranteeBookPage } from './pages/GuaranteeBookPage';
import { LoginPage } from './pages/LoginPage';
import { ProjectDetailPage, ProjectsPage } from './pages/ProjectsPage';
import { RemindersPage } from './pages/RemindersPage';
import { href, useRoute } from './router';

type ServerState = { kind: 'dang-kiem-tra' } | { kind: 'ok' } | { kind: 'loi'; message: string };

/** Dòng trạng thái kết nối máy chủ (chân trang). */
export function ServerStatus({ loadHealth = fetchHealth }: { loadHealth?: typeof fetchHealth }) {
  const [server, setServer] = useState<ServerState>({ kind: 'dang-kiem-tra' });
  useEffect(() => {
    let cancelled = false;
    loadHealth()
      .then(() => !cancelled && setServer({ kind: 'ok' }))
      .catch((error: unknown) => {
        if (cancelled) return;
        setServer({ kind: 'loi', message: error instanceof Error ? error.message : 'Lỗi không xác định.' });
      });
    return () => {
      cancelled = true;
    };
  }, [loadHealth]);
  return (
    <p role="status" className="muted small">
      {server.kind === 'dang-kiem-tra' && 'Đang kiểm tra kết nối máy chủ…'}
      {server.kind === 'ok' && 'Máy chủ và cơ sở dữ liệu: hoạt động bình thường.'}
      {server.kind === 'loi' && `Không kết nối được máy chủ: ${server.message}`}
    </p>
  );
}

export function App({ loadHealth = fetchHealth }: { loadHealth?: typeof fetchHealth }) {
  const [loggedIn, setLoggedIn] = useState(() => getToken() !== null);
  const [me, setMe] = useState<{ hoTen: string } | null>(null);
  const route = useRoute();

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setToken(null);
      setLoggedIn(false);
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  useEffect(() => {
    if (!loggedIn) return;
    api
      .get<{ hoTen: string }>('/toi')
      .then(setMe)
      .catch(() => setMe(null));
  }, [loggedIn]);

  if (!loggedIn) {
    return (
      <>
        <LoginPage onLoggedIn={() => setLoggedIn(true)} />
        <footer className="khung">
          <ServerStatus loadHealth={loadHealth} />
        </footer>
      </>
    );
  }

  return (
    <>
      <header className="topbar">
        <a className="brand" href={href('du-an')}>
          Xây lắp 368
        </a>
        <nav aria-label="Chức năng chính">
          <a href={href('du-an')} className={route.page === 'du-an' || route.page === 'chi-tiet-du-an' ? 'active' : undefined}>
            Dự án
          </a>
          <a href={href('bao-lanh')} className={route.page === 'bao-lanh' ? 'active' : undefined}>
            Sổ bảo lãnh
          </a>
          <a href={href('nhac-han')} className={route.page === 'nhac-han' ? 'active' : undefined}>
            Nhắc hạn
          </a>
        </nav>
        <span className="user">
          {me?.hoTen}{' '}
          <button
            type="button"
            className="secondary"
            onClick={() => {
              setToken(null);
              setLoggedIn(false);
            }}
          >
            Đăng xuất
          </button>
        </span>
      </header>
      <main className="khung">
        {route.page === 'du-an' && <ProjectsPage />}
        {route.page === 'chi-tiet-du-an' && <ProjectDetailPage id={route.id} />}
        {route.page === 'hop-dong' && <ContractPage id={route.id} tab={route.tab} />}
        {route.page === 'nhap-boq' && <BoqImportPage id={route.id} />}
        {route.page === 'bao-lanh' && <GuaranteeBookPage />}
        {route.page === 'nhac-han' && <RemindersPage />}
      </main>
      <footer className="khung">
        <ServerStatus loadHealth={loadHealth} />
      </footer>
    </>
  );
}
