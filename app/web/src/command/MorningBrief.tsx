// M22-3 (docs/55 mục 6.6, 4.4): BẢN TIN SÁNG — khối trong trung tâm nhắc hạn và trang "Của tôi"; bật/tắt nhận trong trang cá nhân.
// - Chỉ hiện với người được nhận (máy chủ trả `duocNhan` = có DIEU_HANH_XEM); máy chủ chưa có API hoặc lỗi thì không hiện khối nào.
// - Nội dung do máy chủ sinh bằng mẫu (không do AI viết), đã che tiền theo quyền: null → không hiện số. Giao diện không tự tính.
// Dùng bộ thành phần components/ui; danh sách thẻ một cột, không bảng nhiều cột để không tràn ngang ở 390px.
import { useState } from 'react';
import { api } from '../api';
import { ActionButton, errorText, useLoad } from '../components/common';
import { ButtonLink, Card, CheckInput, Collapsible, EmptyState, StatusBadge } from '../components/ui';
import { formatDate } from '../format';
import { href } from '../router';
import { levelChangeText, levelText, levelTone, moneyOrNull, type BriefContent, type BriefRow, type BriefSetting } from './model';

function useBriefSetting() {
  return useLoad(() => api.get<BriefSetting>('/ban-tin-sang/cai-dat').catch(() => null), []);
}

/** Trang cá nhân: ô bật/tắt nhận bản tin sáng. Không được nhận (không có DIEU_HANH_XEM) thì không hiện. */
export function MorningBriefToggle() {
  const loaded = useBriefSetting();
  if (!loaded.data?.duocNhan) return null;
  return (
    <Card title="Bản tin sáng">
      <BriefToggle setting={loaded.data} />
    </Card>
  );
}

/** Ô bật/tắt nhận bản tin sáng. */
function BriefToggle({ setting }: { setting: BriefSetting }) {
  const current = setting;
  const [value, setValue] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const checked = value ?? current.nhan;
  return (
    <div>
      <CheckInput
        checked={checked}
        disabled={busy}
        onChange={async (e) => {
          const next = e.target.checked;
          setBusy(true);
          setError(null);
          try {
            await api.put('/ban-tin-sang/cai-dat', { nhan: next });
            setValue(next);
          } catch (err) {
            setError(errorText(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        Nhận bản tin sáng mỗi ngày (lúc {current.gioBanTinSang}, trong ứng dụng)
      </CheckInput>
      {error && <p className="ui-chu-loi" role="alert">{error}</p>}
    </div>
  );
}

/** Nội dung một bản tin (dùng chung cho khối bản tin mới nhất và các bản trước). */
export function BriefBody({ content, projectName }: { content: BriefContent; projectName?: (id: string | null) => string }) {
  const name = (id: string | null) => (id ? (projectName?.(id) ?? '') : 'Không thuộc dự án');
  return (
    <>
      <p className="ui-chu-phu">{content.nhan}</p>
      <p>
        <strong>Việc cần xử lý:</strong> {content.tongViec.tong} việc ({content.tongViec.do} đỏ, {content.tongViec.vang} vàng).
        {content.viec.length < content.tongViec.tong ? ` Dưới đây là ${content.viec.length} việc đầu bảng.` : ''}
      </p>
      {content.viec.length > 0 && (
        <ul className="ui-ds-the" aria-label={`Việc cần xử lý trong bản tin ${formatDate(content.ngay)}`}>
          {content.viec.map((v, i) => {
            const money = moneyOrNull(v.soTien);
            return (
              <li key={i}>
                <a className="ui-the ui-the-gon" href={href(v.duongDan || 'dieu-hanh')}>
                  <span>
                    <StatusBadge tone={levelTone(v.muc)}>{levelText(v.muc)}</StatusBadge> <strong>{v.tieuDe}</strong>
                  </span>
                  <span className="ui-chu-phu ui-chu-nho">
                    {v.loai}
                    {name(v.duAnId) ? ` · ${name(v.duAnId)}` : ''} · {v.lyDo}
                    {money ? ` · ${money}` : ''}
                  </span>
                </a>
              </li>
            );
          })}
        </ul>
      )}
      <p>
        <strong>Dự báo đổi mức so với tuần trước:</strong> {content.doiMuc.length === 0 ? 'không có thay đổi.' : ''}
      </p>
      {content.doiMuc.length > 0 && (
        <ul className="ui-ds-gon" aria-label="Dự báo đổi mức">
          {content.doiMuc.map((c, i) => <li key={i}>{levelChangeText(c)}</li>)}
        </ul>
      )}
      <p>
        <strong>Số liệu hôm qua ({formatDate(content.homQua.ngay)}):</strong> {content.homQua.duAn.length === 0 ? 'không có số liệu mới.' : ''}
      </p>
      {content.homQua.duAn.length > 0 && (
        <ul className="ui-ds-gon" aria-label="Số liệu hôm qua">
          {content.homQua.duAn.map((d) => {
            const parts = [`${d.soNhatKyXacNhan} nhật ký đã xác nhận`];
            const thu = moneyOrNull(d.daThu);
            const chi = moneyOrNull(d.chiPhiGhiSo);
            if (thu) parts.push(`đã thu ${thu}`);
            if (chi) parts.push(`chi phí ghi sổ ${chi}`);
            return <li key={d.duAnId}>{d.tenDuAn}: {parts.join(', ')}</li>;
          })}
        </ul>
      )}
    </>
  );
}

/**
 * Khối "Bản tin sáng": bản mới nhất (đánh dấu đã đọc), các bản trước gập lại, bật/tắt nhận, tạo ngay bản hôm nay.
 * Không hiện gì với người không được nhận hoặc khi máy chủ chưa có API.
 */
export function MorningBriefCard() {
  const setting = useBriefSetting();
  const s = setting.data;
  const briefs = useLoad(() => (s?.duocNhan ? api.get<{ banTin: BriefRow[] }>('/ban-tin-sang').catch(() => ({ banTin: [] as BriefRow[] })) : Promise.resolve({ banTin: [] as BriefRow[] })), [s?.duocNhan]);
  if (!s || !s.duocNhan) return null;
  const rows = briefs.data?.banTin ?? [];
  const [latest, ...older] = rows;
  return (
    <Card
      title="Bản tin sáng"
      actions={
        <>
          {latest && !latest.daDocLuc && (
            <ActionButton variant="phu" small action={() => api.post(`/ban-tin-sang/${latest.id}/da-doc`)} onDone={briefs.reload}>
              Đã đọc
            </ActionButton>
          )}
          <ActionButton variant="phu" small action={() => api.post('/ban-tin-sang/tao', {})} onDone={briefs.reload}>
            Tạo bản tin hôm nay
          </ActionButton>
          <ButtonLink variant="chu" small href={href('dieu-hanh')}>Mở Điều hành</ButtonLink>
        </>
      }
    >
      <BriefToggle setting={s} />
      {latest ? (
        <>
          <p>
            <strong>Bản tin ngày {formatDate(latest.ngay)}</strong>{' '}
            {latest.daDocLuc ? <StatusBadge tone="nhap">Đã đọc</StatusBadge> : <StatusBadge tone="tin">Chưa đọc</StatusBadge>}
          </p>
          <BriefBody content={latest.noiDung} />
          {older.length > 0 && (
            <Collapsible title={`Các bản trước (${older.length})`}>
              {older.map((b) => (
                <Collapsible key={b.id} title={`Bản tin ngày ${formatDate(b.ngay)} — ${b.noiDung.tongViec.tong} việc (${b.noiDung.tongViec.do} đỏ)`}>
                  <BriefBody content={b.noiDung} />
                </Collapsible>
              ))}
            </Collapsible>
          )}
        </>
      ) : (
        !briefs.loading && (
          <EmptyState
            title="Chưa có bản tin nào."
            hint={s.nhan ? `Bản tin được tạo mỗi sáng sau ${s.gioBanTinSang}. Bấm "Tạo bản tin hôm nay" để xem ngay.` : 'Bật nhận ở trên để mỗi sáng có bản tin, hoặc bấm "Tạo bản tin hôm nay" để xem ngay.'}
          />
        )
      )}
    </Card>
  );
}
