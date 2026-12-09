// docs/70: tọa độ ghim trên khung xem bản vẽ.
import { describe, expect, it } from 'vitest';
import { pinBasisPoints } from '../../app/web/src/dossier/drawing-pins';

describe('ghim bản vẽ: tọa độ phần vạn', () => {
  it('góc trên trái là 0, góc dưới phải là 10000, lệch ngoài khung thì kẹp lại', () => {
    expect(pinBasisPoints(200, 100, 50, 25)).toEqual({ xPhanVan: 2500, yPhanVan: 2500 });
    expect(pinBasisPoints(200, 100, 200, 100)).toEqual({ xPhanVan: 10000, yPhanVan: 10000 });
    expect(pinBasisPoints(200, 100, -5, 400)).toEqual({ xPhanVan: 0, yPhanVan: 10000 });
    expect(pinBasisPoints(0, 0, 1, 1)).toEqual({ xPhanVan: 0, yPhanVan: 0 });
  });
});
