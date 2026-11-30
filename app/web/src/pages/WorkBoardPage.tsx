// M20-3 (docs/53 mục 6.5): bảng việc của đơn vị, dự án — cột trên máy tính, danh sách trên điện thoại, thống kê đúng hạn theo người.
import { useState } from 'react';
import { api } from '../api';
import { Status, useLoad } from '../components/common';
import { Breadcrumb, DataTable, PageHeader, SelectInput, StatusBadge, type Column } from '../components/ui';
import { formatDate } from '../format';
import { href } from '../router';
import { useNarrow } from '../schedule/useNarrow';
import { BOARD_STATUSES, TASK_PRIORITY_LABELS, TASK_STATUS_LABELS, onTimeByPerson, punctuality, statusTone, todayInVietnam, type PunctualRow, type WorkListItem, type WorkPerson } from '../work/model';

export function WorkBoardPage({ narrow }: { narrow?: boolean }) {
  const auto = useNarrow();
  const phone = narrow ?? auto;
  const state = useLoad(async () => {
    const [tasks, people] = await Promise.all([
      api.get<WorkListItem[]>('/cong-viec'),
      api.get<WorkPerson[]>('/cong-viec/nguoi').catch(() => [] as WorkPerson[]),
    ]);
    return { tasks, people };
  }, []);
  return (
    <section>
      <Breadcrumb items={[{ label: 'Việc của tôi', href: href('cong-viec') }, { label: 'Bảng việc' }]} />
      <PageHeader title="Bảng việc">
        <p className="ui-chu-phu">Việc trong phạm vi mình được xem. Việc hủy không tính vào đúng hạn. Số ngày trễ sau khi duyệt nằm ở phần đánh giá của từng việc.</p>
      </PageHeader>
      <Status state={state}>{(data) => <Board phone={phone} tasks={data.tasks} people={data.people} />}</Status>
    </section>
  );
}

function Board({ phone, tasks, people }: { phone: boolean; tasks: WorkListItem[]; people: WorkPerson[] }) {
  const [personId, setPersonId] = useState('');
  const [due, setDue] = useState('');
  const [priority, setPriority] = useState('');
  const today = todayInVietnam();
  const nameOf = new Map(people.map((person) => [person.id, person.hoTen]));
  const name = (id: string) => nameOf.get(id) ?? 'Không rõ tên';
  const filtered = tasks.filter((task) => {
    if (personId && task.nguoiThucHienId !== personId) return false;
    if (priority && task.uuTien !== priority) return false;
    const kind = punctuality(task, today);
    if (due === 'QUA_HAN' && kind !== 'QUA_HAN') return false;
    if (due === 'CON_HAN' && kind !== 'DUNG_HAN') return false;
    return true;
  });
  const peopleIds = [...new Set(tasks.map((task) => task.nguoiThucHienId))];
  const stats = onTimeByPerson(filtered, today);
  const columns: Column<PunctualRow>[] = [
    { key: 'nguoi', header: 'Người', wide: true, render: (row) => name(row.nguoiId) },
    { key: 'so', header: 'Số việc', numeric: true, render: (row) => row.soViec },
    { key: 'dung', header: 'Đúng hạn', numeric: true, render: (row) => row.dungHan },
    { key: 'qua', header: 'Quá hạn', numeric: true, render: (row) => row.quaHan },
  ];
  return (
    <>
      <div className="ui-thanh ui-thanh-khung">
        <SelectInput label="Người" value={personId} onChange={(e) => setPersonId(e.target.value)}>
          <option value="">Mọi người</option>
          {peopleIds.map((id) => <option key={id} value={id}>{name(id)}</option>)}
        </SelectInput>
        <SelectInput label="Hạn" value={due} onChange={(e) => setDue(e.target.value)}>
          <option value="">Mọi hạn</option>
          <option value="QUA_HAN">Quá hạn</option>
          <option value="CON_HAN">Còn hạn</option>
        </SelectInput>
        <SelectInput label="Ưu tiên" value={priority} onChange={(e) => setPriority(e.target.value)}>
          <option value="">Mọi mức</option>
          {Object.entries(TASK_PRIORITY_LABELS).map(([code, text]) => <option key={code} value={code}>{text}</option>)}
        </SelectInput>
      </div>
      {phone ? <PhoneList tasks={filtered} name={name} today={today} /> : <Columns tasks={filtered} name={name} today={today} />}
      <DataTable columns={columns} rows={stats} rowKey={(row) => row.nguoiId} caption="Đúng hạn theo người" empty={{ title: 'Chưa có việc để thống kê.', hint: 'Việc hủy không được tính.' }} />
    </>
  );
}

function Card({ task, name, today }: { task: WorkListItem; name: (id: string) => string; today: string }) {
  const kind = punctuality(task, today);
  return (
    <li className="ui-the ui-the-gon ui-the-viec">
      <div className="ui-the-gon-dau">
        <a href={href(`cong-viec/${task.id}`)}>{task.so} — {task.tieuDe}</a>
        <StatusBadge tone={statusTone(task.trangThai)}>{TASK_STATUS_LABELS[task.trangThai] ?? task.trangThai}</StatusBadge>
      </div>
      <p className="ui-chu-phu">{name(task.nguoiThucHienId)} · hạn {formatDate(task.hanHieuLuc)} · {TASK_PRIORITY_LABELS[task.uuTien] ?? task.uuTien}{kind === 'QUA_HAN' ? ' · quá hạn' : ''}</p>
    </li>
  );
}

function PhoneList({ tasks, name, today }: { tasks: WorkListItem[]; name: (id: string) => string; today: string }) {
  return (
    <>
      {BOARD_STATUSES.map((status) => {
        const rows = tasks.filter((task) => task.trangThai === status);
        if (rows.length === 0) return null;
        return (
          <section key={status}>
            <h2>{TASK_STATUS_LABELS[status]}</h2>
            <ul className="ui-ds-the">
              {rows.map((task) => <Card key={task.id} task={task} name={name} today={today} />)}
            </ul>
          </section>
        );
      })}
    </>
  );
}

function Columns({ tasks, name, today }: { tasks: WorkListItem[]; name: (id: string) => string; today: string }) {
  return (
    <div className="ui-bang-cot">
      <div className="ui-bang-cot-hang">
        {BOARD_STATUSES.map((status) => {
          const rows = tasks.filter((task) => task.trangThai === status);
          return (
            <section key={status} className="ui-cot-viec">
              <h2>{TASK_STATUS_LABELS[status]} <StatusBadge tone={statusTone(status)}>{rows.length}</StatusBadge></h2>
              <ul className="ui-ds-the">
                {rows.map((task) => <Card key={task.id} task={task} name={name} today={today} />)}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}
