// IAM-01, docs/40 mục 5: bảo đảm MỌI bảng thuộc dự án đều đi qua lớp lọc phạm vi dùng chung.
// Đọc schema.prisma: bảng có cột projectId phải được khai báo lọc (hoặc miễn có lý do), và mọi quan hệ
// từ bảng không lọc sang bảng có lọc phải được chặn include.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  GUARDED_RELATIONS,
  PROJECT_SCOPED_MODELS,
  SCOPE_EXEMPT_MODELS,
} from '../../app/server/src/access/project-scope.js';

interface ModelInfo {
  fields: { name: string; type: string }[];
}

function parseModels(): Map<string, ModelInfo> {
  const schema = readFileSync(new URL('../../app/server/prisma/schema.prisma', import.meta.url), 'utf8');
  const models = new Map<string, ModelInfo>();
  for (const match of schema.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)) {
    const fields = match[2]
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith('//') && !line.startsWith('@@') && !line.startsWith('///'))
      .map((line) => {
        const [name, type] = line.split(/\s+/);
        return { name, type: type.replace(/[?[\]]/g, '') };
      });
    models.set(match[1], { fields });
  }
  return models;
}

describe('IAM-01: lớp lọc phạm vi phủ hết các bảng thuộc dự án', () => {
  const models = parseModels();

  it('mọi bảng có cột projectId đều được lọc hoặc miễn có lý do', () => {
    const missing = [...models.entries()]
      .filter(([, info]) => info.fields.some((f) => f.name === 'projectId'))
      .map(([name]) => name)
      .filter((name) => !(name in PROJECT_SCOPED_MODELS) && !(name in SCOPE_EXEMPT_MODELS));
    expect(missing).toEqual([]);
  });

  it('mọi quan hệ từ bảng không lọc sang bảng có lọc đều bị chặn include', () => {
    const unguarded: string[] = [];
    for (const [name, info] of models) {
      if (name in PROJECT_SCOPED_MODELS) continue;
      for (const field of info.fields) {
        if (field.type in PROJECT_SCOPED_MODELS && !(GUARDED_RELATIONS[name] ?? []).includes(field.name)) {
          unguarded.push(`${name}.${field.name}`);
        }
      }
    }
    expect(unguarded).toEqual([]);
  });
});
