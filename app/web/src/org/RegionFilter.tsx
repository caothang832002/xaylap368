// M32-4 (docs/67 mục 4.2 điểm 6, mục 6.4, 6.6): bộ lọc Khu vực, Đội dùng chung ở Dự án, Tổng quan, Chờ tôi duyệt; ô Khu vực – Đội của dự án.
// Bộ lọc chỉ thu hẹp trong phạm vi người xem đã có (máy chủ lọc, M32-3). Công ty chưa có khu vực nào thì không hiện gì.
import { useState } from 'react';
import { api } from '../api';
import { ActionButton, canDo, useLoad, type Me } from '../components/common';
import { Card, SelectInput, TextArea } from '../components/ui';
import { regionChangeNeedsReason, regionsOf, regionText, teamsOf, withRegion, withTeam, type OrgUnit, type UnitFilter } from './model';

/** Đơn vị còn hiệu lực hôm nay. Lỗi tải thì coi như chưa có đơn vị (bộ lọc ẩn, máy chủ vẫn kiểm). */
export function useOrgUnits() {
  const today = new Date().toISOString().slice(0, 10);
  return useLoad(() => api.get<OrgUnit[]>(`/don-vi?ngay=${today}`).catch(() => [] as OrgUnit[]), []);
}

function RegionTeamSelects({ units, value, onChange, emptyText }: { units: readonly OrgUnit[]; value: UnitFilter; onChange: (next: UnitFilter) => void; emptyText: string }) {
  const regions = regionsOf(units);
  const teams = teamsOf(units, value.khuVucId);
  return (
    <>
      <SelectInput label="Khu vực" value={value.khuVucId} onChange={(e) => onChange(withRegion(value, e.target.value, units))}>
        <option value="">{emptyText}</option>
        {regions.map((r) => (
          <option key={r.id} value={r.id}>
            {r.name}
          </option>
        ))}
      </SelectInput>
      <SelectInput label="Đội" value={value.doiId} onChange={(e) => onChange(withTeam(value, e.target.value, units))}>
        <option value="">{value.khuVucId ? 'Mọi đội của khu vực' : emptyText}</option>
        {teams.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
          </option>
        ))}
      </SelectInput>
    </>
  );
}

/** Hai ô lọc Khu vực, Đội; đặt trong lưới ô lọc sẵn có của trang, hoặc `row` để tự bọc thành một hàng lọc riêng. */
export function RegionFilter({ value, onChange, row }: { value: UnitFilter; onChange: (next: UnitFilter) => void; row?: boolean }) {
  const units = useOrgUnits();
  const list = units.data ?? [];
  if (regionsOf(list).length === 0) return null;
  const selects = <RegionTeamSelects units={list} value={value} onChange={onChange} emptyText="Tất cả" />;
  return row ? <div className="ui-luoi-o">{selects}</div> : selects;
}

/**
 * Thẻ "Khu vực – Đội" ở chi tiết dự án (docs/67 mục 6.6). Người có quyền sửa cây tổ chức (DANH_MUC_SUA toàn công ty, như máy chủ) đổi được;
 * đổi giá trị đã có thì phải ghi lý do (máy chủ ghi nhật ký). Người khác chỉ xem.
 */
export function ProjectRegionCard({ projectId, me, current, onChange }: { projectId: string; me: Me | null; current: { khuVucId: string | null; doiId: string | null }; onChange: () => void }) {
  const units = useOrgUnits();
  const list = units.data ?? [];
  const [value, setValue] = useState<UnitFilter>({ khuVucId: current.khuVucId ?? '', doiId: current.doiId ?? '' });
  const [reason, setReason] = useState('');
  if (regionsOf(list).length === 0) return null;
  const editable = Boolean(me && !me.taiKhoanNgoai && canDo(me, 'DANH_MUC_SUA', null));
  const needReason = regionChangeNeedsReason(current, value);
  return (
    <Card title="Khu vực – Đội">
      {editable ? (
        <div className="ui-luoi-o">
          <RegionTeamSelects units={list} value={value} onChange={setValue} emptyText="Chưa gắn" />
          {needReason && <TextArea label="Lý do đổi khu vực, đội" required value={reason} onChange={(e) => setReason(e.target.value)} hint="Người duyệt theo khu vực được tính lại từ lần quyết định kế tiếp; phiên duyệt đang dở giữ nguyên bậc đã chụp." />}
          <ActionButton
            action={() => api.put(`/du-an/${projectId}/khu-vuc`, { khuVucId: value.khuVucId || null, doiId: value.doiId || null, ...(needReason ? { lyDo: reason.trim() } : {}) })}
            onDone={() => {
              setReason('');
              onChange();
            }}
          >
            Lưu khu vực, đội
          </ActionButton>
        </div>
      ) : (
        <p>{regionText(list, current.khuVucId, current.doiId)}</p>
      )}
    </Card>
  );
}
