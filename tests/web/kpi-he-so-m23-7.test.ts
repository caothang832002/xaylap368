// M23-7 (docs/56 mục 4.7): đơn vị HE_SO của chỉ tiêu AT_TAN_SUAT — số hai chữ số lẻ lưu × 100.
import { describe, expect, it } from 'vitest';
import { formatKpiValue, parseKpiInput, UNIT_LABEL, valueToInput } from '../../app/web/src/kpi/model';

describe('M23-7: đơn vị hệ số của chỉ tiêu', () => {
  it('hiện, nhập và điền sẵn hệ số hai chữ số lẻ', () => {
    expect(UNIT_LABEL.HE_SO).toBe('Hệ số');
    expect(formatKpiValue('HE_SO', '2941176')).toBe('29.411,76');
    expect(formatKpiValue('HE_SO', '5')).toBe('0,05');
    expect(formatKpiValue('HE_SO', null)).toBe('—');
    expect(parseKpiInput('HE_SO', '3,5')).toBe('350');
    expect(parseKpiInput('HE_SO', '12')).toBe('1200');
    expect(parseKpiInput('HE_SO', '1,234')).toBeNull();
    expect(valueToInput('HE_SO', '350')).toBe('3,5');
  });
});
