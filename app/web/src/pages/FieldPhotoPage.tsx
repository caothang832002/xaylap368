// TQ-4 (docs/58 D.3): lưới ảnh hiện trường. Bấm ảnh có chứng từ thì mở chứng từ; ảnh camera mở xem lớn.
// Ảnh lấy bằng mã thông báo rồi tạo địa chỉ blob — thẻ img không gửi được Authorization.
import { ImageOff } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api, downloadFilePost, getToken } from '../api';
import { ActionButton, Status, useLoad } from '../components/common';
import { Breadcrumb, Button, CheckInput, DateInput, Dialog, EmptyState, Notice, PageHeader, SelectInput } from '../components/ui';
import { flattenWbs, type WbsNode } from '../diary/model';
import { formatDate } from '../format';
import {
  EMPTY_FIELD_PHOTO_FILTERS,
  FIELD_PHOTO_SOURCE_OPTIONS,
  fieldPhotoQuery,
  zipSelectionError,
  type FieldPhotoFilters,
  type FieldPhotoItem,
  type FieldPhotoPageData,
} from '../overview/field-photos';
import { href } from '../router';

interface ProjectOption {
  id: string;
  code: string;
  name: string;
}

/**
 * Ảnh tải bằng mã thông báo (dùng lại ở album ảnh SX-5b).
 * GD-20: không xem trước được (định dạng máy chủ không làm ảnh thu nhỏ, ví dụ SVG, HEIC; hoặc lỗi tải) thì hiện ô ghi rõ
 * "Chưa xem trước được" thay cho ô xám trống; tệp gốc vẫn mở được từ tên tệp bên dưới.
 */
export function AuthImage({ path, alt }: { path: string; alt: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    let created: string | null = null;
    setUrl(null);
    setFailed(false);
    const token = getToken();
    fetch(`/api${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
      .then(async (response) => {
        if (!response.ok) throw new Error('Không tải được ảnh.');
        return response.blob();
      })
      .then((blob) => {
        if (cancelled) return;
        created = URL.createObjectURL(blob);
        setUrl(created);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
      if (created) URL.revokeObjectURL(created);
    };
  }, [path]);
  if (failed) {
    return (
      <span className="ui-anh-khong-xem" role="img" aria-label="Chưa xem trước được ảnh này">
        <ImageOff aria-hidden="true" width={22} height={22} />
        <span>Chưa xem trước được</span>
      </span>
    );
  }
  if (!url) return null;
  return <img src={url} alt={alt} />;
}

export function FieldPhotoPage() {
  return (
    <section>
      <Breadcrumb items={[{ label: 'Tổng quan', href: href('tong-quan') }, { label: 'Ảnh hiện trường' }]} />
      <PageHeader title="Ảnh hiện trường" />
      <FieldPhotoBrowser />
    </section>
  );
}

/** Lưới ảnh dùng chung cho trang riêng và thẻ Ảnh hiện trường của tổng quan (TQ-5). */
export function FieldPhotoBrowser() {
  const [draft, setDraft] = useState<FieldPhotoFilters>(EMPTY_FIELD_PHOTO_FILTERS);
  const [applied, setApplied] = useState<FieldPhotoFilters>(EMPTY_FIELD_PHOTO_FILTERS);
  const [cursors, setCursors] = useState<(string | null)[]>([null]);
  const [cursorAt, setCursorAt] = useState(0);
  const [selected, setSelected] = useState<string[]>([]);
  const [large, setLarge] = useState<FieldPhotoItem | null>(null);
  const truoc = cursors[cursorAt] ?? null;
  const query = fieldPhotoQuery(applied, truoc);
  const projects = useLoad(() => api.get<ProjectOption[]>('/du-an'), []);
  const wbs = useLoad(() => (draft.duAnId ? api.get<WbsNode[]>(`/du-an/${draft.duAnId}/hang-muc`).catch(() => []) : Promise.resolve([])), [draft.duAnId]);
  const photos = useLoad(() => api.get<FieldPhotoPageData>(query), [query]);
  const zipError = zipSelectionError(selected.length);

  return (
    <>
      <div className="ui-thanh">
        <ActionButton
          variant="phu"
          action={async () => {
            if (zipError) throw new Error(zipError);
            await downloadFilePost('/anh-hien-truong/tai-nen', { anhIds: selected }, 'anh-hien-truong.zip');
          }}
        >
          Tải nén ảnh đã chọn
        </ActionButton>
      </div>
      <div className="ui-thanh ui-thanh-khung">
        <SelectInput label="Dự án" value={draft.duAnId} onChange={(e) => setDraft((d) => ({ ...d, duAnId: e.target.value, hangMucId: '' }))}>
          <option value="">Tất cả dự án</option>
          {(projects.data ?? []).map((project) => (
            <option key={project.id} value={project.id}>{`${project.code} — ${project.name}`}</option>
          ))}
        </SelectInput>
        <DateInput label="Từ ngày" value={draft.tuNgay} onChange={(e) => setDraft((d) => ({ ...d, tuNgay: e.target.value }))} />
        <DateInput label="Đến ngày" value={draft.denNgay} onChange={(e) => setDraft((d) => ({ ...d, denNgay: e.target.value }))} />
        <SelectInput label="Nguồn" value={draft.nguon} onChange={(e) => setDraft((d) => ({ ...d, nguon: e.target.value }))}>
          {FIELD_PHOTO_SOURCE_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>{option.label}</option>
          ))}
        </SelectInput>
        <SelectInput
          label="Hạng mục"
          value={draft.hangMucId}
          disabled={!draft.duAnId}
          hint={draft.duAnId ? undefined : 'Chọn dự án để lọc hạng mục.'}
          onChange={(e) => setDraft((d) => ({ ...d, hangMucId: e.target.value }))}
        >
          <option value="">Mọi hạng mục</option>
          {flattenWbs(wbs.data ?? []).map((node) => (
            <option key={node.id} value={node.id}>{node.label}</option>
          ))}
        </SelectInput>
        <Button
          variant="chinh"
          onClick={() => {
            setApplied(draft);
            setCursors([null]);
            setCursorAt(0);
            setSelected([]);
          }}
        >
          Lọc
        </Button>
      </div>
      <Status state={photos}>{(data) => (
        <FieldPhotoGrid
          data={data}
          selected={selected}
          setSelected={setSelected}
          canGoBack={cursorAt > 0}
          onOlder={(day) => {
            setCursors((stack) => {
              const copy = stack.slice(0, cursorAt + 1);
              copy[cursorAt + 1] = day;
              return copy;
            });
            setCursorAt((index) => index + 1);
          }}
          onNewer={() => setCursorAt((index) => Math.max(0, index - 1))}
          onOpen={setLarge}
        />
      )}</Status>
      <Dialog open={large !== null} title={large?.tenTep ?? 'Ảnh'} onClose={() => setLarge(null)}>
        {large && (
          <>
            <div className="ui-anh-khung">
              <AuthImage path={large.anh} alt={large.tenTep} />
            </div>
            <p className="ui-anh-phu">{large.chungTu.nhan}</p>
          </>
        )}
      </Dialog>
    </>
  );
}

function FieldPhotoGrid({
  data,
  selected,
  setSelected,
  canGoBack,
  onOlder,
  onNewer,
  onOpen,
}: {
  data: FieldPhotoPageData;
  selected: string[];
  setSelected: (update: (current: string[]) => string[]) => void;
  canGoBack: boolean;
  onOlder: (day: string) => void;
  onNewer: () => void;
  onOpen: (photo: FieldPhotoItem) => void;
}) {
  const pageIds = data.ngay.flatMap((day) => day.anh.map((photo) => photo.id));
  const allOnPage = pageIds.length > 0 && pageIds.every((id) => selected.includes(id));
  return (
    <>
      <Notice passive>{data.ghiChu}</Notice>
      {selected.length > 0 && <p className="ui-anh-phu">{`${selected.length} ảnh đã chọn`}</p>}
      {pageIds.length > 0 && (
        <CheckInput
          checked={allOnPage}
          onChange={(e) => {
            const on = e.target.checked;
            setSelected((current) => (on ? [...new Set([...current, ...pageIds])] : current.filter((id) => !pageIds.includes(id))));
          }}
        >
          Chọn cả trang
        </CheckInput>
      )}
      {data.ngay.length === 0 && <EmptyState title="Chưa có ảnh hiện trường" hint="Ảnh từ nhật ký, nghiệm thu, tồn tại, phiếu kho và camera sẽ hiện ở đây." />}
      {data.ngay.map((day) => (
        <section key={day.ngay}>
          <h2>{`Ngày ${formatDate(day.ngay)}`}</h2>
          <div className="ui-luoi-anh">
            {day.anh.map((photo) => (
              <article key={photo.id} className="ui-anh-o">
                <CheckInput
                  checked={selected.includes(photo.id)}
                  aria-label={`Chọn ${photo.tenTep}`}
                  onChange={(e) => {
                    const on = e.target.checked;
                    setSelected((current) => (on ? [...current, photo.id] : current.filter((id) => id !== photo.id)));
                  }}
                >
                  {/* GD-20: tên tệp đã hiện bên dưới ảnh; chữ "Chọn …" chỉ cho trình đọc màn hình, khỏi chiếm nửa ô ảnh. */}
                  <span className="ui-an">{`Chọn ${photo.tenTep}`}</span>
                </CheckInput>
                <div className="ui-anh-khung">
                  <AuthImage path={photo.thuNho} alt="" />
                </div>
                {photo.chungTu.duongDan ? (
                  <a className="ui-anh-ten" href={href(photo.chungTu.duongDan)}>{photo.tenTep}</a>
                ) : (
                  <p className="ui-anh-ten">{photo.tenTep}</p>
                )}
                <p className="ui-anh-phu">{photo.chungTu.nhan}</p>
                <p className="ui-anh-phu">{`${photo.maDuAn} · ${photo.tenNguon}`}</p>
                {!photo.chungTu.duongDan && (
                  <Button variant="chu" small onClick={() => onOpen(photo)}>Xem lớn</Button>
                )}
              </article>
            ))}
          </div>
        </section>
      ))}
      <div className="ui-thanh">
        {canGoBack && <Button variant="phu" onClick={onNewer}>Về các ngày mới hơn</Button>}
        {data.trangSau && <Button variant="phu" onClick={() => onOlder(data.trangSau!)}>Xem các ngày cũ hơn</Button>}
      </div>
    </>
  );
}
