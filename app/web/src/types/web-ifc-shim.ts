// Kiểm kiểu không nạp ifc-schema.d.ts của web-ifc (vài MB kiểu, làm tsc vượt 4 GB).
// vite.config.ts ánh xạ tên gói `web-ifc` về gói thật khi đóng gói.
export class IfcAPI {
  [key: string]: any;
}
