// M30-10 (docs/63 mục 6.6): danh sách cuộc họp — sắp tới, đã họp, tôi chủ trì; lọc theo dự án và loại.
import { useState } from 'react';
import { api } from '../api';
import { Status, useLoad, usePermission } from '../components/common';
import { Button, ButtonLink, EmptyState, PageHeader, SelectInput, StatusBadge } from '../components/ui';
import { href } from '../router';
import {
  MEETING_STATUS_LABELS,
  MEETING_TABS,
  hashParam,
  isBusy,
  meetingListPath,
  formatMeetingWhen,
  type MeetingRow,
  type MeetingTab,
} from '../work/meeting';
import { meetingStatusTone, placeOf } from './MeetingBlocks';

interface KindOption {
  ma: string;
  ten: string;
}

interface ProjectOption {
  id: string;
  code: string;
  name: string;
}

function kindName(kinds: KindOption[], code: string): string {
  return kinds.find((item) => item.ma === code)?.ten ?? code;
}

export function MeetingListPage() {
  const canCreate = usePermission('CUOC_HOP_LAP', 'BAT_KY');
  const [tab, setTab] = useState<MeetingTab>('sap-toi');
  const [duAnId, setDuAnId] = useState(() => hashParam(window.location.hash, 'duAnId') ?? '');
  const [loai, setLoai] = useState('');
  const projects = useLoad(() => api.get<ProjectOption[]>('/du-an').catch(() => [] as ProjectOption[]), []);
  const config = useLoad(() => api.get<{ loai: KindOption[] }>('/cuoc-hop/cau-hinh').catch(() => ({ loai: [] as KindOption[] })), []);
  const path = meetingListPath({ tab, duAnId, loai });
  const list = useLoad(() => api.get<MeetingRow[]>(path), [path]);
  const kinds = config.data?.loai ?? [];

  return (
    <section>
      <PageHeader
        title="Cuộc họp"
        actions={canCreate ? <ButtonLink href={href(duAnId ? `cuoc-hop/lap?duAnId=${duAnId}` : 'cuoc-hop/lap')}>Lập cuộc họp</ButtonLink> : undefined}
      >
        Sắp tới, đã họp và cuộc họp tôi chủ trì. Cuộc họp hạn chế mà bạn không dự chỉ hiện là bận.
      </PageHeader>
      <div className="ui-thanh" role="group" aria-label="Nhóm cuộc họp">
        {MEETING_TABS.map((item) => (
          <Button key={item.id} variant={tab === item.id ? 'chinh' : 'phu'} aria-pressed={tab === item.id} onClick={() => setTab(item.id)}>
            {item.label}
          </Button>
        ))}
      </div>
      <div className="ui-luoi-o">
        <SelectInput label="Dự án" value={duAnId} onChange={(event) => setDuAnId(event.target.value)}>
          <option value="">Mọi dự án</option>
          {(projects.data ?? []).map((project) => (
            <option key={project.id} value={project.id}>
              {project.code} — {project.name}
            </option>
          ))}
        </SelectInput>
        {kinds.length > 0 && (
          <SelectInput label="Loại cuộc họp" value={loai} onChange={(event) => setLoai(event.target.value)}>
            <option value="">Mọi loại</option>
            {kinds.map((item) => (
              <option key={item.ma} value={item.ma}>
                {item.ten}
              </option>
            ))}
          </SelectInput>
        )}
      </div>
      <Status state={list}>
        {(rows) =>
          rows.length === 0 ? (
            <EmptyState title="Không có cuộc họp trong nhóm này." hint="Đổi nhóm hoặc bỏ bớt bộ lọc." />
          ) : (
            <ul className="ui-ds-the" aria-label="Danh sách cuộc họp">
              {rows.map((row) =>
                isBusy(row) ? (
                  <li key={row.id} className="ui-the ui-the-gon">
                    <strong>Bận</strong>
                    <span className="ui-chu-phu">{formatMeetingWhen(row.batDau, row.ketThuc)}</span>
                  </li>
                ) : (
                  <li key={row.id}>
                    <a className="ui-the ui-the-gon" href={href(`cuoc-hop/${row.id}`)}>
                      <span className="ui-the-gon-dau">
                        <strong>{row.tieuDe}</strong>
                        <StatusBadge tone={meetingStatusTone(row.trangThai)}>{MEETING_STATUS_LABELS[row.trangThai] ?? row.trangThai}</StatusBadge>
                      </span>
                      <span className="ui-chu-phu">
                        {row.so} · {kindName(kinds, row.loai)} · {formatMeetingWhen(row.batDau, row.ketThuc)} · {placeOf(row)}
                      </span>
                    </a>
                  </li>
                ),
              )}
            </ul>
          )
        }
      </Status>
    </section>
  );
}
