// GD-1 (docs/60 mục 1, 3): Ô nhập, Chọn, Ngày — nhãn trên ô, báo lỗi ngay dưới ô bằng tiếng Việt.
import { useId, useState, type ChangeEvent, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { appendSpoken, VoiceButton } from '../../diary/voice';
import { glossaryHits } from '../../ux/glossary';

interface FieldProps {
  label: string;
  /** Lỗi của ô (tiếng Việt), hiện ngay dưới ô. */
  error?: string | null;
  hint?: string;
  required?: boolean;
}

function Shell({ id, label, error, hint, required, children }: FieldProps & { id: string; children: ReactNode }) {
  const terms = glossaryHits(label);
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className={`ui-o${error ? ' ui-o-loi' : ''}`}>
      {/* Dấu * của ô bắt buộc vẽ bằng CSS để tên ô (cho trình đọc màn hình) vẫn đúng bằng nhãn. */}
      <div className="ux-o-nhan-hang">
        <label htmlFor={id} className={required ? 'ui-o-bat-buoc' : undefined}>
          {label}
        </label>
        {terms.map((term) => (
          <button key={term.ma} type="button" className="ui-nut ui-nut-chu ui-nut-nho" aria-expanded={open === term.ma} onClick={() => setOpen(open === term.ma ? null : term.ma)}>
            Giải thích {term.ma}
          </button>
        ))}
      </div>
      {open && <p className="ui-o-goi-y">{terms.find((term) => term.ma === open)?.giaiThich}</p>}
      {children}
      {hint && !error && <p id={`${id}-goi-y`} className="ui-o-goi-y">{hint}</p>}
      {error && <p id={`${id}-loi`} className="ui-o-bao-loi" role="alert">{error}</p>}
    </div>
  );
}

function describedBy(id: string, error?: string | null, hint?: string): string | undefined {
  return error ? `${id}-loi` : hint ? `${id}-goi-y` : undefined;
}

export function TextInput({ label, error, hint, required, id, ...rest }: FieldProps & Omit<InputHTMLAttributes<HTMLInputElement>, 'required'>) {
  const auto = useId();
  const fieldId = id ?? auto;
  return (
    <Shell id={fieldId} label={label} error={error} hint={hint} required={required}>
      <input id={fieldId} required={required} aria-invalid={error ? true : undefined} aria-describedby={describedBy(fieldId, error, hint)} {...rest} />
    </Shell>
  );
}

/** Ô ngày: dùng bộ chọn ngày của trình duyệt (hợp điện thoại), giá trị dạng YYYY-MM-DD. */
export function DateInput(props: FieldProps & Omit<InputHTMLAttributes<HTMLInputElement>, 'required' | 'type'>) {
  return <TextInput type="date" {...props} />;
}

export function SelectInput({ label, error, hint, required, id, children, ...rest }: FieldProps & Omit<SelectHTMLAttributes<HTMLSelectElement>, 'required'>) {
  const auto = useId();
  const fieldId = id ?? auto;
  return (
    <Shell id={fieldId} label={label} error={error} hint={hint} required={required}>
      <select id={fieldId} required={required} aria-invalid={error ? true : undefined} aria-describedby={describedBy(fieldId, error, hint)} {...rest}>
        {children}
      </select>
    </Shell>
  );
}

/**
 * UX-A: ô viết dài (từ 3 dòng) tự có nút "Nói để nhập". `voice={false}` tắt nút đó khi màn hình đã đặt nút micro riêng
 * cạnh ô (tránh hai nút micro cho cùng một ô).
 */
export function TextArea({ label, error, hint, required, id, rows = 2, value, onChange, voice = true, ...rest }: FieldProps & { voice?: boolean } & Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'required'>) {
  const auto = useId();
  const fieldId = id ?? auto;
  const long = voice && typeof rows === 'number' && rows >= 3 && typeof value === 'string' && onChange;
  return (
    <Shell id={fieldId} label={label} error={error} hint={hint} required={required}>
      <textarea id={fieldId} rows={rows} value={value} onChange={onChange} required={required} aria-invalid={error ? true : undefined} aria-describedby={describedBy(fieldId, error, hint)} {...rest} />
      {long && (
        <VoiceButton
          label="Nói để nhập"
          onText={(spoken) => onChange({ target: { value: appendSpoken(value, spoken) } } as ChangeEvent<HTMLTextAreaElement>)}
        />
      )}
    </Shell>
  );
}

/**
 * GD-3: ô có phần nhập tự do (ô chọn tệp, ô nhập kèm nút, nhiều ô nhỏ): nhãn trên ô, bọc cả phần nhập nên bấm vào nhãn
 * là vào ô. Ô nhập, chọn, ngày thông thường thì dùng TextInput, SelectInput, DateInput, TextArea.
 */
export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="ui-o">
      <span className="ui-o-nhan">{label}</span>
      {children}
      {hint && <span className="ui-o-goi-y">{hint}</span>}
    </label>
  );
}

/** GD-3: ô đánh dấu (checkbox) kèm lời; vùng bấm đủ 44px trên điện thoại. */
export function CheckInput({ children, ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>) {
  return (
    <label className="ui-o-chon">
      <input type="checkbox" {...rest} />
      <span>{children}</span>
    </label>
  );
}

/** Nhóm ô có tiêu đề trong biểu mẫu. */
export function FormSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="ui-nhom-o">
      <legend>{title}</legend>
      <div className="ui-luoi-o">{children}</div>
    </fieldset>
  );
}

/** Hàng nút cuối biểu mẫu: cố định cuối màn hình trên điện thoại. */
export function FormActions({ children }: { children: ReactNode }) {
  return <div className="ui-nut-cuoi">{children}</div>;
}
