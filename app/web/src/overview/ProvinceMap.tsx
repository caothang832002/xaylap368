// GD-14b (docs/60 mục 15.8): bản đồ Việt Nam cho thẻ "Dự án theo tỉnh" ở Tổng quan.
// - Tô màu tỉnh theo `theoTinh` của GET /tong-quan: chỉ dùng số máy chủ đã cộng (giaTriHopDong368, soDuAn), không tính lại tiền.
//   Mức màu là tỷ lệ hiển thị so với tỉnh lớn nhất (4 mức), không phải số nghiệp vụ.
// - Luôn vẽ quần đảo Hoàng Sa (thuộc Đà Nẵng) và quần đảo Trường Sa (thuộc Khánh Hòa), tô cùng mức với tỉnh quản lý, có ghi tên.
// - Dữ liệu ranh giới: vn-map-data.ts (Natural Earth, phạm vi công cộng; gộp 34 tỉnh, thành phố CHUA-DOI-CHIEU — docs/32).
// - Dòng "Chưa rõ tỉnh" và tỉnh đọc từ Địa điểm không khớp danh mục (không có maBanDo) không tô được: ghi số ở dưới bản đồ.
import { formatCompactMoney, formatFullMoney } from '../components/ui';
import { href } from '../router';
import type { ProvinceRanking } from './model';
import { provinceHealthText } from './dashboard-v2';
import { VN_MAP_HEIGHT, VN_MAP_ISLANDS, VN_MAP_REGIONS, VN_MAP_SOURCE, VN_MAP_WIDTH } from './vn-map-data';

export interface ProvinceMapCell {
  tinh: string;
  soDuAn: number;
  giaTri: bigint;
  /** 0 = không có dự án; 1–4 = mức màu. */
  muc: number;
  duAnIds: string[];
  /** GD-15: chữ số dự án đèn đỏ, vàng của tỉnh (từ máy chủ), ghi vào chú thích khi rê chuột. */
  den: string;
}

const toBig = (value: string): bigint => {
  try {
    return BigInt(value);
  } catch {
    return 0n;
  }
};

/** Gom các dòng xếp hạng theo vùng bản đồ và tính mức màu (tỷ lệ so với vùng lớn nhất, chia 4 mức bằng nhau). */
export function buildProvinceMapCells(ranking: ProvinceRanking | null | undefined): { cells: Map<string, ProvinceMapCell>; soDuAnKhongTo: number; max: bigint } {
  const cells = new Map<string, ProvinceMapCell>();
  let notDrawn = 0;
  for (const row of ranking?.dong ?? []) {
    if (!row.maBanDo) {
      notDrawn += row.soDuAn;
      continue;
    }
    const cell = cells.get(row.maBanDo) ?? { tinh: row.tinh ?? '', soDuAn: 0, giaTri: 0n, muc: 0, duAnIds: [], den: '' };
    cell.den += provinceHealthText(row.demDen);
    cell.soDuAn += row.soDuAn;
    cell.giaTri += toBig(row.giaTriHopDong368);
    cell.duAnIds.push(...row.duAnIds);
    cells.set(row.maBanDo, cell);
  }
  let max = 0n;
  for (const cell of cells.values()) if (cell.giaTri > max) max = cell.giaTri;
  for (const cell of cells.values()) {
    if (cell.soDuAn === 0) cell.muc = 0;
    else if (max <= 0n || cell.giaTri <= 0n) cell.muc = 1;
    else cell.muc = Math.min(4, Math.max(1, Number((cell.giaTri * 4n + max - 1n) / max)));
  }
  return { cells, soDuAnKhongTo: notDrawn, max };
}

function islandLabel(points: [number, number][]): { x: number; y: number } {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const x = (Math.min(...xs) + Math.max(...xs)) / 2;
  // Ghi tên dưới cụm đảo; sát mép dưới khung thì ghi lên trên.
  const below = Math.max(...ys) + 22;
  return { x, y: below + 18 <= VN_MAP_HEIGHT - 4 ? below : Math.min(...ys) - 32 };
}

export function ProvinceMap({ ranking }: { ranking: ProvinceRanking | null | undefined }) {
  const { cells, soDuAnKhongTo, max } = buildProvinceMapCells(ranking);
  const drawn = [...cells.values()].filter((cell) => cell.soDuAn > 0).length;
  const titleOf = (name: string, cell: ProvinceMapCell | undefined) =>
    cell && cell.soDuAn > 0 ? `${name}: ${formatFullMoney(cell.giaTri.toString())} · ${cell.soDuAn} dự án${cell.den}` : `${name}: chưa có dự án`;
  const linkOf = (cell: ProvinceMapCell) => (cell.duAnIds.length === 1 ? href(`du-an/${cell.duAnIds[0]}`) : href('du-an'));
  const quarter = (k: bigint) => formatCompactMoney(((max * k) / 4n).toString());
  return (
    <figure className="tq-ban-do">
      <svg
        className="tq-ban-do-hinh"
        viewBox={`0 0 ${VN_MAP_WIDTH} ${VN_MAP_HEIGHT}`}
        role="img"
        aria-label={`Bản đồ Việt Nam tô màu theo giá trị hợp đồng 368: ${drawn} tỉnh, thành phố có dự án. Có quần đảo Hoàng Sa và quần đảo Trường Sa.`}
      >
        {VN_MAP_REGIONS.map((region) => {
          const cell = cells.get(region.ma);
          const path = (
            <path d={region.d} className={`tq-ban-do-vung tq-ban-do-muc-${cell?.muc ?? 0}`} data-ma={region.ma}>
              <title>{titleOf(region.ten, cell)}</title>
            </path>
          );
          return cell && cell.soDuAn > 0 ? (
            <a key={region.ma} href={linkOf(cell)} aria-label={titleOf(region.ten, cell)}>
              {path}
            </a>
          ) : (
            <g key={region.ma}>{path}</g>
          );
        })}
        {VN_MAP_ISLANDS.map((group) => {
          const owner = cells.get(group.maVung);
          const owningRegion = VN_MAP_REGIONS.find((r) => r.ma === group.maVung);
          const label = islandLabel(group.diem);
          return (
            <g key={group.ma} className="tq-ban-do-dao" data-ma={group.ma} data-ma-vung={group.maVung}>
              <title>{`${group.ten} (${owningRegion?.ten ?? ''})`}</title>
              {group.diem.map(([x, y], i) => (
                <circle key={i} cx={x} cy={y} r={3.2} className={`tq-ban-do-vung tq-ban-do-muc-${owner?.muc ?? 0}`} />
              ))}
              <text x={label.x} y={label.y} textAnchor="middle" fontSize={15} className="tq-ban-do-chu">
                {group.ten}
              </text>
              <text x={label.x} y={label.y + 18} textAnchor="middle" fontSize={13} className="tq-ban-do-chu">
                ({owningRegion?.ten})
              </text>
            </g>
          );
        })}
      </svg>
      <figcaption className="ui-chu-phu ui-chu-nho">
        <span className="tq-ban-do-chu-giai" aria-hidden="true">
          <span className="tq-ban-do-o tq-ban-do-muc-0" /> Chưa có
          {max > 0n && (
            <>
              <span className="tq-ban-do-o tq-ban-do-muc-1" /> đến {quarter(1n)}
              <span className="tq-ban-do-o tq-ban-do-muc-2" /> đến {quarter(2n)}
              <span className="tq-ban-do-o tq-ban-do-muc-3" /> đến {quarter(3n)}
              <span className="tq-ban-do-o tq-ban-do-muc-4" /> đến {quarter(4n)}
            </>
          )}
        </span>
        {soDuAnKhongTo > 0 && <span> {soDuAnKhongTo} dự án chưa xác định được tỉnh trên bản đồ (chưa chọn tỉnh, địa điểm không khớp danh mục).</span>}
        <span> Nguồn bản đồ: {VN_MAP_SOURCE}.</span>
      </figcaption>
    </figure>
  );
}
