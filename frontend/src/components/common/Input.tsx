import type { InputHTMLAttributes } from 'react';

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  id: string;
}

export default function Input({ label, id, className = '', ...rest }: InputProps) {
  return (
    <label className={`field ${className}`} htmlFor={id}>
      <span className="field__label">{label}</span>
      <input id={id} className="input" {...rest} />
    </label>
  );
}
