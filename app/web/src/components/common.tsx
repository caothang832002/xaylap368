// Thành phần dùng chung: tải dữ liệu, thông báo, nhãn trạng thái, cảnh báo pháp lý.
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { api, ApiError } from '../api';
import { label } from '../format';
import { Button, Notice, Skeleton, StatusBadge, type ButtonVariant, type Tone } from './ui';

// GD-3 (docs/60): ô có nhãn của các màn hình cũ nay là thành phần Field của bộ thành phần chung.
export { Field } from './ui';

export interface Loaded<T> {
  data: T | null;
  error: string | null;
  loading: boolean;
  reload: () => void;
}

/** Tải dữ liệu từ hàm `load`; tải lại khi `deps` đổi hoặc khi gọi reload(). */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[]): Loaded<T> {
  const [state, setState] = useState<{ data: T | null; error: string | null; loading: boolean }>({ data: null, error: null, loading: true });
  const [version, setVersion] = useState(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(load, deps);
  useEffect(() => {
    let cancelled = false;
    setState((s) => ({ ...s, loading: true, error: null }));
    run()
      .then((data) => !cancelled && setState({ data, error: null, loading: false }))
      .catch((e: unknown) => !cancelled && setState({ data: null, error: errorText(e), loading: false }));
    return () => {
      cancelled = true;
    };
  }, [run, version]);
  return { ...state, reload: () => setVersion((v) => v + 1) };
}

export function errorText(e: unknown): string {
  if (e instanceof ApiError || e instanceof Error) return e.message;
  return 'Lỗi không xác định.';
}

export function Status<T>({ state, children }: { state: Loaded<T>; children: (data: T) => ReactNode }) {
  // GD-2 (docs/60): khung tải thay cho dòng chữ; lỗi hiện trong khung thông báo đỏ (role="alert").
  if (state.loading && !state.data) return <Skeleton quiet />;
  if (state.error) return <Notice tone="loi">{state.error}</Notice>;
  if (!state.data) return null;
  return <>{children(state.data)}</>;
}

export function Badge({ code, tone }: { code: string | null | undefined; tone?: 'ok' | 'warn' | 'bad' | 'muted' }) {
  const auto =
    tone ??
    (code === 'HIEU_LUC' || code === 'DAT' || code === 'DA_XAC_NHAN' || code === 'DA_DUYET' || code === 'DA_CHO_THI_CONG_LAI' || code === 'DA_KY'
      ? 'ok'
      : code === 'HUY' || code === 'KHONG_DAT' || code === 'CHAN' || code === 'HET_HAN' || code === 'TU_CHOI' || code === 'DUNG_THI_CONG' || code === 'DANG_DUNG'
        ? 'bad'
        : code === 'CANH_BAO' || code === 'CHO_KY' || code === 'CHO_DUYET' || code === 'CHO_XAC_NHAN' || code === 'DANG_XEM_XET' || code === 'CHUA_XAC_DINH' || code === 'DAT_CO_DIEU_KIEN'
          ? 'warn'
          : 'muted');
  // GD-2 (docs/60 mục 2): nhãn trạng thái của bộ thành phần chung — xanh lá, vàng, đỏ, xám.
  const tones: Record<typeof auto, Tone> = { ok: 'dat', warn: 'cho', bad: 'loi', muted: 'nhap' };
  return <StatusBadge tone={tones[auto]}>{label(code)}</StatusBadge>;
}

export interface CheckView {
  ruleCode: string;
  outcome: string;
  message: string;
}

/** Danh sách kết quả kiểm tra pháp lý: chỉ hiện cảnh báo, cần duyệt, chặn. */
export function Warnings({ checks }: { checks: CheckView[] | string[] | undefined }) {
  const items = (checks ?? [])
    .map((c) => (typeof c === 'string' ? { ruleCode: '', outcome: 'CANH_BAO', message: c } : c))
    .filter((c) => c.outcome !== 'DAT' && c.outcome !== 'KHONG_AP_DUNG');
  if (items.length === 0) return null;
  return (
    <ul className="ui-canh-bao">
      {items.map((c, i) => (
        <li key={i}>
          <Badge code={c.outcome} /> {c.ruleCode && <strong>{c.ruleCode}: </strong>}
          {c.message}
        </li>
      ))}
    </ul>
  );
}

/** Nút gọi một thao tác, tự báo lỗi và gọi `onDone` khi xong. GD-3: dùng Nút của bộ thành phần chung (chính, phụ, nguy hiểm, chỉ chữ). */
export function ActionButton({
  children,
  action,
  onDone,
  confirm,
  variant = 'chinh',
  small,
}: {
  children: ReactNode;
  action: () => Promise<unknown>;
  onDone?: (result: unknown) => void;
  confirm?: string;
  variant?: ButtonVariant;
  small?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="ui-hanh-dong">
      <Button
        variant={variant}
        small={small}
        disabled={busy}
        onClick={async () => {
          if (confirm && !window.confirm(confirm)) return;
          setBusy(true);
          setError(null);
          try {
            const result = await action();
            onDone?.(result);
          } catch (e) {
            setError(errorText(e));
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? 'Đang xử lý…' : children}
      </Button>
      {error && (
        <span className="ui-chu-loi" role="alert">
          {' '}
          {error}
        </span>
      )}
    </span>
  );
}

/** Phần trả về của GET /toi mà giao diện cần để ẩn, hiện nút lập mới. */
export interface Me {
  vaiTro?: { vaiTro: string; duAnId: string | null; quyen: string[] }[];
  quyenCapRieng?: { projectId: string; permission: string }[];
  /** M8-2: tài khoản ngoài (tư vấn giám sát, chủ đầu tư, thầu phụ) — menu chỉ hiện phần việc mở cho vai trò của họ. */
  taiKhoanNgoai?: boolean;
}

/**
 * Người dùng có quyền `permission` không: `projectId` là mã dự án, `null` (quyền toàn công ty) hoặc 'BAT_KY'
 * (có ở ít nhất một dự án). Chỉ để ẩn bớt form cho gọn; máy chủ vẫn là nơi quyết định (docs/40 mục 5).
 */
export function canDo(me: Me, permission: string, projectId: string | null | 'BAT_KY'): boolean {
  const roles = (me.vaiTro ?? []).filter((r) => r.quyen.includes(permission));
  const grants = (me.quyenCapRieng ?? []).filter((g) => g.permission === permission);
  if (projectId === null) return roles.some((r) => r.duAnId === null);
  if (projectId === 'BAT_KY') return roles.length > 0 || grants.length > 0;
  return roles.some((r) => r.duAnId === null || r.duAnId === projectId) || grants.some((g) => g.projectId === projectId);
}

/** Chưa tải được thông tin người dùng thì cứ hiện form; máy chủ sẽ từ chối nếu thiếu quyền. */
export function usePermission(permission: string, projectId: string | null | 'BAT_KY'): boolean {
  const me = useLoad(() => api.get<Me>('/toi'), []);
  return me.data ? canDo(me.data, permission, projectId) : true;
}
