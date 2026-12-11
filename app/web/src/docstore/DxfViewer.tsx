// VC-6 (docs/74): xem bản vẽ DXF ngay trên trình duyệt — kỹ sư không cài AutoCAD vẫn xem được. Tải lười: chỉ nạp khi mở xem tệp DXF.
// Phóng to, thu nhỏ, kéo để di chuyển, vừa khung; bật tắt từng lớp. Bản xem tham khảo; tệp gốc vẫn tải bằng nút Tải.
// Thư viện đọc DXF: dxf-parser 1.1.2 (MIT, docs/33). DWG không xem trực tuyến (chỉ tải về).
import DxfParser from 'dxf-parser';
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type WheelEvent as ReactWheelEvent } from 'react';
import { Button, CheckInput, Notice, Skeleton } from '../components/ui';
import { decodeDxf, fitViewBox, sceneFromDxf, SKIPPED_LABELS, type DxfScene } from './dxf-render';

/** Tệp lớn hơn mức này không đọc trên trình duyệt (chậm, treo máy điện thoại). */
export const DXF_MAX_BYTES = 25 * 1024 * 1024;

type Box = { x: number; y: number; w: number; h: number };

export function parseDxfScene(bytes: ArrayBuffer): DxfScene {
  const parsed = new DxfParser().parseSync(decodeDxf(bytes));
  if (!parsed) throw new Error('Không đọc được tệp DXF.');
  return sceneFromDxf(parsed);
}

export default function DxfViewer({ url, fileName }: { url: string; fileName: string }) {
  const [scene, setScene] = useState<DxfScene | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [box, setBox] = useState<Box | null>(null);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const drag = useRef<{ x: number; y: number; box: Box } | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    setScene(null);
    setError(null);
    fetch(url)
      .then((r) => r.arrayBuffer())
      .then(async (bytes) => {
        if (bytes.byteLength > DXF_MAX_BYTES) throw new Error('Tệp DXF lớn quá (trên 25 MB) để xem trên trình duyệt. Dùng nút Tải.');
        await new Promise((r) => setTimeout(r, 0)); // để màn hình kịp hiện "đang tải"
        const s = parseDxfScene(bytes);
        if (!cancelled) {
          setScene(s);
          setBox(fitViewBox(s.bounds));
        }
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error && e.message.includes('DXF') ? e.message : 'Không đọc được tệp DXF này. Dùng nút Tải để mở bằng phần mềm bản vẽ.');
      });
    return () => {
      cancelled = true;
    };
  }, [url]);

  const skippedText = useMemo(() => {
    if (!scene) return '';
    const parts = Object.entries(scene.skipped).map(([k, n]) => `${n} ${SKIPPED_LABELS[k] ?? k.toLowerCase()}`);
    return parts.length ? `Chưa hiện: ${parts.join(', ')}.` : '';
  }, [scene]);

  if (error) return <Notice tone="loi">{error}</Notice>;
  if (!scene || !box) return <Skeleton quiet />;
  if (!scene.bounds) return <Notice tone="cho">Bản vẽ không có đối tượng nào xem được trong không gian mô hình. Dùng nút Tải.</Notice>;

  const fit = () => setBox(fitViewBox(scene.bounds));
  const zoom = (factor: number, cx = box.x + box.w / 2, cy = box.y + box.h / 2) =>
    setBox({ x: cx - (cx - box.x) * factor, y: cy - (cy - box.y) * factor, w: box.w * factor, h: box.h * factor });
  const toWorld = (clientX: number, clientY: number) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect || !rect.width || !rect.height) return { x: box.x + box.w / 2, y: box.y + box.h / 2, k: box.w / 800 };
    const k = Math.max(box.w / rect.width, box.h / rect.height);
    return { x: box.x + (clientX - rect.left) * k, y: box.y + (clientY - rect.top) * k, k };
  };
  const onWheel = (e: ReactWheelEvent<SVGSVGElement>) => {
    const w = toWorld(e.clientX, e.clientY);
    zoom(e.deltaY > 0 ? 1.25 : 0.8, w.x, w.y);
  };
  const onDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    drag.current = { x: e.clientX, y: e.clientY, box };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const onMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    if (!d) return;
    const { k } = toWorld(e.clientX, e.clientY);
    setBox({ ...d.box, x: d.box.x - (e.clientX - d.x) * k, y: d.box.y - (e.clientY - d.y) * k });
  };
  const onUp = () => {
    drag.current = null;
  };
  const toggle = (layer: string) =>
    setHidden((cur) => {
      const next = new Set(cur);
      if (next.has(layer)) next.delete(layer);
      else next.add(layer);
      return next;
    });

  return (
    <div className="dxf-xem">
      <div className="ui-thanh" role="group" aria-label="Điều khiển bản vẽ">
        <Button variant="phu" small onClick={() => zoom(0.8)}>Phóng to</Button>
        <Button variant="phu" small onClick={() => zoom(1.25)}>Thu nhỏ</Button>
        <Button variant="phu" small onClick={fit}>Vừa khung</Button>
        <span className="ui-chu-phu ui-chu-nho">Kéo để di chuyển, cuộn chuột để phóng to thu nhỏ.</span>
      </div>
      <svg
        ref={svgRef}
        className="dxf-xem-khung"
        role="img"
        aria-label={`Bản vẽ ${fileName}: ${scene.drawn} đối tượng, ${scene.layers.length} lớp`}
        viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`}
        preserveAspectRatio="xMidYMid meet"
        onWheel={onWheel}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerLeave={onUp}
      >
        {scene.groups
          .filter((g) => !hidden.has(g.layer))
          .map((g, i) => (
            <g key={`${g.layer}-${g.color}-${i}`} data-lop={g.layer} style={{ color: g.color === 'currentColor' ? undefined : g.color }}>
              {g.d && <path d={g.d} fill="none" stroke="currentColor" strokeWidth={1} vectorEffect="non-scaling-stroke" />}
              {g.fills.map((f, k) => (
                <path key={k} d={f} fill="currentColor" stroke="none" />
              ))}
              {g.texts.map((t, k) => (
                <text key={k} x={0} y={0} fontSize={t.h} fill="currentColor" transform={`translate(${t.x} ${t.y}) rotate(${-t.rot})`}>
                  {t.value.split('\n').map((line, n) => (
                    <tspan key={n} x={0} dy={n === 0 ? 0 : t.h * 1.4}>
                      {line}
                    </tspan>
                  ))}
                </text>
              ))}
            </g>
          ))}
      </svg>
      {scene.truncated && <Notice tone="cho">Bản vẽ quá nhiều đối tượng, chỉ hiện {scene.drawn.toLocaleString('vi-VN')} đối tượng đầu. Dùng nút Tải để xem đủ.</Notice>}
      {skippedText && <p className="ui-chu-phu ui-chu-nho">{skippedText} Bản xem này để tham khảo; bản vẽ gốc là tệp tải về.</p>}
      {scene.layers.length > 1 && (
        <details className="dxf-lop">
          <summary>Lớp bản vẽ ({scene.layers.length})</summary>
          <div className="dxf-lop-danh-sach">
            {scene.layers.map((l) => (
              <CheckInput key={l.name} checked={!hidden.has(l.name)} onChange={() => toggle(l.name)}>
                {l.name} ({l.count})
              </CheckInput>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}
