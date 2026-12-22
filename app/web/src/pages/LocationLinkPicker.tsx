// GY-0023, GY-0023b: gắn ảnh, bản vẽ, biên bản nghiệm thu, hồ sơ, lỗi vào tem vị trí bằng cách chọn trong danh sách của dự án (trước đây phải gõ mã nội bộ mà giao diện không hiện).
// Danh sách lấy từ API sẵn có nên chỉ hiện mục người dùng được xem; máy chủ vẫn kiểm quyền lúc gắn.
import { useState } from 'react';
import { api } from '../api';
import { ActionButton, Status, useLoad } from '../components/common';
import { Button, EmptyState, SelectInput, TextInput } from '../components/ui';
import type { SearchHit } from '../docstore/search-model';
import { formatDate, label } from '../format';

const LINK_OPTIONS = [
  ['ANH', 'Ảnh hiện trường'],
  ['ANH_360', 'Ảnh 360'],
  ['BAN_VE', 'Bản vẽ'],
  ['NGHIEM_THU', 'Biên bản nghiệm thu (mục Nghiệm thu)'],
  ['HO_SO', 'Hồ sơ (văn bản trong kho hồ sơ)'],
  ['LOI', 'Lỗi, tồn tại'],
] as const;
type LinkKind = (typeof LINK_OPTIONS)[number][0];

interface Choice { id: string; ten: string }

const EMPTY: Record<LinkKind, { title: string; hint: string }> = {
  ANH: { title: 'Dự án chưa có ảnh hiện trường', hint: 'Ảnh lấy từ nhật ký, nghiệm thu, tồn tại, phiếu kho của dự án.' },
  ANH_360: { title: 'Dự án chưa có ảnh 360', hint: 'Tải ảnh ở mục Ảnh 360 trước.' },
  BAN_VE: { title: 'Dự án chưa có bản vẽ', hint: 'Thêm bản vẽ ở mục Hồ sơ dự án trước.' },
  NGHIEM_THU: { title: 'Dự án chưa có biên bản nghiệm thu', hint: 'Lập biên bản ở mục Nghiệm thu trước.' },
  HO_SO: { title: 'Không có hồ sơ khớp trong dự án này', hint: 'Thử từ khóa khác, gõ không dấu cũng được. Hồ sơ mới thì tải lên ở mục Hồ sơ dự án trước. Biên bản lập ở mục Nghiệm thu thì chọn loại "Biên bản nghiệm thu".' },
  LOI: { title: 'Dự án chưa có lỗi, tồn tại', hint: 'Ghi ở mục Đề trình, tồn tại trước.' },
};

async function loadChoices(projectId: string, kind: LinkKind, keyword: string): Promise<Choice[]> {
  switch (kind) {
    case 'BAN_VE': {
      const rows = await api.get<{ id: string; soHieu: string; ten: string }[]>(`/du-an/${projectId}/ban-ve`);
      return rows.map((row) => ({ id: row.id, ten: `${row.soHieu} — ${row.ten}` }));
    }
    case 'LOI': {
      const rows = await api.get<{ id: string; so: string; tieuDe: string }[]>(`/du-an/${projectId}/ton-tai`);
      return rows.map((row) => ({ id: row.id, ten: `${row.so} — ${row.tieuDe}` }));
    }
    case 'NGHIEM_THU': {
      const rows = await api.get<{ id: string; number: string; date: string; location: string | null; status: string; version: number }[]>(`/du-an/${projectId}/nghiem-thu/bien-ban`);
      return rows
        .filter((row) => row.status !== 'HUY')
        .map((row) => ({ id: row.id, ten: [row.version > 1 ? `${row.number} (phiên bản ${row.version})` : row.number, formatDate(row.date), row.location, label(row.status)].filter(Boolean).join(' — ') }));
    }
    case 'ANH_360': {
      const board = await api.get<{ anh: { id: string; diem: string; ngay: string; tep: string }[] }>(`/du-an/${projectId}/anh-360`);
      return board.anh.map((photo) => ({ id: photo.id, ten: `${photo.diem || photo.tep} — ${formatDate(photo.ngay)}` }));
    }
    case 'ANH': {
      const page = await api.get<{ ngay: { ngay: string; anh: { id: string; tenTep: string; chungTu: { nhan: string } }[] }[] }>(`/anh-hien-truong?duAnId=${projectId}&soNgay=31`);
      return page.ngay.flatMap((day) => day.anh.map((photo) => ({ id: photo.id, ten: `${formatDate(day.ngay)} — ${photo.chungTu.nhan} — ${photo.tenTep}` })));
    }
    case 'HO_SO': {
      if (!keyword) return [];
      const found = await api.get<{ ketQua: SearchHit[] }>(`/kho-ho-so/tim?duAnId=${projectId}&q=${encodeURIComponent(keyword)}&soDong=50`);
      const names = new Map(found.ketQua.map((hit) => [hit.taiLieuId, hit.soVanBan ? `${hit.ten} · ${hit.soVanBan}` : hit.ten]));
      return [...names].map(([id, ten]) => ({ id, ten }));
    }
  }
}

export function LocationLinkPicker({ projectId, tagId, linked, onLinked }: { projectId: string; tagId: string; linked: { loai: string; doiTuongId: string }[]; onLinked: () => void }) {
  const [kind, setKind] = useState<LinkKind>('BAN_VE');
  const [targetId, setTargetId] = useState('');
  const [draft, setDraft] = useState('');
  const [keyword, setKeyword] = useState('');
  const choices = useLoad(() => loadChoices(projectId, kind, keyword), [projectId, kind, keyword]);
  const waiting = kind === 'HO_SO' && !keyword;

  return (
    <>
      <SelectInput label="Loại mục" value={kind} onChange={(e) => { setKind(e.target.value as LinkKind); setTargetId(''); }}>
        {LINK_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </SelectInput>
      {kind === 'HO_SO' && (
        <form className="ui-thanh" onSubmit={(e) => { e.preventDefault(); setTargetId(''); setKeyword(draft.trim()); }}>
          <TextInput label="Tìm hồ sơ của dự án" value={draft} onChange={(e) => setDraft(e.target.value)} hint="Ví dụ: ban giao mat bang" />
          <Button type="submit" variant="phu">Tìm hồ sơ</Button>
        </form>
      )}
      {!waiting && (
        <Status state={choices}>
          {(rows) => {
            const free = rows.filter((row) => !linked.some((item) => item.loai === kind && item.doiTuongId === row.id));
            if (rows.length === 0) return <EmptyState title={EMPTY[kind].title} hint={EMPTY[kind].hint} />;
            if (free.length === 0) return <EmptyState title="Đã gắn hết các mục trong danh sách này" />;
            return (
              <>
                <SelectInput label="Chọn mục cần gắn" value={targetId} onChange={(e) => setTargetId(e.target.value)}>
                  <option value="">— Chọn —</option>
                  {free.map((row) => <option key={row.id} value={row.id}>{row.ten}</option>)}
                </SelectInput>
                {targetId && (
                  <ActionButton action={() => api.post(`/tem-vi-tri/${tagId}/gan`, { loai: kind, doiTuongId: targetId })} onDone={() => { setTargetId(''); onLinked(); }}>
                    Gắn
                  </ActionButton>
                )}
              </>
            );
          }}
        </Status>
      )}
    </>
  );
}
