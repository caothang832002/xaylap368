// M33-1 (docs/68 mục 6.1): nút "Góp ý" nổi ở góc dưới mọi trang. Bấm là mở hộp gửi góp ý: chọn loại, ghi nội dung, chụp hoặc quay
// màn hình, đính kèm tệp. Máy tự ghi trang đang mở, trình duyệt, cỡ màn hình. Số trên nút: phiếu của tôi có trả lời mới; với đội
// hỗ trợ (GOP_Y_XU_LY) cộng thêm phiếu mới, phiếu có tin mới. Lấy luồng từ phần mềm MIG (SupportDesk).
import { MessageSquareWarning } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../api';
import { Button, Dialog, Notice, SelectInput, TextArea, TextInput } from '../components/ui';
import { href } from '../router';
import { AttachmentPicker } from './AttachmentPicker';
import { onFeedbackChange } from './events';
import { captureContext, dueText, IMPACT_OPTIONS, KIND_OPTIONS, type FeedbackKind, type FeedbackSummary, type Impact } from './model';

interface Unread {
  cuaToi: number;
  canXuLy: number | null;
  xuLy: boolean;
}

const PLACEHOLDER: Record<FeedbackKind, string> = {
  LOI: 'Anh/chị đang làm gì, bấm nút nào, phần mềm báo gì? Ví dụ: Vào Nhật ký, bấm Lưu thì hiện chữ đỏ "Không lưu được".',
  HOI: 'Anh/chị muốn làm việc gì mà chưa biết làm ở đâu? Ví dụ: Duyệt đơn mua vật tư thì vào mục nào?',
  DE_XUAT: 'Anh/chị muốn phần mềm thêm hoặc đổi gì, để làm việc gì nhanh hơn?',
  DU_LIEU: 'Số liệu nào sai, ở trang nào, đúng ra phải là bao nhiêu?',
};

export function FeedbackButton({ routeKey }: { routeKey: string }) {
  const [open, setOpen] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [unread, setUnread] = useState<Unread | null>(null);
  const [kind, setKind] = useState<FeedbackKind>('LOI');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [impact, setImpact] = useState<Impact | ''>('');
  const [workaround, setWorkaround] = useState<'' | 'true' | 'false'>('');
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<FeedbackSummary | null>(null);

  // Số trên nút: hỏi lúc mở trang, mỗi lần đổi trang, mỗi phút, và khi màn Góp ý báo vừa đọc, vừa gửi.
  useEffect(() => {
    let cancelled = false;
    const load = () =>
      api
        .get<Unread>('/gop-y/chua-doc')
        .then((u) => !cancelled && setUnread(u))
        .catch(() => undefined);
    load();
    const timer = window.setInterval(load, 60_000);
    const stop = onFeedbackChange(load);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      stop();
    };
  }, [routeKey]);

  const count = (unread?.cuaToi ?? 0) + (unread?.canXuLy ?? 0);

  const reset = () => {
    setKind('LOI');
    setTitle('');
    setBody('');
    setImpact('');
    setWorkaround('');
    setFiles([]);
    setError(null);
    setSent(null);
  };

  const close = () => {
    setOpen(false);
    setHidden(false);
    if (sent) reset();
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (title.trim().length < 3) return setError('Hãy ghi tiêu đề ngắn (ít nhất 3 chữ).');
    if (body.trim().length < 5) return setError('Hãy mô tả thêm một chút để bên em hiểu đúng.');
    const form = new FormData();
    form.set('loai', kind);
    form.set('tieuDe', title.trim());
    form.set('noiDung', body.trim());
    if (kind === 'LOI' && impact) form.set('anhHuong', impact);
    if (kind === 'LOI' && workaround) form.set('coCachKhac', workaround);
    for (const [k, v] of Object.entries(captureContext())) form.set(k, v);
    for (const f of files) form.append('tep', f, f.name);
    setBusy(true);
    setError(null);
    try {
      const created = await api.upload<FeedbackSummary>('/gop-y', form);
      setSent(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không gửi được góp ý. Hãy thử lại.');
    } finally {
      setBusy(false);
    }
  };

  const listLink = unread?.xuLy ? href('gop-y/xu-ly') : href('gop-y');

  return (
    <>
      <button
        type="button"
        className="gop-y-nut-noi ui-khong-in"
        onClick={() => setOpen(true)}
        aria-label={count ? `Góp ý: ${count} phiếu có tin mới` : 'Góp ý, báo lỗi, hỏi cách dùng'}
        title="Góp ý, báo lỗi, hỏi cách dùng"
      >
        <MessageSquareWarning aria-hidden="true" />
        <span className="gop-y-nut-chu">Góp ý</span>
        {count > 0 && <span className="gop-y-nut-so">{count > 99 ? '99+' : count}</span>}
      </button>
      <div className={hidden ? 'gop-y-an-tam' : undefined}>
        <Dialog
          open={open}
          title={sent ? 'Đã gửi góp ý' : 'Góp ý, báo lỗi, hỏi cách dùng'}
          onClose={close}
          footer={
            sent ? (
              <>
                <a className="ui-nut ui-nut-phu" href={href(`gop-y/${sent.id}`)} onClick={close}>
                  Xem phiếu
                </a>
                <Button onClick={() => reset()}>Gửi góp ý khác</Button>
              </>
            ) : undefined
          }
        >
          {sent ? (
            <div className="gop-y-da-gui">
              <p>
                Bên em đã nhận phiếu <strong>{sent.ma}</strong>. Khi có trả lời, nút Góp ý ở góc màn hình sẽ hiện số.
              </p>
              {dueText(sent.hanTraLoi) && <p>Hạn trả lời: {dueText(sent.hanTraLoi)}.</p>}
            </div>
          ) : (
            <form className="gop-y-form" onSubmit={submit}>
              <fieldset className="gop-y-loai">
                <legend>Anh/chị cần gì?</legend>
                {KIND_OPTIONS.map((o) => (
                  <label key={o.value} className={kind === o.value ? 'chon' : undefined} title={o.hint}>
                    <input type="radio" name="gop-y-loai" value={o.value} checked={kind === o.value} onChange={() => setKind(o.value)} />
                    <span>{o.label}</span>
                  </label>
                ))}
              </fieldset>
              <TextInput label="Tiêu đề ngắn" required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ví dụ: Không lưu được nhật ký hôm nay" />
              <TextArea label="Nội dung" required rows={5} maxLength={10_000} value={body} onChange={(e) => setBody(e.target.value)} placeholder={PLACEHOLDER[kind]} />
              {kind === 'LOI' && (
                <div className="gop-y-hai-cot">
                  <SelectInput label="Lỗi này ảnh hưởng ai?" value={impact} onChange={(e) => setImpact(e.target.value as Impact | '')}>
                    <option value="">Chưa rõ</option>
                    {IMPACT_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </SelectInput>
                  <SelectInput label="Có cách làm khác tạm thời không?" value={workaround} onChange={(e) => setWorkaround(e.target.value as '' | 'true' | 'false')}>
                    <option value="">Chưa rõ</option>
                    <option value="true">Có, vẫn làm được việc</option>
                    <option value="false">Không, đang bị kẹt việc</option>
                  </SelectInput>
                </div>
              )}
              <AttachmentPicker files={files} onChange={setFiles} onError={setError} onHide={setHidden} />
              <p className="gop-y-goi-y">Phần mềm tự ghi kèm trang đang mở, trình duyệt và cỡ màn hình để bên em tìm lỗi nhanh hơn.</p>
              {error && <Notice tone="loi">{error}</Notice>}
              <div className="gop-y-hang-nut">
                <a href={listLink} onClick={close}>
                  {unread?.xuLy ? 'Hộp góp ý cần xử lý' : 'Góp ý đã gửi'}
                  {count > 0 ? ` (${count} có tin mới)` : ''}
                </a>
                <Button type="submit" disabled={busy}>
                  {busy ? 'Đang gửi…' : 'Gửi góp ý'}
                </Button>
              </div>
            </form>
          )}
        </Dialog>
      </div>
    </>
  );
}
