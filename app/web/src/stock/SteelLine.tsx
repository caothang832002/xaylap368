// M32-13 (docs/67 mục 4.7, 6.12): công tắc "Nhập theo mét dài" và dòng quy đổi tức thời của một dòng phiếu kho.
// Chỉ hiện khi vật tư có đơn trọng và đơn vị chính là kg hoặc tấn. Số ghi vào phiếu do máy chủ tính (màn hình chỉ xem trước).
import { CheckInput, TextInput } from '../components/ui';
import { steelPreviewText, steelUnit, type Material, type MeterFields } from './model';

export function SteelLine({ index, material, line, onChange }: { index: number; material: Material | undefined; line: MeterFields; onChange: (change: MeterFields) => void }) {
  if (!steelUnit(material)) return null;
  const preview = line.theoMet ? steelPreviewText(line.soMetDai ?? '', material) : '';
  return (
    <>
      <CheckInput aria-label={`Nhập theo mét dài ${index}`} checked={!!line.theoMet} onChange={(e) => onChange({ theoMet: e.target.checked })}>
        Nhập theo mét dài
      </CheckInput>
      {line.theoMet && (
        <TextInput
          label={`Số mét dài ${index}`}
          inputMode="decimal"
          value={line.soMetDai ?? ''}
          onChange={(e) => onChange({ soMetDai: e.target.value })}
          hint={preview || 'Máy chủ quy đổi ra kg, tấn theo đơn trọng của vật tư rồi làm tròn một lần.'}
        />
      )}
    </>
  );
}
