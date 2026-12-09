// UX mục A.11: lần đầu vào có 3 bước theo vai trò, hướng dẫn 60 giây, và chế độ tập với dữ liệu mẫu.
import { useEffect, useState } from 'react';
import { Button, Card, Notice } from '../components/ui';
import type { Me } from '../components/common';
import { FAMILY_LABEL, roleFamily } from './role-menu';

const SEEN_KEY = 'xaylap368.huong-dan';
const SAMPLE_KEY = 'xaylap368.du-lieu-mau';

const SLIDES = [
  'Mở Hôm nay để xem việc của đúng vai trò bạn.',
  'Menu bên trái chỉ để việc hay làm. Bấm Tất cả chức năng nếu cần chỗ khác.',
  'Trên điện thoại, nút dấu cộng có bốn việc: chụp ảnh, nhật ký, nghiệm thu, đề xuất vật tư.',
  'Bấm Chữ to nếu đứng ngoài nắng. Bấm Chữ viết tắt khi gặp BOQ, NCR, KPI, RFI.',
];

function stepsFor(me: Me | null): string[] {
  const family = roleFamily(me);
  const who = family ? FAMILY_LABEL[family] : 'bạn';
  return [
    `Xin chào ${who}. Phần mềm chỉ đưa việc hay làm lên menu, phần còn lại nằm trong Tất cả chức năng.`,
    family === 'giam-doc'
      ? 'Trang Hôm nay cho bạn thấy công trình đèn đỏ và tiền thu, chi trong tuần.'
      : family === 'chi-huy'
        ? 'Trang Hôm nay có thời tiết, nhân lực và nút lập nhật ký thật to.'
        : family === 'ke-toan'
          ? 'Trang Hôm nay gom hồ sơ chờ duyệt và lối sang hóa đơn, thanh toán.'
          : family === 'doi-truong'
            ? 'Trang Hôm nay mở chấm công và khối lượng của tổ.'
            : 'Trang Hôm nay gom việc đến hạn và việc chờ bạn duyệt.',
    'Lần sau bạn có thể mở lại hướng dẫn ở nút Hướng dẫn trong menu.',
  ];
}

export function readSampleMode(): boolean {
  try {
    return localStorage.getItem(SAMPLE_KEY) === '1';
  } catch {
    return false;
  }
}

export function Onboarding({ me }: { me: Me | null }) {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(0);
  const [guide, setGuide] = useState(false);
  const [slide, setSlide] = useState(0);
  const [sample, setSample] = useState(readSampleMode);
  const steps = stepsFor(me);

  useEffect(() => {
    try {
      if (localStorage.getItem(SEEN_KEY) !== 'xong') setOpen(true);
    } catch {
      // Không lưu được thì không chặn người dùng bằng hộp thoại mỗi lần mở.
    }
  }, []);

  useEffect(() => {
    if (!guide) return;
    const timer = window.setInterval(() => setSlide((current) => (current + 1) % SLIDES.length), 15_000);
    return () => window.clearInterval(timer);
  }, [guide]);

  const finish = () => {
    try {
      localStorage.setItem(SEEN_KEY, 'xong');
    } catch {
      // Bỏ qua.
    }
    setOpen(false);
    setGuide(false);
  };

  const toggleSample = () => {
    const next = !sample;
    setSample(next);
    try {
      if (next) localStorage.setItem(SAMPLE_KEY, '1');
      else localStorage.removeItem(SAMPLE_KEY);
    } catch {
      // Bỏ qua.
    }
  };

  return (
    <>
      {sample && (
        <Notice tone="cho" passive>
          Đang tập với dữ liệu mẫu. Số trên màn hình là giả lập, không phải số của công ty.
        </Notice>
      )}
      {open && (
        <Card
          title="Làm quen với phần mềm"
          actions={
            <>
              <Button variant="phu" onClick={finish}>Bỏ qua</Button>
              {step < steps.length - 1 ? (
                <Button onClick={() => setStep((current) => current + 1)}>Tiếp</Button>
              ) : (
                <Button onClick={finish}>Xong</Button>
              )}
            </>
          }
        >
          <p>{steps[step]}</p>
          <p className="ui-chu-phu">Bước {step + 1} / {steps.length}</p>
          <Button variant="phu" onClick={() => { setGuide(true); setSlide(0); }}>Xem hướng dẫn 60 giây</Button>
          {guide && (
            <p role="status" aria-live="polite">
              Phút hướng dẫn, ý {slide + 1}: {SLIDES[slide]}
            </p>
          )}
          <label className="ui-o-chon">
            <input type="checkbox" checked={sample} onChange={toggleSample} />
            <span>Tập với dữ liệu mẫu</span>
          </label>
        </Card>
      )}
    </>
  );
}

export function openOnboarding(): void {
  try {
    localStorage.removeItem(SEEN_KEY);
  } catch {
    // Bỏ qua.
  }
  window.location.reload();
}
