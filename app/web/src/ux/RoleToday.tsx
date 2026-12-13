// UX mục A.3: Hôm nay khác nhau theo vai trò. Số lấy từ phân hệ sẵn có; lỗi quyền thì bỏ thẻ, không chặn trang.
// KT-VT-3 (issue #53): vai trò tính theo dự án đang chọn; đổi dự án thì xóa thời tiết cũ; lỗi tải sức khỏe dự án báo lỗi, có nút thử lại.
import { useEffect, useState } from 'react';
import { api } from '../api';
import type { Me } from '../components/common';
import { Button, ButtonLink, Card, HealthDot, Notice } from '../components/ui';
import { formatMoney } from '../format';
import { href } from '../router';
import { loadProjectHealth, type ProjectHealthRow } from '../projects/health-model';
import type { TodayTask } from '../today/model';
import { roleFamilyAt } from './role-menu';

interface ForecastView {
  khoang?: { thu?: string | number; chi?: string | number }[];
}

interface DiaryWeather {
  weatherMorning?: string | null;
  weatherAfternoon?: string | null;
  weatherNight?: string | null;
}

function money(value: string | number | undefined): string {
  if (value === undefined || value === null) return '—';
  return `${formatMoney(String(value))} đồng`;
}

export function RoleToday({ projectId, tasks }: { projectId: string | null; tasks: TodayTask[] }) {
  const [me, setMe] = useState<Me | null>(null);
  const [red, setRed] = useState<ProjectHealthRow[]>([]);
  // Lỗi tải sức khỏe dự án khác với "không có công trình đỏ": giữ riêng để không kết luận sai.
  const [healthError, setHealthError] = useState(false);
  const [healthTry, setHealthTry] = useState(0);
  const [cash, setCash] = useState<ForecastView | null>(null);
  const [weather, setWeather] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api.get<Me>('/toi').then((row) => !cancelled && setMe(row)).catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const family = roleFamilyAt(me, projectId);

  useEffect(() => {
    if (family !== 'giam-doc') return;
    let cancelled = false;
    setHealthError(false);
    loadProjectHealth()
      .then((list) => {
        if (cancelled) return;
        setRed((list.duAn ?? []).filter((row) => row.den?.tong?.mau === 'DO'));
      })
      .catch(() => {
        if (cancelled) return;
        setRed([]);
        setHealthError(true);
      });
    api
      .get<ForecastView>('/dong-tien/du-bao?soNgay=7')
      .then((row) => !cancelled && setCash(row))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [family, healthTry]);

  useEffect(() => {
    // Đổi dự án: bỏ thời tiết của dự án trước ngay, kể cả khi dự án mới chưa có nhật ký hôm nay.
    setWeather(null);
    if (family !== 'chi-huy' || !projectId) return;
    let cancelled = false;
    const day = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });
    api
      .get<DiaryWeather[]>(`/du-an/${projectId}/nhat-ky?tuNgay=${day}&denNgay=${day}`)
      .then((rows) => {
        if (cancelled || !Array.isArray(rows) || rows.length === 0) return;
        const row = rows[0];
        const parts = [row.weatherMorning && `Sáng ${row.weatherMorning}`, row.weatherAfternoon && `chiều ${row.weatherAfternoon}`, row.weatherNight && `đêm ${row.weatherNight}`].filter(Boolean);
        setWeather(parts.length ? parts.join(', ') : null);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [family, projectId]);

  if (!family) return null;
  const project = projectId ? `du-an/${projectId}` : 'du-an';
  const approvals = tasks.filter((task) => task.nhom === 'TOI_DUYET').slice(0, 4);
  const week = cash?.khoang?.[0];

  if (family === 'giam-doc') {
    return (
      <Card title="Việc của giám đốc">
        <p className="ui-chu-phu">Công trình đèn đỏ và tiền dự kiến trong 7 ngày tới. Dự báo theo hạn thanh toán, không phải ngày tiền chắc chắn về.</p>
        {healthError ? (
          <Notice tone="loi">
            Chưa tải được đèn sức khỏe dự án, nên chưa biết có công trình đèn đỏ hay không.{' '}
            <Button variant="phu" small onClick={() => setHealthTry((n) => n + 1)}>
              Thử lại
            </Button>
          </Notice>
        ) : red.length === 0 ? (
          <p>Không có công trình đèn đỏ trong các dự án bạn xem được.</p>
        ) : (
          <ul className="vt-den-do" aria-label="Công trình đèn đỏ">
            {red.map((row) => (
              <li key={row.duAnId}>
                <a href={href(`du-an/${row.duAnId}`)}>
                  <HealthDot mau="DO" compact label="Đèn" />
                  <strong>{row.ten}</strong>
                  <span className="ui-chu-phu ui-chu-nho">{row.ma}</span>
                </a>
              </li>
            ))}
          </ul>
        )}
        <p>
          Tuần này dự kiến thu {money(week?.thu)}, chi {money(week?.chi)}.
        </p>
        <div className="ui-hanh-dong">
          <ButtonLink href={href('tong-quan')}>Mở tổng quan</ButtonLink>
          <ButtonLink href={href(projectId ? `${project}/dong-tien` : 'du-an')} variant="phu">Mở dòng tiền</ButtonLink>
        </div>
      </Card>
    );
  }

  if (family === 'chi-huy') {
    return (
      <Card title="Việc của chỉ huy trưởng">
        <p className="ui-chu-phu">{weather ? `Thời tiết nhật ký hôm nay: ${weather}.` : 'Chưa có thời tiết trong nhật ký hôm nay. Ô thời tiết nằm ở bước 1 khi lập nhật ký.'}</p>
        <ButtonLink className="ux-nut-to" href={href(projectId ? `${project}/nhat-ky/lap` : 'du-an')}>Lập nhật ký hôm nay</ButtonLink>
        <div className="ui-hanh-dong">
          <ButtonLink href={href(projectId ? `${project}/nghiem-thu` : 'du-an')} variant="phu">Nghiệm thu hôm nay</ButtonLink>
          <ButtonLink href={href(projectId ? `${project}/cham-cong` : 'du-an')} variant="phu">Nhân lực, chấm công</ButtonLink>
        </div>
      </Card>
    );
  }

  if (family === 'ke-toan') {
    return (
      <Card title="Việc của kế toán">
        <p className="ui-chu-phu">Hồ sơ đang chờ bạn và chỗ lập hóa đơn, thanh toán.</p>
        {approvals.length === 0 ? (
          <p>Không có chứng từ chờ bạn duyệt trong danh sách hôm nay.</p>
        ) : (
          <ul className="ui-ds-gon" aria-label="Hồ sơ chờ kế toán">
            {approvals.map((task) => (
              <li key={`${task.maNguon}:${task.doiTuongId}`}>
                <a href={href(task.duongDan)}>{task.tieuDe}</a>
              </li>
            ))}
          </ul>
        )}
        <div className="ui-hanh-dong">
          <ButtonLink href={href(projectId ? `${project}/thanh-toan` : 'du-an')}>Kỳ thanh toán</ButtonLink>
          <ButtonLink href={href(projectId ? `${project}/dong-tien` : 'du-an')} variant="phu">Hóa đơn, dòng tiền</ButtonLink>
          <ButtonLink href={href('cho-toi-duyet')} variant="phu">Xem hết hàng chờ duyệt</ButtonLink>
        </div>
      </Card>
    );
  }

  return (
    <Card title="Việc của đội trưởng">
      <p className="ui-chu-phu">Chấm công tổ đội và khối lượng trong ngày.</p>
      <div className="ui-hanh-dong">
        <ButtonLink className="ux-nut-to" href={href(projectId ? `${project}/cham-cong/lap` : 'du-an')}>Chấm công hôm nay</ButtonLink>
        <ButtonLink href={href(projectId ? `${project}/san-luong` : 'du-an')} variant="phu">Khối lượng, sản lượng</ButtonLink>
        <ButtonLink href={href(projectId ? `${project}/nhat-ky/lap` : 'du-an')} variant="phu">Nhật ký</ButtonLink>
      </div>
    </Card>
  );
}
