// M19-5 (docs/52 mục 3.5): biểu thức nội bộ AN TOÀN của thành phần lương CONG_THUC_NOI_BO.
// - Chỉ cho: số (nguyên hoặc thập phân), cộng, trừ, nhân, chia, ngoặc, MIN(...), MAX(...), tên biến được phép (mã thành phần tính
//   trước và vài biến công: CONG, CONG_CHUAN, LUONG_HD). Không chạy mã tùy ý: tự phân tích cú pháp, không dùng eval/Function.
// - Tính bằng PHÂN SỐ số nguyên (bigint), không dùng số thực; kết quả làm tròn MỘT lần bằng roundMoney của module tiền.
import { roundMoney, type RoundingRule } from '../money/money.js';

export interface Rational {
  n: bigint;
  d: bigint;
}

export const rat = (n: bigint, d = 1n): Rational => {
  if (d === 0n) throw new ExpressionError('Biểu thức chia cho 0.');
  return d < 0n ? { n: -n, d: -d } : { n, d };
};
const add = (a: Rational, b: Rational) => rat(a.n * b.d + b.n * a.d, a.d * b.d);
const sub = (a: Rational, b: Rational) => rat(a.n * b.d - b.n * a.d, a.d * b.d);
const mul = (a: Rational, b: Rational) => rat(a.n * b.n, a.d * b.d);
const div = (a: Rational, b: Rational) => {
  if (b.n === 0n) throw new ExpressionError('Biểu thức chia cho 0.');
  return rat(a.n * b.d, a.d * b.n);
};
const cmp = (a: Rational, b: Rational) => {
  const x = a.n * b.d;
  const y = b.n * a.d;
  return x < y ? -1 : x > y ? 1 : 0;
};

/** Làm tròn một phân số ra số nguyên đồng theo quy tắc làm tròn của thành phần. */
export const roundRational = (r: Rational, rule: RoundingRule) => roundMoney(r.n, r.d, rule);

export class ExpressionError extends Error {}

export const EXPRESSION_FUNCTIONS = ['MIN', 'MAX'] as const;
export const EXPRESSION_MAX_LENGTH = 500;

type Node =
  | { t: 'num'; v: Rational }
  | { t: 'var'; name: string }
  | { t: 'neg'; a: Node }
  | { t: 'bin'; op: '+' | '-' | '*' | '/'; a: Node; b: Node }
  | { t: 'fn'; name: 'MIN' | 'MAX'; args: Node[] };

type Token = { k: 'num'; v: Rational; text: string } | { k: 'id'; v: string } | { k: 'op'; v: string };

function tokenize(text: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  while (i < text.length) {
    const c = text[i]!;
    if (/\s/.test(c)) { i += 1; continue; }
    if (/[0-9]/.test(c)) {
      const m = /^(\d+)(?:[.,](\d+))?/.exec(text.slice(i))!;
      const frac = m[2] ?? '';
      out.push({ k: 'num', v: rat(BigInt(m[1]! + frac), 10n ** BigInt(frac.length)), text: m[0] });
      i += m[0].length;
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(text.slice(i))!;
      out.push({ k: 'id', v: m[0].toUpperCase() });
      i += m[0].length;
      continue;
    }
    if ('+-*/(),'.includes(c)) { out.push({ k: 'op', v: c }); i += 1; continue; }
    throw new ExpressionError(`Ký tự "${c}" không được phép trong biểu thức (chỉ số, + - * /, ngoặc, MIN, MAX và mã thành phần).`);
  }
  return out;
}

/**
 * Phân tích biểu thức. `allowed`: tên biến được dùng (mã thành phần tính trước, biến công). Gặp lời gọi hàm khác MIN/MAX, tên lạ,
 * cú pháp sai thì ném ExpressionError (câu tiếng Việt). Trả cây và danh sách tên đã tham chiếu.
 */
export function parseExpression(text: string, allowed: ReadonlySet<string>): { ast: Node; refs: string[] } {
  if (!text.trim()) throw new ExpressionError('Biểu thức trống.');
  if (text.length > EXPRESSION_MAX_LENGTH) throw new ExpressionError(`Biểu thức dài quá ${EXPRESSION_MAX_LENGTH} ký tự.`);
  const tokens = tokenize(text);
  const refs = new Set<string>();
  let pos = 0;
  let depth = 0;
  const peek = () => tokens[pos];
  const isOp = (v: string) => { const t = peek(); return t?.k === 'op' && t.v === v; };
  const expect = (v: string) => {
    if (!isOp(v)) throw new ExpressionError(`Biểu thức thiếu "${v}".`);
    pos += 1;
  };
  const expr = (): Node => {
    if (++depth > 50) throw new ExpressionError('Biểu thức lồng quá sâu.');
    let left = term();
    while (isOp('+') || isOp('-')) {
      const op = (tokens[pos++] as { v: '+' | '-' }).v;
      left = { t: 'bin', op, a: left, b: term() };
    }
    depth -= 1;
    return left;
  };
  const term = (): Node => {
    let left = unary();
    while (isOp('*') || isOp('/')) {
      const op = (tokens[pos++] as { v: '*' | '/' }).v;
      left = { t: 'bin', op, a: left, b: unary() };
    }
    return left;
  };
  const unary = (): Node => {
    if (isOp('-')) { pos += 1; return { t: 'neg', a: unary() }; }
    if (isOp('+')) { pos += 1; return unary(); }
    return primary();
  };
  const primary = (): Node => {
    const tok = peek();
    if (!tok) throw new ExpressionError('Biểu thức kết thúc giữa chừng.');
    if (tok.k === 'num') { pos += 1; return { t: 'num', v: tok.v }; }
    if (tok.k === 'op' && tok.v === '(') {
      pos += 1;
      const inner = expr();
      expect(')');
      return inner;
    }
    if (tok.k === 'id') {
      pos += 1;
      if (isOp('(')) {
        if (!(EXPRESSION_FUNCTIONS as readonly string[]).includes(tok.v)) throw new ExpressionError(`Hàm "${tok.v}" không được phép — chỉ dùng MIN, MAX.`);
        pos += 1;
        const args = [expr()];
        while (isOp(',')) { pos += 1; args.push(expr()); }
        expect(')');
        if (args.length < 2) throw new ExpressionError(`${tok.v} cần ít nhất hai giá trị.`);
        return { t: 'fn', name: tok.v as 'MIN' | 'MAX', args };
      }
      if (!allowed.has(tok.v)) throw new ExpressionError(`"${tok.v}" không phải mã thành phần tính trước hoặc biến được phép.`);
      refs.add(tok.v);
      return { t: 'var', name: tok.v };
    }
    throw new ExpressionError(`Không hiểu "${tok.v}" trong biểu thức.`);
  };
  const ast = expr();
  if (pos < tokens.length) throw new ExpressionError('Biểu thức có phần thừa không hiểu được.');
  return { ast, refs: [...refs] };
}

export function evaluate(ast: Node, env: ReadonlyMap<string, Rational>): Rational {
  switch (ast.t) {
    case 'num':
      return ast.v;
    case 'var': {
      const v = env.get(ast.name);
      if (!v) throw new ExpressionError(`Chưa có giá trị của "${ast.name}".`);
      return v;
    }
    case 'neg': {
      const v = evaluate(ast.a, env);
      return rat(-v.n, v.d);
    }
    case 'bin': {
      const a = evaluate(ast.a, env);
      const b = evaluate(ast.b, env);
      return ast.op === '+' ? add(a, b) : ast.op === '-' ? sub(a, b) : ast.op === '*' ? mul(a, b) : div(a, b);
    }
    case 'fn': {
      const vals = ast.args.map((x) => evaluate(x, env));
      return vals.reduce((best, v) => (ast.name === 'MIN' ? (cmp(v, best) < 0 ? v : best) : cmp(v, best) > 0 ? v : best));
    }
  }
}

/** Tính biểu thức và làm tròn một lần ra đồng. */
export function evaluateMoney(text: string, env: ReadonlyMap<string, Rational>, rule: RoundingRule): bigint {
  const { ast } = parseExpression(text, new Set(env.keys()));
  return roundRational(evaluate(ast, env), rule);
}

export const ratAdd = add;
export const ratMul = mul;
