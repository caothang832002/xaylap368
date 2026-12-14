// SX-5b (docs/73 mục SX-5): màn hình album ảnh chia sẻ cho chủ đầu tư, tư vấn giám sát.
// - Trong công ty: danh sách album của dự án, lập album theo đợt, chọn ảnh ứng viên (ảnh 360, ảnh hiện trường, có ảnh thu nhỏ),
//   chú thích, bỏ ảnh; chia sẻ cho tài khoản ngoài (hạn, lý do, chỉ xem / cho tải), thu hồi, bảng lượt xem.
// - Tài khoản ngoài (chủ đầu tư, tư vấn giám sát): trang "Album được chia sẻ" xem lưới ảnh, tải khi được cho tải.
// Máy chủ quyết quyền, hạn tối đa, ai nhận được, ghi lượt xem; giao diện chỉ hiện. Ảnh lấy bằng mã thông báo rồi tạo địa chỉ blob.
import { useState } from 'react';
import { api, downloadFile } from '../api';
import { ActionButton, Status, useLoad } from '../components/common';
import {
  Breadcrumb,
  Button,
  Card,
  CheckInput,
  DataTable,
  DateInput,
  Dialog,
  EmptyState,
  FormActions,
  Notice,
  PageHeader,
  SelectInput,
  StatusBadge,
  TextArea,
  TextInput,
  type Column,
} from '../components/ui';
import { formatDate } from '../format';
import {
  candidateKey,
  expiryFromDay,
  FIELD_SOURCE_LABELS,
  freshCandidates,
  periodText,
  shareStateText,
  SOURCE_LABELS,
  VIEW_ACTION_LABELS,
  vnDateTime,
  vnDayPlus,
  type AlbumCandidate,
  type AlbumDetail,
  type AlbumList,
  type AlbumShare,
  type AlbumSummary,
  type AlbumView,
  type Recipient,
  type SharedAlbum,
  type SharedAlbumSummary,
} from '../photos/album-model';
import { href } from '../router';
import { AuthImage } from './FieldPhotoPage';

const go = (path: string) => {
  window.location.hash = href(path);
};

// ---------------------------------------------------------------- danh sách album của dự án

export function PhotoAlbumProjectPage({ projectId }: { projectId: string }) {
  const list = useLoad(() => api.get<AlbumList>(`/du-an/${projectId}/album-anh`), [projectId]);
  const [ten, setTen] = useState('');
  const [tuNgay, setTuNgay] = useState('');
  const [denNgay, setDenNgay] = useState('');
  const [ghiChu, setGhiChu] = useState('');
  const columns: Column<AlbumSummary>[] = [
    { key: 'ten', header: 'Album', wide: true, render: (r) => <a href={href(`album-anh/${r.id}`)}>{r.ten}</a> },
    { key: 'dot', header: 'Đợt', render: (r) => periodText(r.tuNgay, r.denNgay, formatDate) || '—' },
    { key: 'anh', header: 'Số ảnh', numeric: true, render: (r) => r.soAnh },
    { key: 'chiaSe', header: 'Đang chia sẻ', numeric: true, render: (r) => r.soChiaSeConHieuLuc },
    { key: 'luc', header: 'Lập lúc', render: (r) => vnDateTime(r.luc) },
  ];
  return (
    <section>
      <Breadcrumb items={[{ label: 'Dự án', href: href(`du-an/${projectId}`) }, { label: 'Album ảnh' }]} />
      <PageHeader title="Album ảnh chia sẻ" />
      <Notice tone="tin" passive>
        Album gom ảnh 360 và ảnh hiện trường theo đợt (họp giao ban, xác nhận khối lượng) để chia sẻ có hạn cho chủ đầu tư, tư vấn giám sát
        có tài khoản của dự án. Mỗi lần họ mở, xem, tải ảnh đều được ghi lại.
      </Notice>
      <Status state={list}>
        {(data) => (
          <>
            {data.duocQuanLy && (
              <Card title="Lập album mới">
                <TextInput label="Tên album" required value={ten} placeholder="Ví dụ: Giao ban tuần 49" onChange={(e) => setTen(e.target.value)} />
                <div className="ui-thanh">
                  <DateInput label="Từ ngày" value={tuNgay} onChange={(e) => setTuNgay(e.target.value)} />
                  <DateInput label="Đến ngày" value={denNgay} onChange={(e) => setDenNgay(e.target.value)} />
                </div>
                <TextArea label="Ghi chú" value={ghiChu} onChange={(e) => setGhiChu(e.target.value)} />
                <FormActions>
                  <ActionButton
                    action={() =>
                      api.post<{ id: string }>(`/du-an/${projectId}/album-anh`, {
                        ten,
                        ...(tuNgay ? { tuNgay } : {}),
                        ...(denNgay ? { denNgay } : {}),
                        ...(ghiChu.trim() ? { ghiChu } : {}),
                      })
                    }
                    onDone={(created) => go(`album-anh/${(created as { id: string }).id}`)}
                  >
                    Lập album
                  </ActionButton>
                </FormActions>
              </Card>
            )}
            <Card title="Các album của dự án">
              <DataTable
                caption="Album ảnh của dự án"
                columns={columns}
                rows={data.album}
                rowKey={(r) => r.id}
                empty={{ title: 'Chưa có album nào.', hint: data.duocQuanLy ? 'Lập album ở trên rồi chọn ảnh theo đợt.' : 'Chỉ huy trưởng lập album để chia sẻ ảnh.' }}
              />
            </Card>
          </>
        )}
      </Status>
    </section>
  );
}

// ---------------------------------------------------------------- một album (trong công ty)

export function PhotoAlbumDetailPage({ albumId }: { albumId: string }) {
  const detail = useLoad(() => api.get<AlbumDetail>(`/album-anh/${albumId}`), [albumId]);
  const [picking, setPicking] = useState(false);
  const [sharing, setSharing] = useState(false);
  return (
    <Status state={detail}>
      {(album) => (
        <section>
          <Breadcrumb items={[{ label: 'Album ảnh', href: href(`du-an/${album.duAnId}/album-anh`) }, { label: album.ten }]} />
          <PageHeader
            title={album.ten}
            actions={
              album.duocQuanLy ? (
                <>
                  <Button variant="phu" onClick={() => setPicking(true)}>
                    Thêm ảnh
                  </Button>
                  <Button variant="chinh" onClick={() => setSharing(true)}>
                    Chia sẻ
                  </Button>
                </>
              ) : undefined
            }
          >
            {periodText(album.tuNgay, album.denNgay, formatDate) && <p className="ui-chu-phu">Đợt {periodText(album.tuNgay, album.denNgay, formatDate)}</p>}
            {album.ghiChu && <p className="ui-chu-phu">{album.ghiChu}</p>}
          </PageHeader>
          <Card title={`Ảnh trong album (${album.anh.length})`}>
            {album.anh.length === 0 ? (
              <EmptyState title="Album chưa có ảnh." hint={album.duocQuanLy ? 'Bấm "Thêm ảnh" để chọn ảnh 360, ảnh hiện trường theo đợt.' : undefined} />
            ) : (
              <div className="ui-luoi-anh">
                {album.anh.map((item) => (
                  <article key={item.id} className="ui-anh-o">
                    <div className="ui-anh-khung">{item.conTep && <AuthImage path={`/album-anh/${album.id}/anh/${item.id}/tep`} alt={item.chuThich ?? item.tenTep ?? ''} />}</div>
                    <p className="ui-anh-ten">{item.tenTep ?? 'Ảnh gốc không còn'}</p>
                    <p className="ui-anh-phu">
                      {SOURCE_LABELS[item.loai]}
                      {item.ngayChup && ` · ${formatDate(item.ngayChup)}`}
                    </p>
                    {item.chuThich && <p className="ui-anh-phu">{item.chuThich}</p>}
                    {item.moTa && <p className="ui-anh-phu">{item.moTa}</p>}
                    {!item.conTep && <StatusBadge tone="loi">Ảnh gốc đã bị xóa — người ngoài không thấy ảnh này</StatusBadge>}
                    {album.duocQuanLy && (
                      <ActionButton variant="chu" small confirm="Bỏ ảnh này khỏi album?" action={() => api.delete(`/album-anh/${album.id}/anh/${item.id}`)} onDone={detail.reload}>
                        Bỏ khỏi album
                      </ActionButton>
                    )}
                  </article>
                ))}
              </div>
            )}
          </Card>
          {album.duocQuanLy && <ShareTable album={album} onChanged={detail.reload} />}
          {album.duocQuanLy && <ViewLog albumId={album.id} />}
          {picking && (
            <CandidatePicker
              album={album}
              onClose={() => setPicking(false)}
              onAdded={() => {
                setPicking(false);
                detail.reload();
              }}
            />
          )}
          {sharing && (
            <ShareDialog
              album={album}
              onClose={() => setSharing(false)}
              onShared={() => {
                setSharing(false);
                detail.reload();
              }}
            />
          )}
        </section>
      )}
    </Status>
  );
}

/** Đường dẫn ảnh thu nhỏ của ảnh ứng viên (ảnh 360: tệp ảnh; ảnh hiện trường: bản thu nhỏ của thư viện TQ-4). */
export function candidateThumb(c: Pick<AlbumCandidate, 'loai' | 'id'>): string {
  return c.loai === 'ANH_360' ? `/anh-360/${c.id}/tep` : `/anh-hien-truong/${c.id}/thu-nho`;
}

function CandidatePicker({ album, onClose, onAdded }: { album: AlbumDetail; onClose: () => void; onAdded: () => void }) {
  const [tu, setTu] = useState(album.tuNgay?.slice(0, 10) ?? '');
  const [den, setDen] = useState(album.denNgay?.slice(0, 10) ?? '');
  const [query, setQuery] = useState({ tu, den });
  const [selected, setSelected] = useState<string[]>([]);
  const [captions, setCaptions] = useState<Record<string, string>>({});
  const params = new URLSearchParams({ ...(query.tu ? { tu: query.tu } : {}), ...(query.den ? { den: query.den } : {}) }).toString();
  const candidates = useLoad(() => api.get<{ anh: AlbumCandidate[]; gioiHan: number }>(`/du-an/${album.duAnId}/album-anh/anh-ung-vien${params ? `?${params}` : ''}`), [album.duAnId, params]);
  const footer = (
    <>
      <Button variant="phu" onClick={onClose}>
        Đóng
      </Button>
      <ActionButton
        action={async () => {
          const all = candidates.data?.anh ?? [];
          const picked = all.filter((c) => selected.includes(candidateKey(c)));
          if (picked.length === 0) throw new Error('Chọn ít nhất một ảnh.');
          return api.post(`/album-anh/${album.id}/anh`, {
            anh: picked.map((c) => ({ loai: c.loai, id: c.id, ...(captions[candidateKey(c)]?.trim() ? { chuThich: captions[candidateKey(c)] } : {}) })),
          });
        }}
        onDone={onAdded}
      >
        {`Thêm ${selected.length} ảnh vào album`}
      </ActionButton>
    </>
  );
  return (
    <Dialog open title="Chọn ảnh theo đợt" onClose={onClose} footer={footer}>
      <div className="ui-thanh ui-thanh-khung">
        <DateInput label="Từ ngày" value={tu} onChange={(e) => setTu(e.target.value)} />
        <DateInput label="Đến ngày" value={den} onChange={(e) => setDen(e.target.value)} />
        <Button variant="phu" onClick={() => setQuery({ tu, den })}>
          Lọc
        </Button>
      </div>
      <Status state={candidates}>
        {(data) => {
          const fresh = freshCandidates(data.anh, album.anh);
          if (fresh.length === 0) return <EmptyState title="Không còn ảnh nào trong đợt này để thêm." hint="Đổi khoảng ngày, hoặc ảnh đã có hết trong album." />;
          return (
            <>
              {data.anh.length >= data.gioiHan && <Notice passive>{`Chỉ hiện ${data.gioiHan} ảnh mới nhất; thu hẹp khoảng ngày để thấy ảnh khác.`}</Notice>}
              <div className="ui-luoi-anh">
                {fresh.map((c) => {
                  const key = candidateKey(c);
                  const on = selected.includes(key);
                  return (
                    <article key={key} className="ui-anh-o">
                      <CheckInput checked={on} onChange={(e) => setSelected((cur) => (e.target.checked ? [...cur, key] : cur.filter((k) => k !== key)))}>
                        <span className="ui-an">{`Chọn ${c.tenTep}`}</span>
                      </CheckInput>
                      <div className="ui-anh-khung">
                        <AuthImage path={candidateThumb(c)} alt="" />
                      </div>
                      <p className="ui-anh-phu">
                        {c.loai === 'ANH_360' ? SOURCE_LABELS.ANH_360 : (c.nguon && FIELD_SOURCE_LABELS[c.nguon]) || SOURCE_LABELS.ANH_HIEN_TRUONG}
                        {c.ngayChup && ` · ${formatDate(c.ngayChup)}`}
                      </p>
                      {c.moTa && <p className="ui-anh-phu">{c.moTa}</p>}
                      {on && (
                        <TextInput label={`Chú thích cho ${c.tenTep}`} value={captions[key] ?? ''} maxLength={500} onChange={(e) => setCaptions((cur) => ({ ...cur, [key]: e.target.value }))} />
                      )}
                    </article>
                  );
                })}
              </div>
            </>
          );
        }}
      </Status>
    </Dialog>
  );
}

function ShareDialog({ album, onClose, onShared }: { album: AlbumDetail; onClose: () => void; onShared: () => void }) {
  const people = useLoad(() => api.get<Recipient[]>(`/album-anh/${album.id}/nguoi-nhan`), [album.id]);
  const [nguoiDungId, setNguoiDungId] = useState('');
  const [hetHan, setHetHan] = useState(() => vnDayPlus(new Date(), 7));
  const [lyDo, setLyDo] = useState('');
  const [choTai, setChoTai] = useState(false);
  const footer = (
    <>
      <Button variant="phu" onClick={onClose}>
        Đóng
      </Button>
      <ActionButton
        action={async () => {
          if (!nguoiDungId) throw new Error('Chọn người nhận.');
          const expiry = expiryFromDay(hetHan);
          if (!expiry) throw new Error('Phải ghi hạn chia sẻ.');
          return api.post(`/album-anh/${album.id}/chia-se`, { nguoiDungId, hetHan: expiry, lyDo, choTai });
        }}
        onDone={onShared}
      >
        Chia sẻ
      </ActionButton>
    </>
  );
  return (
    <Dialog open title={`Chia sẻ album "${album.ten}"`} onClose={onClose} footer={footer}>
      {album.anh.length === 0 && <Notice tone="cho">Album chưa có ảnh nào để chia sẻ.</Notice>}
      <Status state={people}>
        {(list) =>
          list.length === 0 ? (
            <Notice tone="cho">Dự án chưa có tài khoản chủ đầu tư, tư vấn giám sát nào. Nhờ quản trị lập tài khoản ngoài cho họ trước.</Notice>
          ) : (
            <SelectInput label="Người nhận" required value={nguoiDungId} onChange={(e) => setNguoiDungId(e.target.value)}>
              <option value="">— Chọn chủ đầu tư, tư vấn giám sát —</option>
              {list.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.hoTen}
                </option>
              ))}
            </SelectInput>
          )
        }
      </Status>
      <DateInput label="Hạn đến hết ngày" required value={hetHan} hint="Bắt buộc; không quá số ngày tối đa công ty cấu hình (mặc định 30 ngày)." onChange={(e) => setHetHan(e.target.value)} />
      <TextArea label="Lý do chia sẻ" required value={lyDo} placeholder="Ví dụ: Họp giao ban tuần 49" onChange={(e) => setLyDo(e.target.value)} />
      <CheckInput checked={choTai} onChange={(e) => setChoTai(e.target.checked)}>
        Cho tải ảnh về (mặc định chỉ xem)
      </CheckInput>
    </Dialog>
  );
}

function ShareTable({ album, onChanged }: { album: AlbumDetail; onChanged: () => void }) {
  const columns: Column<AlbumShare>[] = [
    { key: 'nguoi', header: 'Người nhận', render: (r) => r.nguoiDung ?? '—' },
    {
      key: 'trangThai',
      header: 'Trạng thái',
      render: (r) => {
        const s = shareStateText(r);
        return <StatusBadge tone={s.tone}>{s.text}</StatusBadge>;
      },
    },
    { key: 'han', header: 'Hạn', render: (r) => vnDateTime(r.hetHan) },
    { key: 'quyen', header: 'Được', render: (r) => (r.choTai ? 'Xem và tải' : 'Chỉ xem') },
    { key: 'lyDo', header: 'Lý do', wide: true, render: (r) => r.lyDo },
    { key: 'mo', header: 'Số lần mở', numeric: true, render: (r) => r.soLanMo },
    { key: 'moCuoi', header: 'Mở lần cuối', render: (r) => vnDateTime(r.moLanCuoi) },
    {
      key: 'nut',
      header: '',
      render: (r) =>
        !r.thuHoiLuc && r.conHieuLuc ? (
          <ActionButton variant="chu" small confirm={`Thu hồi chia sẻ cho ${r.nguoiDung ?? 'người này'}?`} action={() => api.post(`/album-anh/chia-se/${r.id}/thu-hoi`, {})} onDone={onChanged}>
            Thu hồi
          </ActionButton>
        ) : null,
    },
  ];
  return (
    <Card title="Đã chia sẻ cho">
      <DataTable caption="Chia sẻ album" columns={columns} rows={album.chiaSe} rowKey={(r) => r.id} empty={{ title: 'Chưa chia sẻ cho ai.' }} />
    </Card>
  );
}

function ViewLog({ albumId }: { albumId: string }) {
  const views = useLoad(() => api.get<AlbumView[]>(`/album-anh/${albumId}/luot-xem`), [albumId]);
  const columns: Column<AlbumView>[] = [
    { key: 'luc', header: 'Lúc', render: (r) => vnDateTime(r.luc) },
    { key: 'nguoi', header: 'Ai', render: (r) => r.nguoiDung ?? '—' },
    { key: 'thaoTac', header: 'Làm gì', render: (r) => (r.thaoTac ? VIEW_ACTION_LABELS[r.thaoTac] ?? r.thaoTac : '—') },
  ];
  return (
    <Card title="Lượt xem của người ngoài">
      <Status state={views}>
        {(rows) => <DataTable caption="Lượt xem album" columns={columns} rows={rows} rowKey={(r, i) => `${r.luc}-${i}`} empty={{ title: 'Chưa có ai mở album.' }} />}
      </Status>
    </Card>
  );
}

// ---------------------------------------------------------------- phía tài khoản ngoài

export function SharedAlbumPage({ shareId }: { shareId: string | null }) {
  return shareId ? <SharedAlbumView shareId={shareId} /> : <SharedAlbumList />;
}

function SharedAlbumList() {
  const list = useLoad(() => api.get<SharedAlbumSummary[]>('/album-anh/duoc-chia-se'), []);
  const columns: Column<SharedAlbumSummary>[] = [
    { key: 'ten', header: 'Album', wide: true, render: (r) => <a href={href(`album-duoc-chia-se/${r.id}`)}>{r.ten}</a> },
    { key: 'dot', header: 'Đợt', render: (r) => periodText(r.tuNgay, r.denNgay, formatDate) || '—' },
    { key: 'anh', header: 'Số ảnh', numeric: true, render: (r) => r.soAnh },
    { key: 'quyen', header: 'Được', render: (r) => (r.choTai ? 'Xem và tải' : 'Chỉ xem') },
    { key: 'han', header: 'Xem được đến', render: (r) => vnDateTime(r.hetHan) },
  ];
  return (
    <section>
      <Breadcrumb items={[{ label: 'Album được chia sẻ' }]} />
      <PageHeader title="Album ảnh được chia sẻ" />
      <Status state={list}>
        {(rows) => (
          <DataTable
            caption="Album ảnh được chia sẻ cho tôi"
            columns={columns}
            rows={rows}
            rowKey={(r) => r.id}
            empty={{ title: 'Chưa có album nào đang chia sẻ cho anh/chị.', hint: 'Album hết hạn hoặc đã thu hồi không còn hiện ở đây.' }}
          />
        )}
      </Status>
    </section>
  );
}

function SharedAlbumView({ shareId }: { shareId: string }) {
  const album = useLoad(() => api.get<SharedAlbum>(`/album-anh/duoc-chia-se/${shareId}`), [shareId]);
  return (
    <section>
      <Breadcrumb items={[{ label: 'Album được chia sẻ', href: href('album-duoc-chia-se') }, { label: album.data?.ten ?? 'Album' }]} />
      <Status state={album}>
        {(a) => (
          <>
            <PageHeader title={a.ten}>
              {periodText(a.tuNgay, a.denNgay, formatDate) && <p className="ui-chu-phu">Đợt {periodText(a.tuNgay, a.denNgay, formatDate)}</p>}
              {a.ghiChu && <p className="ui-chu-phu">{a.ghiChu}</p>}
            </PageHeader>
            <Notice tone="tin" passive>
              {`Xem được đến ${vnDateTime(a.hetHan)}. ${a.choTai ? 'Anh/chị được tải ảnh về.' : 'Chia sẻ này chỉ cho xem, không cho tải ảnh.'} Mỗi lần mở, xem, tải đều được ghi lại.`}
            </Notice>
            {a.anh.length === 0 ? (
              <EmptyState title="Album chưa có ảnh." />
            ) : (
              <div className="ui-luoi-anh">
                {a.anh.map((photo) => (
                  <article key={photo.id} className="ui-anh-o">
                    <div className="ui-anh-khung">
                      <AuthImage path={`/album-anh/duoc-chia-se/${shareId}/anh/${photo.id}/tep?xem=1`} alt={photo.chuThich ?? photo.tenTep} />
                    </div>
                    <p className="ui-anh-ten">{photo.chuThich ?? photo.tenTep}</p>
                    <p className="ui-anh-phu">
                      {SOURCE_LABELS[photo.loai]}
                      {photo.ngayChup && ` · ${formatDate(photo.ngayChup)}`}
                    </p>
                    {photo.moTa && <p className="ui-anh-phu">{photo.moTa}</p>}
                    {a.choTai && (
                      <ActionButton variant="chu" small action={() => downloadFile(`/album-anh/duoc-chia-se/${shareId}/anh/${photo.id}/tep`, photo.tenTep)}>
                        Tải ảnh
                      </ActionButton>
                    )}
                  </article>
                ))}
              </div>
            )}
          </>
        )}
      </Status>
    </section>
  );
}
