import { useEffect, useState } from 'react';
import { api, fetchHealth, getToken, setToken, setUnauthorizedHandler } from './api';
import { AcceptanceDetailPage } from './pages/AcceptanceDetailPage';
import { AcceptanceCreatePage, AcceptanceEditPage } from './pages/AcceptanceEditPage';
import { AcceptanceProjectPage } from './pages/AcceptanceProjectPage';
import { BoqImportPage } from './pages/BoqImportPage';
import { ContractPage } from './pages/ContractPage';
import { clearCachedLists } from './diary/cache';
import { DiaryDetailPage } from './pages/DiaryDetailPage';
import { DiaryCorrectionPage, DiaryEditPage } from './pages/DiaryEditPage';
import { DiaryProjectPage } from './pages/DiaryProjectPage';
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
          <a href={href('du-an')} className={['du-an', 'chi-tiet-du-an', 'nhat-ky-du-an', 'lap-nhat-ky', 'nhat-ky', 'dinh-chinh-nhat-ky', 'nghiem-thu-du-an', 'lap-nghiem-thu', 'nghiem-thu', 'sua-nghiem-thu'].includes(route.page) ? 'active' : undefined}>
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
              // Danh mục lưu trong máy để dùng khi mất mạng: xóa khi đăng xuất. Nháp nhật ký chưa gửi thì giữ lại cho người lập.
              clearCachedLists();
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
        {route.page === 'nhat-ky-du-an' && <DiaryProjectPage projectId={route.id} tab={route.tab} />}
        {route.page === 'lap-nhat-ky' && <DiaryEditPage projectId={route.id} syncKey={route.key} />}
        {route.page === 'nhat-ky' && <DiaryDetailPage id={route.id} />}
        {route.page === 'dinh-chinh-nhat-ky' && <DiaryCorrectionPage id={route.id} />}
        {route.page === 'nghiem-thu-du-an' && <AcceptanceProjectPage projectId={route.id} tab={route.tab} />}
        {route.page === 'lap-nghiem-thu' && <AcceptanceCreatePage projectId={route.id} requestId={route.requestId} />}
        {route.page === 'nghiem-thu' && <AcceptanceDetailPage id={route.id} />}
        {route.page === 'sua-nghiem-thu' && <AcceptanceEditPage id={route.id} />}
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
