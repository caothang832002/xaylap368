// VC-4b (docs/74; API VC-4 ở app/server/src/auth/two-factor.controller.ts): màn hình xác thực hai lớp.
// - Bước nhập mã của trang Đăng nhập (mã ứng dụng, mã email, mã khôi phục).
// - Thẻ "Xác thực hai lớp" ở trang Tài khoản của tôi: cài TOTP có mã QR (kèm khóa để gõ tay), cài email, hiện 10 mã khôi phục một lần,
//   tắt, tạo lại mã khôi phục.
// - Trang cài bắt buộc: đăng nhập trả `canCaiHaiLop` thì đưa thẳng vào đây (mã thông báo tạm chỉ gọi được các đường cài hai lớp).
// - Quản trị → Xác thực hai lớp: cấu hình bắt buộc, danh sách ai đã bật, nút Đặt lại.
// - VC-4c (docs/74 mục VC-4c): ô "Ghi nhớ máy này" ở bước nhập mã, danh sách máy đã ghi nhớ ở Tài khoản của tôi, cột và nút xóa máy
//   ở Quản trị, ô số ngày ghi nhớ trong cấu hình.
// Quyền và điều kiện bắt buộc do máy chủ kiểm; giao diện chỉ hiển thị.
import { useState, type FormEvent } from 'react';
import { api } from '../api';
import { BRAND } from '../brand';
import { ActionButton, errorText, Status, useLoad } from '../components/common';
import { Button, Card, CheckInput, DataTable, FormActions, Notice, QrCode, StatusBadge, TextInput, type Column } from '../components/ui';
import { formatDateTime } from '../admin/model';
import {
  challengeHint,
  devicesSummary,
  isRecoveryCodeInput,
  METHOD_LABELS,
  REMEMBER_DAYS_MAX,
  rememberLabel,
  setDeviceToken,
  type LoginVerified,
  type TrustedDeviceRow,
  normalizeCode,
  overviewSummary,
  recoveryCodesText,
  statusText,
  type LoginChallenge,
  type SetupConfirmed,
  type SetupStart,
  type TwoFactorConfigView,
  type TwoFactorMethod,
  type TwoFactorStatus,
  type TwoFactorUserRow,
} from './two-factor-model';

// ------------------------------------------------------------ Bước nhập mã khi đăng nhập

export function TwoFactorLoginStep({
  challenge,
  username,
  onDone,
  onCancel,
}: {
  challenge: LoginChallenge;
  /** VC-4c: tên đăng nhập để cất thẻ máy riêng cho người này. */
  username?: string;
  onDone: (token: string, recoveryLeft?: number) => void;
  onCancel: () => void;
}) {
  const [code, setCode] = useState('');
  const [remember, setRemember] = useState(false);
  const rememberDays = challenge.soNgayGhiNhoMay ?? 0;
  // VC-4c: không hiện ô ghi nhớ khi nhập mã khôi phục (máy chủ cũng không ghi nhớ trong trường hợp đó).
  const canRemember = rememberDays > 0 && !isRecoveryCodeInput(code);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api.post<LoginVerified>('/dang-nhap/hai-lop', { maThuThach: challenge.maThuThach, ma: normalizeCode(code), ...(canRemember && remember ? { ghiNhoMay: true } : {}) });
      if (res.theMay && username) setDeviceToken(username, res.theMay);
      onDone(res.token, res.soMaKhoiPhucConLai);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit}>
      <h2>Xác thực hai lớp</h2>
      <p>{challengeHint(challenge)}</p>
      <TextInput
        label="Mã xác thực"
        autoComplete="one-time-code"
        inputMode={challenge.phuongThuc === 'TOTP' || challenge.daGuiEmail ? 'numeric' : 'text'}
        autoFocus
        value={code}
        onChange={(e) => setCode(e.target.value)}
        hint="Mất điện thoại hoặc không nhận được thư? Nhập một mã khôi phục (dạng ABCD-EFGH); mỗi mã chỉ dùng một lần."
        required
      />
      {canRemember && (
        <CheckInput checked={remember} onChange={(e) => setRemember(e.target.checked)}>
          {rememberLabel(rememberDays)}
        </CheckInput>
      )}
      {canRemember && remember && <p className="ui-chu-phu">Chỉ chọn trên máy, điện thoại riêng của anh/chị. Máy dùng chung thì để trống.</p>}
      {error && <Notice tone="loi">{error}</Notice>}
      <FormActions>
        <Button type="submit" disabled={busy}>
          {busy ? 'Đang kiểm mã…' : 'Xác nhận'}
        </Button>
        <Button type="button" variant="chu" onClick={onCancel}>
          Đăng nhập lại
        </Button>
      </FormActions>
    </form>
  );
}

// ------------------------------------------------------------ Mã khôi phục (hiện một lần)

export function RecoveryCodes({ codes }: { codes: string[] }) {
  const [saved, setSaved] = useState(false);
  return (
    <div className="ui-ma-khoi-phuc">
      <Notice tone="cho" title="Lưu 10 mã khôi phục ngay.">
        Mã chỉ hiện một lần. Khi mất điện thoại hoặc không nhận được thư, nhập một mã thay cho mã xác thực; mỗi mã dùng một lần.
      </Notice>
      <ol aria-label="Mã khôi phục">
        {codes.map((c) => (
          <li key={c}>
            <code>{c}</code>
          </li>
        ))}
      </ol>
      <FormActions>
        <Button
          variant="phu"
          onClick={() => {
            const blob = new Blob([recoveryCodesText(codes, `${BRAND.name} — ${BRAND.product}`)], { type: 'text/plain;charset=utf-8' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = 'ma-khoi-phuc-hai-lop.txt';
            a.click();
            URL.revokeObjectURL(url);
            setSaved(true);
          }}
        >
          Tải về tệp chữ
        </Button>
      </FormActions>
      {saved && <p className="ui-chu-phu">Đã tải tệp. Cất tệp nơi an toàn rồi xóa khỏi thư mục Tải về.</p>}
    </div>
  );
}

// ------------------------------------------------------------ Luồng cài: chọn cách nhận mã → quét QR / nhập email → nhập mã đầu tiên

export function TwoFactorSetup({ emailAllowed, onConfirmed }: { emailAllowed: boolean; onConfirmed: (result: SetupConfirmed) => void }) {
  const [start, setStart] = useState<SetupStart | null>(null);
  const [emailMode, setEmailMode] = useState(false);
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  const begin = (phuongThuc: TwoFactorMethod) =>
    run(async () => {
      const res = await api.post<SetupStart>('/toi/hai-lop/bat-dau', phuongThuc === 'EMAIL' ? { phuongThuc, email: email.trim() } : { phuongThuc });
      setStart(res);
      setCode('');
    });

  if (!start) {
    return (
      <div>
        <p>Chọn cách nhận mã. Ứng dụng sinh mã (Google Authenticator, Microsoft Authenticator…) dùng được cả khi điện thoại không có mạng.</p>
        {emailMode ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void begin('EMAIL');
            }}
          >
            <TextInput label="Email nhận mã" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            <FormActions>
              <Button type="submit" disabled={busy}>
                Gửi mã tới email
              </Button>
              <Button type="button" variant="chu" onClick={() => setEmailMode(false)}>
                Quay lại
              </Button>
            </FormActions>
          </form>
        ) : (
          <FormActions>
            <Button disabled={busy} onClick={() => void begin('TOTP')}>
              Dùng ứng dụng sinh mã
            </Button>
            {emailAllowed && (
              <Button variant="phu" disabled={busy} onClick={() => setEmailMode(true)}>
                Nhận mã qua email
              </Button>
            )}
          </FormActions>
        )}
        {error && <Notice tone="loi">{error}</Notice>}
      </div>
    );
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void run(async () => {
          const body = start.phuongThuc === 'EMAIL' ? { ma: normalizeCode(code), maThuThach: start.maThuThach } : { ma: normalizeCode(code) };
          onConfirmed(await api.post<SetupConfirmed>('/toi/hai-lop/xac-nhan', body));
        });
      }}
    >
      {start.phuongThuc === 'TOTP' ? (
        <div className="ui-cai-hai-lop">
          <QrCode value={start.duongDan} size={180} label="Mã QR để quét bằng ứng dụng sinh mã" />
          <div>
            <p>1. Mở ứng dụng sinh mã, chọn thêm tài khoản, quét mã QR bên cạnh.</p>
            <p>
              Không quét được thì gõ tay khóa này: <code className="ui-khoa-hai-lop">{start.khoaBiMat}</code>
            </p>
            <p>2. Nhập mã 6 số ứng dụng đang hiện.</p>
          </div>
        </div>
      ) : (
        <p>Đã gửi mã 6 số tới {start.guiToi ?? email}. Nhập mã trong thư để bật.</p>
      )}
      <TextInput label="Mã 6 số" autoComplete="one-time-code" inputMode="numeric" required value={code} onChange={(e) => setCode(e.target.value)} />
      {error && <Notice tone="loi">{error}</Notice>}
      <FormActions>
        <Button type="submit" disabled={busy}>
          Bật xác thực hai lớp
        </Button>
        <Button type="button" variant="chu" onClick={() => setStart(null)}>
          Chọn cách khác
        </Button>
      </FormActions>
    </form>
  );
}

// ------------------------------------------------------------ Thẻ ở trang Tài khoản của tôi

export function TwoFactorAccountCard() {
  const [reload, setReload] = useState(0);
  const state = useLoad(() => api.get<TwoFactorStatus>('/toi/hai-lop'), [reload]);
  const [setupOpen, setSetupOpen] = useState(false);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [code, setCode] = useState('');
  const refresh = () => setReload((n) => n + 1);

  return (
    <Card title="Xác thực hai lớp">
      <Status state={state}>
        {(s) => (
          <>
            <p>
              <StatusBadge tone={s.daBat ? 'dat' : s.batBuoc ? 'loi' : 'nhap'}>{s.daBat ? 'Đang bật' : 'Chưa bật'}</StatusBadge> {statusText(s)}
            </p>
            {codes && <RecoveryCodes codes={codes} />}
            {!s.daBat &&
              (setupOpen ? (
                <TwoFactorSetup
                  emailAllowed={s.emailDungDuoc}
                  onConfirmed={(r) => {
                    setCodes(r.maKhoiPhuc);
                    setSetupOpen(false);
                    refresh();
                  }}
                />
              ) : (
                <FormActions>
                  <Button onClick={() => setSetupOpen(true)}>Cài xác thực hai lớp</Button>
                </FormActions>
              ))}
            {s.daBat && (
              <form onSubmit={(e) => e.preventDefault()}>
                <TextInput
                  label={s.phuongThuc === 'EMAIL' ? 'Một mã khôi phục còn lại' : 'Mã 6 số trong ứng dụng (hoặc một mã khôi phục)'}
                  autoComplete="one-time-code"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  hint="Cần nhập mã để tạo lại mã khôi phục hoặc tắt xác thực hai lớp."
                />
                <FormActions>
                  <ActionButton
                    variant="phu"
                    action={() => api.post<{ maKhoiPhuc: string[] }>('/toi/hai-lop/ma-khoi-phuc', { ma: normalizeCode(code) })}
                    onDone={(r) => {
                      setCodes((r as { maKhoiPhuc: string[] }).maKhoiPhuc);
                      setCode('');
                      refresh();
                    }}
                  >
                    Tạo lại mã khôi phục
                  </ActionButton>
                  {!s.batBuoc && (
                    <ActionButton
                      variant="nguy-hiem"
                      confirm="Tắt xác thực hai lớp? Lần đăng nhập sau chỉ cần mật khẩu."
                      action={() => api.post('/toi/hai-lop/tat', { ma: normalizeCode(code) })}
                      onDone={() => {
                        setCodes(null);
                        setCode('');
                        refresh();
                      }}
                    >
                      Tắt xác thực hai lớp
                    </ActionButton>
                  )}
                </FormActions>
                {s.batBuoc && <p className="ui-chu-phu">Tài khoản của anh/chị bắt buộc dùng xác thực hai lớp nên không tắt được. Mất điện thoại thì báo quản trị đặt lại.</p>}
              </form>
            )}
            {(s.daBat || (s.soMayGhiNho ?? 0) > 0) && <TrustedDevicesSection days={s.soNgayGhiNhoMay} reloadKey={reload} onChanged={refresh} />}
          </>
        )}
      </Status>
    </Card>
  );
}

// ------------------------------------------------------------ VC-4c: máy đã ghi nhớ (Tài khoản của tôi)

export function TrustedDevicesSection({ days, reloadKey, onChanged }: { days?: number; reloadKey: number; onChanged: () => void }) {
  const [own, setOwn] = useState(0);
  const devices = useLoad(() => api.get<TrustedDeviceRow[]>('/toi/hai-lop/may'), [reloadKey, own]);
  const changed = () => {
    setOwn((n) => n + 1);
    onChanged();
  };
  const columns: Column<TrustedDeviceRow>[] = [
    { key: 'ten', header: 'Máy', wide: true, render: (r) => (r.conHieuLuc ? r.tenMay : `${r.tenMay} (đã hết hạn)`) },
    { key: 'ghiNho', header: 'Ghi nhớ lúc', render: (r) => formatDateTime(r.ghiNhoLuc) },
    { key: 'dung', header: 'Dùng lần cuối', render: (r) => formatDateTime(r.dungLanCuoi) },
    { key: 'han', header: 'Hết hạn', render: (r) => formatDateTime(r.hetHan) },
    {
      key: 'nut',
      header: '',
      render: (r) => (
        <ActionButton small variant="phu" confirm={`Xóa máy "${r.tenMay}"? Lần đăng nhập sau trên máy đó phải nhập mã.`} action={() => api.delete(`/toi/hai-lop/may/${r.id}`)} onDone={changed}>
          Xóa
        </ActionButton>
      ),
    },
  ];
  return (
    <section aria-label="Máy đã ghi nhớ">
      <h3>Máy đã ghi nhớ</h3>
      <Status state={devices}>
        {(rows) => (
          <>
            <p>{devicesSummary(rows, days)}</p>
            {rows.length > 0 && (
              <>
                <DataTable caption="Máy đã ghi nhớ" columns={columns} rows={rows} rowKey={(r) => r.id} empty={{ title: 'Chưa ghi nhớ máy nào.' }} />
                <FormActions>
                  <ActionButton variant="nguy-hiem" confirm="Quên mọi máy? Lần đăng nhập sau trên mọi máy đều phải nhập mã." action={() => api.post('/toi/hai-lop/may/quen-tat-ca', {})} onDone={changed}>
                    Quên mọi máy
                  </ActionButton>
                </FormActions>
              </>
            )}
            <p className="ui-chu-phu">Đổi mật khẩu, tắt hoặc cài lại xác thực hai lớp, tạo lại mã khôi phục thì mọi máy đều bị quên.</p>
          </>
        )}
      </Status>
    </section>
  );
}

// ------------------------------------------------------------ Trang cài bắt buộc (sau khi đăng nhập trả canCaiHaiLop)

export function TwoFactorRequiredPage({ onFinished, onLogout }: { onFinished: (token: string | null) => void; onLogout: () => void }) {
  const state = useLoad(() => api.get<TwoFactorStatus>('/toi/hai-lop'), []);
  const [done, setDone] = useState<SetupConfirmed | null>(null);
  return (
    <div className="dang-nhap dang-nhap-mot-cot">
      <main className="dang-nhap-khung">
        <h1>Cài xác thực hai lớp</h1>
        <p>Công ty yêu cầu tài khoản của anh/chị dùng xác thực hai lớp. Cài xong mới vào được phần mềm.</p>
        {done ? (
          <>
            <Notice tone="dat">Đã bật xác thực hai lớp. Từ lần đăng nhập sau, nhập mật khẩu rồi nhập mã.</Notice>
            <RecoveryCodes codes={done.maKhoiPhuc} />
            <FormActions>
              <Button onClick={() => onFinished(done.token ?? null)}>Tôi đã lưu mã, vào phần mềm</Button>
            </FormActions>
          </>
        ) : (
          <Status state={state}>{(s) => <TwoFactorSetup emailAllowed={s.emailDungDuoc} onConfirmed={setDone} />}</Status>
        )}
        <FormActions>
          <Button variant="chu" onClick={onLogout}>
            Đăng xuất
          </Button>
        </FormActions>
      </main>
    </div>
  );
}

// ------------------------------------------------------------ Quản trị → Xác thực hai lớp

export function TwoFactorAdminTab({ myId }: { myId?: string | null }) {
  const [reload, setReload] = useState(0);
  const config = useLoad(() => api.get<TwoFactorConfigView>('/cai-dat/hai-lop'), []);
  const users = useLoad(() => api.get<TwoFactorUserRow[]>('/cai-dat/hai-lop/nguoi-dung'), [reload]);
  const columns: Column<TwoFactorUserRow>[] = [
    { key: 'ten', header: 'Người dùng', wide: true, render: (r) => `${r.hoTen} (${r.tenDangNhap})${r.taiKhoanNgoai ? ' — tài khoản ngoài' : ''}` },
    { key: 'batBuoc', header: 'Bắt buộc', render: (r) => (r.batBuoc ? 'Có' : '—') },
    { key: 'daBat', header: 'Trạng thái', render: (r) => <StatusBadge tone={r.daBat ? 'dat' : r.batBuoc ? 'loi' : 'nhap'}>{r.daBat ? 'Đã bật' : 'Chưa bật'}</StatusBadge> },
    { key: 'cach', header: 'Cách nhận mã', render: (r) => (r.phuongThuc ? METHOD_LABELS[r.phuongThuc] : '—') },
    { key: 'luc', header: 'Bật lúc', render: (r) => (r.batLuc ? formatDateTime(r.batLuc) : '—') },
    { key: 'ma', header: 'Mã khôi phục còn', render: (r) => (r.daBat ? String(r.soMaKhoiPhucConLai) : '—') },
    {
      key: 'may',
      header: 'Máy ghi nhớ',
      render: (r) =>
        r.soMayGhiNho ? (
          <>
            {r.soMayGhiNho}{' '}
            <ActionButton
              small
              variant="phu"
              confirm={`Xóa ${r.soMayGhiNho} máy đã ghi nhớ của ${r.hoTen}? Lần đăng nhập sau người này phải nhập mã trên mọi máy.`}
              action={() => api.delete(`/nguoi-dung/${r.id}/hai-lop/may`)}
              onDone={() => setReload((n) => n + 1)}
            >
              Xóa máy
            </ActionButton>
          </>
        ) : (
          '—'
        ),
    },
    {
      key: 'nut',
      header: '',
      render: (r) =>
        r.daBat && r.id !== myId ? (
          <ActionButton
            small
            variant="nguy-hiem"
            confirm={`Đặt lại xác thực hai lớp của ${r.hoTen}? Người này phải cài lại ở lần đăng nhập sau (nếu bắt buộc), hoặc chỉ cần mật khẩu.`}
            action={() => api.post(`/nguoi-dung/${r.id}/hai-lop/dat-lai`, {})}
            onDone={() => setReload((n) => n + 1)}
          >
            Đặt lại
          </ActionButton>
        ) : null,
    },
  ];
  return (
    <>
      <Card title="Cấu hình">
        <Status state={config}>{(c) => <TwoFactorConfigForm initial={c} />}</Status>
      </Card>
      <Card title="Ai đã bật">
        <Status state={users}>
          {(rows) => (
            <>
              <p>{overviewSummary(rows)}</p>
              <DataTable caption="Xác thực hai lớp theo người dùng" columns={columns} rows={rows} rowKey={(r) => r.id} empty={{ title: 'Chưa có người dùng.' }} />
              <Notice tone="tin" passive>
                Đặt lại khi người dùng mất điện thoại hoặc hết mã khôi phục. Không tự đặt lại cho chính mình; nhờ quản trị khác. Mọi lần đặt lại ghi vào nhật ký truy cập.
              </Notice>
            </>
          )}
        </Status>
      </Card>
    </>
  );
}

function TwoFactorConfigForm({ initial }: { initial: TwoFactorConfigView }) {
  const [form, setForm] = useState({
    batBuocQuanTri: initial.batBuocQuanTri,
    batBuocTaiKhoanNgoai: initial.batBuocTaiKhoanNgoai,
    choPhepEmail: initial.choPhepEmail,
    tenHienThi: initial.tenHienThi,
    soNgayGhiNhoMay: String(initial.soNgayGhiNhoMay ?? 30),
  });
  const days = Number(form.soNgayGhiNhoMay);
  const daysValid = form.soNgayGhiNhoMay.trim() !== '' && Number.isInteger(days) && days >= 0 && days <= REMEMBER_DAYS_MAX;
  const [saved, setSaved] = useState(false);
  const set = (patch: Partial<typeof form>) => {
    setSaved(false);
    setForm({ ...form, ...patch });
  };
  return (
    <form onSubmit={(e) => e.preventDefault()}>
      <CheckInput checked={form.batBuocQuanTri} onChange={(e) => set({ batBuocQuanTri: e.target.checked })}>
        Bắt buộc cho quản trị
      </CheckInput>
      <CheckInput checked={form.batBuocTaiKhoanNgoai} onChange={(e) => set({ batBuocTaiKhoanNgoai: e.target.checked })}>
        Bắt buộc cho tài khoản ngoài (chủ đầu tư, tư vấn, thầu phụ, nhà cung cấp)
      </CheckInput>
      <CheckInput checked={form.choPhepEmail} onChange={(e) => set({ choPhepEmail: e.target.checked })}>
        Cho nhận mã qua email
      </CheckInput>
      {form.choPhepEmail && initial.emailSanSang === false && (
        <Notice tone="cho">Máy chủ chưa cấu hình gửi email, nên người dùng chỉ cài được ứng dụng sinh mã cho tới khi người cài máy chủ đặt cấu hình thư.</Notice>
      )}
      <TextInput label="Tên hiện trong ứng dụng sinh mã" required maxLength={60} value={form.tenHienThi} onChange={(e) => set({ tenHienThi: e.target.value })} />
      <TextInput
        label="Số ngày ghi nhớ máy quen"
        type="number"
        min={0}
        max={REMEMBER_DAYS_MAX}
        value={form.soNgayGhiNhoMay}
        onChange={(e) => set({ soNgayGhiNhoMay: e.target.value })}
        error={daysValid ? undefined : `Nhập số nguyên từ 0 đến ${REMEMBER_DAYS_MAX}.`}
        hint="0 = tắt: lần đăng nhập nào cũng phải nhập mã. Rút ngắn số ngày thì máy đã ghi nhớ quá số ngày mới cũng hết hiệu lực."
      />
      <FormActions>
        <ActionButton
          action={() =>
            daysValid
              ? api.put('/cai-dat/hai-lop', { ...form, tenHienThi: form.tenHienThi.trim(), soNgayGhiNhoMay: days })
              : Promise.reject(new Error(`Số ngày ghi nhớ máy phải là số nguyên từ 0 đến ${REMEMBER_DAYS_MAX}.`))
          }
          onDone={() => setSaved(true)}
        >
          Lưu cấu hình
        </ActionButton>
      </FormActions>
      {saved && <Notice tone="dat">Đã lưu. Người bắt buộc mà chưa cài sẽ phải cài ở lần đăng nhập kế tiếp; phiên đang mở không bị cắt.</Notice>}
    </form>
  );
}
