// GY-0026 (góp ý 22/12): nhãn tên cấu kiện trên khung xem mô hình. Tách khỏi IfcViewport để kiểm thử được không cần WebGL.
export function IfcNameTag({ selected, hover }: { selected: string | null; hover: string | null }) {
  if (!selected && !hover) return null;
  return (
    <div className="bim-ten" role="status" aria-label="Tên cấu kiện">
      {selected && <strong>{selected}</strong>}
      {hover && <span>{hover}</span>}
    </div>
  );
}

/** Tên hiện cho người dùng: tên trong tệp IFC; thiếu tên thì ghi loại và mã để vẫn tìm được trong danh sách. */
export function elementName(element: { expressId: number; type: string; name: string | null } | undefined, expressId: number): string {
  const name = element?.name?.trim();
  if (name) return name;
  return element ? `${element.type} #${expressId} (tệp không ghi tên)` : `Phần tử #${expressId}`;
}
