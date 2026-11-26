// GD-1 (docs/60 mục 4): hình minh họa công trình cầu đường ở nửa trái trang đăng nhập. Tự vẽ bằng SVG (không dùng ảnh,
// logo hay hình của bên nào khác), chỉ để trang trí nên ẩn với trình đọc màn hình.
export function LoginIllustration() {
  const cables = [120, 180, 240, 300, 360];
  return (
    <svg viewBox="0 0 800 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      {/* Lưới bản vẽ mờ */}
      <defs>
        <pattern id="luoi" width="40" height="40" patternUnits="userSpaceOnUse">
          <path d="M40 0H0V40" fill="none" stroke="#ffffff" strokeOpacity="0.06" strokeWidth="1" />
        </pattern>
      </defs>
      <rect width="800" height="900" fill="url(#luoi)" />
      {/* Mặt trời công trường */}
      <circle cx="640" cy="170" r="54" fill="#f59e0b" fillOpacity="0.9" />
      {/* Đồi xa */}
      <path d="M0 520 Q160 440 320 500 T640 470 T800 500 V900 H0Z" fill="#ffffff" fillOpacity="0.05" />
      {/* Cầu dây văng: hai trụ tháp, dây văng, dầm, trụ */}
      <g stroke="#ffffff" strokeLinecap="round" fill="none">
        {[250, 560].map((x) => (
          <g key={x}>
            <path d={`M${x - 14} 600 L${x - 5} 250 H${x + 5} L${x + 14} 600`} strokeWidth="5" strokeOpacity="0.95" />
            <path d={`M${x - 10} 430 H${x + 10} M${x - 7} 330 H${x + 7}`} strokeWidth="4" strokeOpacity="0.8" />
            {cables.map((d, i) => (
              <g key={d} strokeWidth="1.6" strokeOpacity={0.75 - i * 0.08}>
                <path d={`M${x} ${262 + i * 22} L${x - d * 0.62} 560`} />
                <path d={`M${x} ${262 + i * 22} L${x + d * 0.62} 560`} />
              </g>
            ))}
          </g>
        ))}
        <path d="M-20 560 H820" strokeWidth="12" strokeOpacity="0.95" />
        <path d="M-20 576 H820" strokeWidth="3" stroke="#f59e0b" />
        {[70, 405, 735].map((x) => (
          <path key={x} d={`M${x} 582 V680`} strokeWidth="9" strokeOpacity="0.7" />
        ))}
      </g>
      {/* Mặt nước */}
      <g stroke="#ffffff" strokeOpacity="0.16" strokeWidth="2" strokeLinecap="round">
        <path d="M40 720 H220 M300 742 H520 M600 716 H770 M120 778 H360 M450 800 H700" />
      </g>
      {/* Cần cẩu tháp */}
      <g stroke="#f59e0b" strokeWidth="4" strokeLinecap="round" fill="none">
        <path d="M708 560 V330 M660 350 H790 M708 330 L700 350 M708 330 L760 350 M770 350 V410" />
        <path d="M762 410 H778 V424 H762Z" fill="#f59e0b" />
      </g>
    </svg>
  );
}
