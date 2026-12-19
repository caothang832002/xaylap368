// M28-12 (docs/61 mục 4.8, 6 số 4; PL-17, PL-18 — CHUA-DOI-CHIEU): màn hình Tìm hồ sơ.
// - Một ô hỏi lớn (gõ hoặc đọc bằng giọng nói — dùng lại VoiceButton của nhật ký), gửi POST /kho-ho-so/tim-bang-loi.
// - Dưới ô là các thẻ bộ lọc máy chủ đã hiểu: bấm thẻ để sửa (hộp sửa), nút × để bỏ; sửa, bỏ thì gửi lại kèm `boLoc` (NGUOI_TIM_SUA).
// - Kết quả: tên, thư mục, số – ngày, trích đoạn có tô từ khóa, "trang 3 / tệp X.pdf", nút Mở đúng trang; nút Đúng / Không đúng.
// - M28-13b: kết quả khớp theo nghĩa hiện nhãn "khớp nội dung ảnh / trang … (theo nghĩa) / nghe thấy ở phút … / cảnh ở giây …";
//   ghi âm, video có nút phát từ đúng chỗ.
// Lọc quyền hoàn toàn ở máy chủ, trong câu truy vấn trước khi xếp hạng (docs/61 mục 4.8): giao diện không lọc, không đếm thêm,
// không hiện "có N tài liệu bạn không được xem".
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from '../api';
import { errorText, useLoad } from '../components/common';
import { Breadcrumb, Button, ButtonLink, Card, DateInput, Dialog, EmptyState, Notice, PageHeader, Pagination, SelectInput, Skeleton, StatusBadge, TextArea, TextInput } from '../components/ui';
import { AuthImage } from '../camera/AuthImage';
import { appendSpoken, VoiceButton } from '../diary/voice';
import { TYPE_LABELS } from '../acceptance/model';
import { label } from '../format';
import { CONFIDENTIALITY_LABELS, confidentialityTone, type StoreConfig } from '../docstore/model';
import {
  diaryPhotoDate, diaryPhotoPath, filterChips, filterForm, formToManual, hasCondition, locationText, MATCH_LABELS, numberDateText, openLabel, openPath, PAGE_SIZE, searchPath, semanticText, snippetParts, viDate, withoutChip,
  type AcceptanceHit, type DiaryPhotoHit, type FilterChip, type FilterForm, type ManualFilters, type ParsedFilters, type SearchHit, type SearchResponse,
} from '../docstore/search-model';
import { href } from '../router';
import { DocStoreDetail } from './DocStoreDetail';

interface Asked {
  cauHoi: string;
  boLoc?: ManualFilters;
  trang: number;
}

interface ProjectOption {
  id: string;
  code: string;
  name: string;
}

function setHash(path: string): void {
  const target = href(path);
  if (window.location.hash !== target) window.location.hash = target;
}

/** Hộp sửa bộ lọc đã hiểu: loại, dự án, hạng mục, chiều, thời gian, nơi gửi, từ khóa. */
function FilterDialog({ filters, config, onClose, onApply }: { filters: ParsedFilters; config: StoreConfig | null; onClose: () => void; onApply: (manual: ManualFilters) => void }) {
  const [form, setForm] = useState<FilterForm>(() => filterForm(filters));
  const [error, setError] = useState<string | null>(null);
  const projects = useLoad(() => api.get<ProjectOption[]>('/du-an').catch(() => [] as ProjectOption[]), []);
  const types = config?.loaiHoSo ?? (filters.loai ? [{ ma: filters.loai.ma, ten: filters.loai.ten }] : []);
  const projectList = projects.data ?? [];
  const set = (patch: Partial<FilterForm>) => setForm((current) => ({ ...current, ...patch }));
  return (
    <Dialog
      open
      title="Sửa bộ lọc"
      onClose={onClose}
      footer={(
        <>
          {error && <span className="ui-chu-loi" role="alert">{error}</span>}
          <Button variant="phu" onClick={onClose}>Hủy</Button>
          <Button
            onClick={() => {
              const result = formToManual(form, filters);
              if (typeof result === 'string') {
                setError(result);
                return;
              }
              onApply(result);
            }}
          >
            Tìm lại
          </Button>
        </>
      )}
    >
      <SelectInput label="Loại hồ sơ" value={form.loai} onChange={(e) => set({ loai: e.target.value })}>
        <option value="">— Mọi loại —</option>
        {types.map((type) => <option key={type.ma} value={type.ma}>{type.ten}</option>)}
      </SelectInput>
      <SelectInput label="Dự án" value={form.duAnId} onChange={(e) => set({ duAnId: e.target.value })}>
        <option value="">— Mọi dự án —</option>
        {filters.duAn && !projectList.some((p) => p.id === filters.duAn!.id) && <option value={filters.duAn.id}>{filters.duAn.ten}</option>}
        {projectList.map((p) => <option key={p.id} value={p.id}>{p.code} — {p.name}</option>)}
      </SelectInput>
      <TextInput label="Hạng mục" value={form.hangMuc} onChange={(e) => set({ hangMuc: e.target.value })} hint="Ví dụ: Trụ T3, Mố M1" />
      <SelectInput label="Chiều văn bản" value={form.chieu} onChange={(e) => set({ chieu: e.target.value as FilterForm['chieu'] })}>
        <option value="">— Cả đến và đi —</option>
        <option value="DEN">Văn bản đến</option>
        <option value="DI">Văn bản đi</option>
      </SelectInput>
      <DateInput label="Từ ngày" value={form.tuNgay} onChange={(e) => set({ tuNgay: e.target.value })} />
      <DateInput label="Đến ngày" value={form.denNgay} onChange={(e) => set({ denNgay: e.target.value })} />
      <TextInput label="Nơi gửi" value={form.noiGui} onChange={(e) => set({ noiGui: e.target.value })} />
      <TextInput label="Từ khóa" value={form.tuKhoa} onChange={(e) => set({ tuKhoa: e.target.value })} hint="Nhiều từ khóa cách nhau bằng dấu phẩy." />
      {filters.donVi && <p className="ui-chu-phu">Đơn vị: {filters.donVi.ten} (bỏ bằng nút × trên thẻ).</p>}
    </Dialog>
  );
}

function Snippet({ hit }: { hit: SearchHit }) {
  const parts = snippetParts(hit.trichDoan);
  if (parts.length === 0) return null;
  return (
    <p className="th-trich-doan">
      {parts.map((part, index) => (part.mark ? <mark key={index}>{part.text}</mark> : <span key={index}>{part.text}</span>))}
    </p>
  );
}

function ResultItem({ hit, typeName }: { hit: SearchHit; typeName: string | null }) {
  const where = locationText(hit);
  const meaning = semanticText(hit.khopNghia);
  return (
    <li>
      <h3>{hit.ten}</h3>
      <p className="ui-chu-phu">
        {[hit.duAn ? `${hit.duAn.ma} — ${hit.duAn.ten}` : null, `Thư mục: ${hit.thuMuc.ten}`, typeName, numberDateText(hit)].filter(Boolean).join(' · ')}
        {' '}
        {hit.doMat !== 'BINH_THUONG' && <StatusBadge tone={confidentialityTone(hit.doMat)}>{CONFIDENTIALITY_LABELS[hit.doMat] ?? hit.doMat}</StatusBadge>}
      </p>
      {hit.trichYeu && hit.khop !== 'NOI_DUNG' && hit.trichDoan?.chu !== hit.trichYeu && <p>Trích yếu: {hit.trichYeu}</p>}
      <Snippet hit={hit} />
      <p className="ui-thanh">
        <span className="ui-chu-phu">{MATCH_LABELS[hit.khop] ?? hit.khop}{where ? ` — ${where}` : ''}</span>
        {meaning && <StatusBadge tone="tin">{meaning}</StatusBadge>}
        <ButtonLink variant="phu" small href={href(openPath(hit))}>{openLabel(hit)}</ButtonLink>
      </p>
    </li>
  );
}

/** M28-13e: ảnh hiện trường nhật ký khớp nghĩa. Danh sách do máy chủ đã lọc quyền; giao diện không lọc, không đếm thêm. */
function DiaryPhotos({ photos }: { photos: DiaryPhotoHit[] }) {
  return (
    <div>
      <h3>Ảnh hiện trường nhật ký</h3>
      <p className="ui-chu-phu">Ảnh đính kèm nhật ký thi công có nội dung giống câu hỏi. Bấm “Mở nhật ký” để xem ảnh trong nhật ký.</p>
      <ul className="th-anh-nhat-ky" aria-label="Ảnh hiện trường nhật ký">
        {photos.map((photo) => (
          <li key={`${photo.nhatKyId}:${photo.tepId}`}>
            <AuthImage attachmentId={photo.tepId} alt={`Ảnh ${photo.tenTep} — ${photo.tenDuAn}, ngày ${diaryPhotoDate(photo.ngay)}`} className="th-anh-nhat-ky-anh" />
            <p className="ui-chu-phu">{photo.tenDuAn} · Ngày {diaryPhotoDate(photo.ngay)}</p>
            <ButtonLink variant="phu" small href={href(diaryPhotoPath(photo))}>Mở nhật ký</ButtonLink>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** GY-0020: biên bản lập ở mục Nghiệm thu. Danh sách do máy chủ đã lọc quyền; giao diện không lọc, không đếm thêm. */
function AcceptanceRecords({ records }: { records: { tong: number; muc: AcceptanceHit[] } }) {
  return (
    <div>
      <h3>Biên bản ở mục Nghiệm thu ({records.tong})</h3>
      {records.tong > records.muc.length && (
        <p className="ui-chu-phu">Đang hiện {records.muc.length} biên bản mới nhất. Ghi thêm tên dự án, hạng mục hoặc thời gian để thu hẹp.</p>
      )}
      <ol className="th-ket-qua" aria-label="Biên bản ở mục Nghiệm thu">
        {records.muc.map((record) => (
          <li key={record.id}>
            <h3>Biên bản số {record.so}{record.phienBan > 1 ? ` (phiên bản ${record.phienBan})` : ''}</h3>
            <p className="ui-chu-phu">
              {[`${record.duAn.ma} — ${record.duAn.ten}`, TYPE_LABELS[record.loai] ?? record.loai, record.hangMuc, record.viTri, `Ngày ${viDate(record.ngay)}`].filter(Boolean).join(' · ')}
            </p>
            <p className="ui-thanh">
              <StatusBadge status={record.trangThai}>{label(record.trangThai)}</StatusBadge>
              {record.ketLuan && <span className="ui-chu-phu">Kết luận: {label(record.ketLuan)}</span>}
              <ButtonLink variant="phu" small href={href(`nghiem-thu/${record.id}`)}>Mở biên bản</ButtonLink>
            </p>
          </li>
        ))}
      </ol>
    </div>
  );
}

function Feedback({ logId }: { logId: string }) {
  const [sent, setSent] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const send = (dung: boolean) => {
    setError(null);
    api.post(`/kho-ho-so/tim/${logId}/danh-gia`, { dung }).then(() => setSent(dung), (e: unknown) => setError(errorText(e)));
  };
  if (sent !== null) return <p className="ui-chu-phu" role="status">Đã ghi nhận: kết quả {sent ? 'đúng' : 'không đúng'}. Cảm ơn anh/chị.</p>;
  return (
    <div className="ui-thanh" role="group" aria-label="Đánh giá kết quả">
      <span>Kết quả có đúng hồ sơ cần tìm không?</span>
      <Button variant="phu" small onClick={() => send(true)}>Đúng</Button>
      <Button variant="phu" small onClick={() => send(false)}>Không đúng</Button>
      {error && <span className="ui-chu-loi" role="alert">{error}</span>}
    </div>
  );
}

export function DocSearchPage({ q }: { q: string | null }) {
  const [question, setQuestion] = useState(q ?? '');
  const [asked, setAsked] = useState<Asked | null>(q ? { cauHoi: q, trang: 1 } : null);
  const [result, setResult] = useState<SearchResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const config = useLoad(() => api.get<StoreConfig>('/cau-hinh/kho-ho-so').catch(() => null), []);
  const lastQ = useRef(q);

  // Đổi câu hỏi trên đường dẫn (ô tìm nhanh ở thanh trên, nút quay lại của trình duyệt) thì tìm lại.
  useEffect(() => {
    if (q === lastQ.current) return;
    lastQ.current = q;
    setQuestion(q ?? '');
    setAsked(q ? { cauHoi: q, trang: 1 } : null);
    if (!q) setResult(null);
  }, [q]);

  useEffect(() => {
    if (!asked) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .post<SearchResponse>('/kho-ho-so/tim-bang-loi', { cauHoi: asked.cauHoi, trang: asked.trang, soDong: PAGE_SIZE, ...(asked.boLoc ? { boLoc: asked.boLoc } : {}) })
      .then((data) => {
        if (!cancelled) setResult(data);
      })
      .catch((e: unknown) => {
        if (!cancelled) {
          setResult(null);
          setError(errorText(e));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [asked]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const text = question.trim();
    if (!text) {
      setError('Nhập câu hỏi.');
      return;
    }
    lastQ.current = text;
    setHash(searchPath(text));
    setAsked({ cauHoi: text, trang: 1 });
  };

  const refine = (boLoc: ManualFilters) => {
    if (!asked) return;
    setEditing(false);
    if (!hasCondition(boLoc)) {
      // Bỏ hết thẻ: tìm lại theo câu hỏi gốc để không trả cả kho.
      setAsked({ cauHoi: asked.cauHoi, trang: 1 });
      return;
    }
    setAsked({ cauHoi: asked.cauHoi, boLoc, trang: 1 });
  };

  const removeChip = (chip: FilterChip) => {
    if (!result) return;
    refine(withoutChip(result.boLoc, chip.key));
  };

  const typeName = (code: string | null) => (code ? config.data?.loaiHoSo?.find((type) => type.ma === code)?.ten ?? code : null);
  const chips = result ? filterChips(result.boLoc) : [];

  return (
    <section>
      <Breadcrumb items={[{ label: 'Văn phòng' }, { label: 'Tìm hồ sơ' }]} />
      <PageHeader title="Tìm hồ sơ" />
      <Card>
        <form role="search" onSubmit={submit}>
          <TextArea
            label="Cần tìm hồ sơ gì?"
            rows={2}
            value={question}
            maxLength={500}
            placeholder="Ví dụ: biên bản nghiệm thu cọc trụ T3 tháng 9"
            hint="Gõ có dấu hay không dấu đều được. Kết quả chỉ gồm hồ sơ anh/chị được xem."
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }
            }}
          />
          <div className="ui-thanh">
            <Button type="submit" disabled={loading}>{loading ? 'Đang tìm…' : 'Tìm'}</Button>
            <VoiceButton label="Nói để tìm" onText={(spoken) => setQuestion((current) => appendSpoken(current, spoken))} />
          </div>
        </form>
        {result && (
          <div>
            <p className="ui-chu-phu">{result.nhaCungCap === 'NGUOI_TIM_SUA' ? 'Bộ lọc anh/chị đã sửa:' : 'Phần mềm hiểu câu hỏi là:'} (bấm thẻ để sửa)</p>
            {chips.length > 0 ? (
              <ul className="th-the-loc" aria-label="Bộ lọc đã hiểu">
                {chips.map((chip) => (
                  <li key={chip.key}>
                    <Button variant="chu" small onClick={() => setEditing(true)} aria-label={`Sửa ${chip.label}`}>{chip.label}</Button>
                    <Button variant="chu" small onClick={() => removeChip(chip)} aria-label={`Bỏ ${chip.label}`}>×</Button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="ui-chu-phu">Không có điều kiện nào. <Button variant="chu" small onClick={() => setEditing(true)}>Thêm bộ lọc</Button></p>
            )}
          </div>
        )}
      </Card>
      {error && <Notice tone="loi">{error}</Notice>}
      {loading && !result && <Skeleton />}
      {!asked && !error && (
        <EmptyState title="Hỏi bằng lời thường" hint="Ví dụ: “quyết định phê duyệt dự án tháng 3”, “công văn đến của ban quản lý quý 3”, “hợp đồng thép năm ngoái”." />
      )}
      {result && (
        <Card title={result.bienBanNghiemThu?.tong ? `Kết quả (kho hồ sơ: ${result.tong}, mục Nghiệm thu: ${result.bienBanNghiemThu.tong})` : `Kết quả (${result.tong})`}>
          {result.thongBao ? (
            <Notice tone="cho" passive>{result.thongBao}</Notice>
          ) : (
            <>
            {result.nhaCungCapNghia && <p className="ui-chu-phu">Có tìm theo nghĩa: ảnh, trang bản scan, đoạn ghi âm, cảnh video giống mô tả cũng được đưa vào.</p>}
            <ol className="th-ket-qua" aria-label="Kết quả tìm">
              {result.ketQua.map((hit) => <ResultItem key={`${hit.taiLieuId}:${hit.trang ?? ''}`} hit={hit} typeName={typeName(hit.loai) ?? (result.boLoc.loai ? 'Chưa gắn loại' : null)} />)}
            </ol>
            {!!result.bienBanNghiemThu?.muc.length && <AcceptanceRecords records={result.bienBanNghiemThu} />}
            {!!result.anhNhatKy?.length && <DiaryPhotos photos={result.anhNhatKy} />}
            </>
          )}
          <Pagination page={result.trang} pageSize={result.soDong} total={result.tong} onChange={(page) => asked && setAsked({ ...asked, trang: page })} />
          <Feedback key={result.nhatKyId} logId={result.nhatKyId} />
        </Card>
      )}
      {editing && result && <FilterDialog filters={result.boLoc} config={config.data ?? null} onClose={() => setEditing(false)} onApply={refine} />}
    </section>
  );
}

/** Mở một kết quả: chi tiết tài liệu (mọi phạm vi — máy chủ kiểm quyền xem lại) với khung xem đặt sẵn ở trang chứa đoạn khớp. */
export function DocOpenPage({ id, trang, giay = null }: { id: string; trang: number | null; giay?: number | null }) {
  const config = useLoad(() => api.get<StoreConfig>('/cau-hinh/kho-ho-so').catch(() => null), []);
  return (
    <section>
      <Breadcrumb items={[{ label: 'Tìm hồ sơ', href: href('tim-ho-so') }, { label: trang ? `Tài liệu — trang ${trang}` : giay !== null ? `Tài liệu — giây ${giay}` : 'Tài liệu' }]} />
      <p>
        <a href="#/tim-ho-so" onClick={(e) => {
          if (window.history.length > 1) {
            e.preventDefault();
            window.history.back();
          }
        }}
        >
          ← Về kết quả tìm
        </a>
      </p>
      <DocStoreDetail documentId={id} backPath="tim-ho-so/mo" config={config.data ?? null} initialPage={trang} initialSecond={giay} />
    </section>
  );
}
