// M23-10b (docs/56 mục 3.6, 6.1): vẽ mã QR bằng SVG trong trình duyệt (thư viện qrcode-generator 2.0.4, giấy phép MIT — docs/33).
// Chỉ mã hóa đúng chuỗi được truyền vào; nơi gọi chịu trách nhiệm không truyền họ tên hay số giấy tờ (thẻ an toàn chỉ truyền mã ngẫu nhiên).
// Mức sửa lỗi M, lề 4 ô theo chuẩn QR. Màu lấy từ lớp `ui-qr` (nền sáng, ô tối cả khi giao diện tối) để máy quét đọc được.
import qrcode from 'qrcode-generator';

/** Ma trận ô của mã QR (true = ô tối). Dùng riêng được để kiểm thử. */
export function qrMatrix(value: string): boolean[][] {
  const qr = qrcode(0, 'M');
  qr.addData(value, 'Byte');
  qr.make();
  const n = qr.getModuleCount();
  return Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => qr.isDark(r, c)));
}

export function QrCode({ value, size = 120, label }: { value: string; size?: number; label: string }) {
  const matrix = qrMatrix(value);
  const quiet = 4;
  const total = matrix.length + quiet * 2;
  let d = '';
  matrix.forEach((row, r) => row.forEach((dark, c) => {
    if (dark) d += `M${c + quiet} ${r + quiet}h1v1h-1z`;
  }));
  return (
    <svg className="ui-qr" role="img" aria-label={label} width={size} height={size} viewBox={`0 0 ${total} ${total}`} shapeRendering="crispEdges">
      <rect className="ui-qr-nen" width={total} height={total} />
      <path className="ui-qr-o" d={d} />
    </svg>
  );
}
