// Thành phần dùng chung: tải dữ liệu, thông báo, nhãn trạng thái, cảnh báo pháp lý.
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { ApiError } from '../api';
import { label } from '../format';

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
  if (state.loading && !state.data) return <p className="muted">Đang tải…</p>;
  if (state.error) return <p className="error" role="alert">{state.error}</p>;
  if (!state.data) return null;
  return <>{children(state.data)}</>;
}

export function Badge({ code, tone }: { code: string | null | undefined; tone?: 'ok' | 'warn' | 'bad' | 'muted' }) {
  const auto =
    tone ??
    (code === 'HIEU_LUC' || code === 'DAT' || code === 'DA_XAC_NHAN' || code === 'DA_DUYET'
      ? 'ok'
      : code === 'HUY' || code === 'KHONG_DAT' || code === 'CHAN' || code === 'HET_HAN' || code === 'TU_CHOI'
        ? 'bad'
        : code === 'CANH_BAO' || code === 'CHO_KY' || code === 'CHO_DUYET' || code === 'DANG_XEM_XET' || code === 'CHUA_XAC_DINH'
          ? 'warn'
          : 'muted');
  return <span className={`badge badge-${auto}`}>{label(code)}</span>;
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
    <ul className="warnings">
      {items.map((c, i) => (
        <li key={i}>
          <Badge code={c.outcome} /> {c.ruleCode && <strong>{c.ruleCode}: </strong>}
          {c.message}
        </li>
      ))}
    </ul>
  );
}

/** Nút gọi một thao tác, tự báo lỗi và gọi `onDone` khi xong. */
export function ActionButton({
  children,
  action,
  onDone,
  confirm,
  className,
}: {
  children: ReactNode;
  action: () => Promise<unknown>;
  onDone?: (result: unknown) => void;
  confirm?: string;
  className?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="action">
      <button
        type="button"
        className={className}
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
      </button>
      {error && (
        <span className="error" role="alert">
          {' '}
          {error}
        </span>
      )}
    </span>
  );
}

export function Field({ label: text, children }: { label: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{text}</span>
      {children}
    </label>
  );
}
