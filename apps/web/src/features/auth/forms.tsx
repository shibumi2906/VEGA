import type { FormEvent, ReactNode } from 'react';
import { Button } from '@carbon/react/es/components/Button/index.js';
import TextInput from '@carbon/react/es/components/TextInput/index.js';
export function Form({
  title,
  children,
  submit,
  busy,
}: {
  title: string;
  children: ReactNode;
  submit: (data: FormData) => Promise<void>;
  busy: boolean;
}) {
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget,
      data = new FormData(form);
    // Sensitive input is kept only while submitting, never persisted in storage or logs.
    for (const input of form.querySelectorAll<HTMLInputElement>('input[type=password]'))
      input.value = '';
    void submit(data);
  }
  return (
    <form onSubmit={onSubmit} aria-label={title}>
      <h2>{title}</h2>
      <fieldset disabled={busy}>
        {children}
        <Button type="submit">{title}</Button>
      </fieldset>
    </form>
  );
}
export function Input({
  name,
  label,
  type = 'text',
  autoComplete = 'off',
}: {
  name: string;
  label: string;
  type?: string;
  autoComplete?: string;
}) {
  return (
    <TextInput
      id={name}
      name={name}
      labelText={label}
      type={type}
      required
      autoComplete={autoComplete}
    />
  );
}
export const value = (data: FormData, key: string) => String(data.get(key) ?? '');
