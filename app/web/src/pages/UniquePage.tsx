// docs/72: một trang cho các tính năng hồ sơ thông minh. Chữ tiếng Việt. Máy chủ tính đèn và cảnh báo.
import { useEffect, useState } from 'react';
import { api, ApiError } from '../api';
import { canDo, type Me } from '../components/common';
import { Breadcrumb, Button, Notice, PageHeader, StatusBadge, Tabs, TextArea, TextInput } from '../components/ui';
import { VoicePackCard } from '../diary/VoicePackCard';
import { formatMoney } from '../format';
import { UNIQUE_TAB_LABEL, UNIQUE_TABS, uniquePath, type UniqueTab } from '../unique/model';

type Light = 'XANH' | 'VANG' | 'DO' | 'CHUA_RO';
const LIGHT_TONE = { XANH: 'dat', VANG: 'cho', DO: 'loi', CHUA_RO: 'nhap' } as const;
const LIGHT_WORD = { XANH: 'Đèn xanh', VANG: 'Đèn vàng', DO: 'Đèn đỏ', CHUA_RO: 'Chưa rõ' } as const;

function LightBadge({ den, nhan }: { den: Light; nhan: string }) {
  return <StatusBadge tone={LIGHT_TONE[den]}>{LIGHT_WORD[den]} — {nhan}</StatusBadge>;
}

/**
 * KT-VT-6 (bộ kiểm thử vai trò tìm ra, 14/12/2026): thẻ "Vốn nhà nước" đọc số tiền (máy chủ đòi DONG_TIEN_XEM ở dự án), nên chỉ hiện
 * với người có quyền đó ở dự án đang mở. Chưa biết người dùng thì hiện đủ; máy chủ vẫn chặn. Không đổi quyền.
 */
export function visibleUniqueTabs(me: Me | null, projectId: string): UniqueTab[] {
  return UNIQUE_TABS.filter((id) => id !== 'von' || me === null || canDo(me, 'DONG_TIEN_XEM', projectId));
}

export function UniquePage({ projectId, tab }: { projectId: string; tab: UniqueTab }) {
  const [me, setMe] = useState<Me | null>(null);
  const [data, setData] = useState<unknown>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setData(null);
    setError(null);
    setInfo(null);
    const path = tab === 'noi' ? null : tab === 'luat' ? `/chuyen-tiep-luat?duAnId=${projectId}` : `/du-an/${projectId}/${tab === 'san-sang' ? 'san-sang-kiem-tra' : tab === 'soi' ? 'soi-ho-so' : tab === 'von' ? 'von-nam' : tab === 'gia-han' ? 'gia-han/xem' : tab === 'mua' ? 'lich-mua' : 'so-tay-nghiem-thu'}`;
    void (async () => {
      try {
        const who = await api.get<Me>('/toi');
        if (cancelled) return;
        setMe(who);
        if (!path || tab === 'gia-han') return;
        const body = await api.get<unknown>(path);
        if (!cancelled) setData(body);
      } catch (err) {
        if (!cancelled) setError(err instanceof ApiError ? err.message : 'Không tải được.');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [projectId, tab]);

  return (
    <>
      <Breadcrumb items={[{ label: 'Dự án', href: `#/du-an/${projectId}` }, { label: 'Hồ sơ thông minh' }]} />
      <PageHeader title="Hồ sơ thông minh" />
      <Tabs label="Việc của hồ sơ thông minh" active={tab} items={visibleUniqueTabs(me, projectId).map((id) => ({ id, label: UNIQUE_TAB_LABEL[id], href: `#/${uniquePath(projectId, id)}` }))} />
      <Notice passive>Hai ý cần dịch vụ hoặc dữ liệu bên ngoài chưa làm: Zalo hai chiều (cần tài khoản Zalo Official đã xác thực) và AI đếm, đo từ ảnh (cần mô hình có giấy phép và ảnh mẫu thật). Các mục dưới đây cần luật sư hoặc kỹ sư đối chiếu trước khi coi là đúng văn bản.</Notice>
      {error && <Notice tone="loi">{error}</Notice>}
      {info && <Notice>{info}</Notice>}
      {tab === 'san-sang' && <ReadyView data={data} />}
      {tab === 'noi' && <VoicePackCard projectId={projectId} />}
      {tab === 'soi' && <CrossView data={data} />}
      {tab === 'von' && <CapitalView projectId={projectId} data={data} canEdit={me ? canDo(me, 'DONG_TIEN_SUA', projectId) : false} onSaved={setInfo} onError={setError} />}
      {tab === 'gia-han' && <ExtensionView projectId={projectId} canEdit={me ? canDo(me, 'THAY_DOI_LAP', projectId) || canDo(me, 'THAY_DOI_LAP_NHAP', projectId) : false} onSaved={setInfo} onError={setError} />}
      {tab === 'luat' && <LawView data={data} />}
      {tab === 'mua' && <RainView data={data} />}
      {tab === 'so-tay' && <HandbookView data={data} projectId={projectId} canEdit={me ? canDo(me, 'CHAT_LUONG_LAP', projectId) || canDo(me, 'CHAT_LUONG_KE_HOACH', projectId) : false} onSaved={setInfo} onError={setError} />}
    </>
  );
}

function ReadyView({ data }: { data: unknown }) {
  const body = data as { den?: Light; nhan?: string; ghiChuPhapLy?: string; hangMuc?: { ma: string; ten: string; den: Light; chiTiet: string[] }[] } | null;
  if (!body?.den || !body.nhan) return null;
  return (
    <section aria-label="Đèn sẵn sàng kiểm tra">
      <LightBadge den={body.den} nhan={body.nhan} />
      <p className="ui-chu-phu">{body.ghiChuPhapLy}</p>
      <ul>
        {(body.hangMuc ?? []).map((item) => (
          <li key={item.ma}><LightBadge den={item.den} nhan={item.ten} /> {item.chiTiet.join(' ')}</li>
        ))}
      </ul>
    </section>
  );
}

function CrossView({ data }: { data: unknown }) {
  const body = data as { ghiChu?: string[]; phatHien?: { ma: string; muc: string; moTa: string }[] } | null;
  if (!body) return null;
  return (
    <section aria-label="Soi hồ sơ">
      {(body.ghiChu ?? []).map((line) => <p key={line} className="ui-chu-phu">{line}</p>)}
      {(body.phatHien ?? []).length === 0 ? <p>Không thấy lệch ngày theo các quy tắc đang bật.</p> : (
        <ul>{body.phatHien?.map((row, index) => <li key={`${row.ma}-${index}`}>{row.muc === 'DO' ? 'Đỏ' : 'Vàng'}: {row.moTa}</li>)}</ul>
      )}
    </section>
  );
}

function CapitalView({ projectId, data, canEdit, onSaved, onError }: { projectId: string; data: unknown; canEdit: boolean; onSaved: (text: string) => void; onError: (text: string) => void }) {
  const body = data as { den?: Light; nhan?: string; nam?: number; keHoachVnd?: string | null; conLaiVnd?: string | null; cacBuoc?: { ten: string; soTienVnd: string }[]; canhBao?: string[]; ghiChuPhapLy?: string } | null;
  const [amount, setAmount] = useState('');
  const [days, setDays] = useState('');
  if (!body?.den || !body.nhan) return null;
  const save = async () => {
    try {
      await api.put(`/du-an/${projectId}/von-nam`, { nam: body.nam, soTienVnd: amount, soNgayCoQuan: days.trim() ? Number(days) : null, ghiChu: 'Kế hoạch vốn do chủ đầu tư cung cấp. CHUA-DOI-CHIEU.' });
      onSaved('Đã lưu kế hoạch vốn năm. Tải lại thẻ để xem đèn.');
    } catch (err) {
      onError(err instanceof ApiError ? err.message : 'Không lưu được.');
    }
  };
  return (
    <section aria-label="Vốn nhà nước">
      <LightBadge den={body.den} nhan={body.nhan} />
      <p>Năm {body.nam}. Kế hoạch: {formatMoney(body.keHoachVnd)} đồng. Còn lại sau tiền đã về: {formatMoney(body.conLaiVnd)} đồng.</p>
      <ul>{(body.cacBuoc ?? []).map((step) => <li key={step.ten}>{step.ten}: {formatMoney(step.soTienVnd)} đồng</li>)}</ul>
      {(body.canhBao ?? []).map((line) => <p key={line}>{line}</p>)}
      <p className="ui-chu-phu">{body.ghiChuPhapLy}</p>
      {canEdit && (
        <div>
          <TextInput label="Kế hoạch vốn năm (đồng)" value={amount} onChange={(event) => setAmount(event.target.value)} />
          <TextInput label="Số ngày ước tính cơ quan xử lý (để trống nếu chưa có)" value={days} onChange={(event) => setDays(event.target.value)} />
          <Button variant="chinh" onClick={() => void save()}>Lưu kế hoạch</Button>
        </div>
      )}
    </section>
  );
}

function ExtensionView({ projectId, canEdit, onSaved, onError }: { projectId: string; canEdit: boolean; onSaved: (text: string) => void; onError: (text: string) => void }) {
  const [contractId, setContractId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [letter, setLetter] = useState<string | null>(null);
  const preview = async () => {
    try {
      const body = await api.get<{ vanBan: string }>(`/du-an/${projectId}/gia-han/xem?hopDongId=${contractId}&lyDo=MUA&tuNgay=${from}&denNgay=${to}`);
      setLetter(body.vanBan);
    } catch (err) {
      onError(err instanceof ApiError ? err.message : 'Không gom được chứng cứ.');
    }
  };
  const save = async () => {
    try {
      const body = await api.post<{ thayDoiId: string | null }>(`/du-an/${projectId}/gia-han`, { hopDongId: contractId, lyDo: 'MUA', tuNgay: from, denNgay: to, lapThayDoi: true });
      onSaved(body.thayDoiId ? 'Đã lập thay đổi hợp đồng nháp. Số ngày gia hạn vẫn để phòng hợp đồng ghi.' : 'Đã lưu bản nháp.');
    } catch (err) {
      onError(err instanceof ApiError ? err.message : 'Không lưu được.');
    }
  };
  return (
    <section aria-label="Hồ sơ đề nghị gia hạn">
      <p className="ui-chu-phu">Gom nhật ký, ngày mưa, ảnh, công văn, câu hỏi chưa trả lời và việc trên đường găng. Văn bản là bản nháp, cần phòng hợp đồng duyệt mẫu.</p>
      <TextInput label="Mã hợp đồng" value={contractId} onChange={(event) => setContractId(event.target.value)} />
      <TextInput label="Từ ngày" value={from} onChange={(event) => setFrom(event.target.value)} />
      <TextInput label="Đến ngày" value={to} onChange={(event) => setTo(event.target.value)} />
      <div className="ui-hanh-dong">
        <Button variant="phu" onClick={() => void preview()}>Xem chứng cứ</Button>
        {canEdit && <Button variant="chinh" onClick={() => void save()}>Lưu nháp và nối sang thay đổi hợp đồng</Button>}
      </div>
      {letter && <TextArea label="Văn bản nháp" rows={12} value={letter} onChange={(event) => setLetter(event.target.value)} />}
    </section>
  );
}

function LawView({ data }: { data: unknown }) {
  const body = data as { ghiChuPhapLy?: string; vanBan?: { ma: string; ten: string; hieuLuc: string; mauBieu: string; conTheoLuatCu: { soHopDong: string }[]; theoLuatMoi: { soHopDong: string }[]; canXemXet: { soHopDong: string; lyDo: string }[] }[] } | null;
  if (!body) return null;
  return (
    <section aria-label="Bản đồ khi luật đổi">
      <p className="ui-chu-phu">{body.ghiChuPhapLy}</p>
      {(body.vanBan ?? []).map((row) => (
        <article key={row.ma}>
          <h2>{row.ten}</h2>
          <p>Hiệu lực {row.hieuLuc}. Mẫu cần xem: {row.mauBieu}</p>
          <p>Hợp đồng còn theo quy định cũ: {row.conTheoLuatCu.map((item) => item.soHopDong).join(', ') || 'không có'}.</p>
          <p>Hợp đồng theo văn bản mới: {row.theoLuatMoi.map((item) => item.soHopDong).join(', ') || 'không có'}.</p>
          <p>Cần xem xét: {row.canXemXet.map((item) => `${item.soHopDong} (${item.lyDo})`).join(' ') || 'không có'}.</p>
        </article>
      ))}
    </section>
  );
}

function RainView({ data }: { data: unknown }) {
  const body = data as { loi?: string | null; ghiChu?: string; canhBao?: { ten: string; goiY: string }[]; viec?: { ten: string }[] } | null;
  if (!body) return null;
  return (
    <section aria-label="Lịch theo mưa">
      {body.loi && <Notice passive>{body.loi}</Notice>}
      <p className="ui-chu-phu">{body.ghiChu}</p>
      <p>Việc đánh dấu hoặc gợi ý là sợ mưa: {(body.viec ?? []).map((row) => row.ten).join(', ') || 'chưa có'}.</p>
      <ul>{(body.canhBao ?? []).map((row) => <li key={row.ten}>{row.ten}: {row.goiY}</li>)}</ul>
    </section>
  );
}

function HandbookView({ data, projectId, canEdit, onSaved, onError }: { data: unknown; projectId: string; canEdit: boolean; onSaved: (text: string) => void; onError: (text: string) => void }) {
  const body = data as { ghiChuPhapLy?: string; doiChieu?: { ma: string; ten: string; du: boolean | null; dong: { ten: string; can: number; co: number; saiSoGhiChu: string | null }[] }[] } | null;
  const [code, setCode] = useState('CPDD');
  const [name, setName] = useState('');
  const [testName, setTestName] = useState('');
  const save = async () => {
    try {
      await api.put(`/du-an/${projectId}/so-tay-nghiem-thu`, {
        ma: code, ten: name, ghiChu: 'Do kỹ sư nhập. CHUA-DOI-CHIEU, không phải số trong tiêu chuẩn.',
        thiNghiem: [{ ten: testName, soLanToiThieu: 1, saiSoGhiChu: 'Xem chỉ dẫn kỹ thuật của dự án. Máy không so số.' }],
      });
      onSaved('Đã lưu dòng sổ tay. Tải lại thẻ để đối chiếu phiếu thí nghiệm.');
    } catch (err) {
      onError(err instanceof ApiError ? err.message : 'Không lưu được.');
    }
  };
  return (
    <section aria-label="Sổ tay nghiệm thu">
      <p className="ui-chu-phu">{body?.ghiChuPhapLy}</p>
      {(body?.doiChieu ?? []).map((row) => (
        <article key={row.ma}>
          <h2>{row.ten}</h2>
          <p>{row.du === null ? 'Chưa có quy tắc.' : row.du ? 'Đủ số lần đã nhập.' : 'Còn thiếu so với số lần kỹ sư đã ghi.'}</p>
          <ul>{row.dong.map((item) => <li key={item.ten}>{item.ten}: cần {item.can}, đang có {item.co}. {item.saiSoGhiChu ?? ''}</li>)}</ul>
        </article>
      ))}
      {canEdit && (
        <div>
          <TextInput label="Mã việc" value={code} onChange={(event) => setCode(event.target.value)} />
          <TextInput label="Tên việc" value={name} onChange={(event) => setName(event.target.value)} />
          <TextInput label="Tên thí nghiệm cần có" value={testName} onChange={(event) => setTestName(event.target.value)} />
          <Button variant="chinh" onClick={() => void save()}>Thêm thí nghiệm vào sổ tay</Button>
          <p className="ui-chu-phu ui-chu-nho">Dòng đã có giữ nguyên. Gửi lại cùng tên thì chỉ sửa dòng đó.</p>
        </div>
      )}
    </section>
  );
}
