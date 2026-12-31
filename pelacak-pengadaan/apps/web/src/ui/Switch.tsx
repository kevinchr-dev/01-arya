import { useId } from 'react';

/** Sakelar dengan label di kiri. Elemen aslinya checkbox dengan role switch. */
export function Switch({
  label,
  checked,
  onChange,
  describedBy,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  describedBy?: string | undefined;
}) {
  const id = useId();
  return (
    <label className="form-line switch-line" htmlFor={id}>
      <span>{label}</span>
      <input
        id={id}
        type="checkbox"
        role="switch"
        className="switch"
        checked={checked}
        aria-describedby={describedBy}
        onChange={(e) => onChange(e.target.checked)}
      />
    </label>
  );
}
