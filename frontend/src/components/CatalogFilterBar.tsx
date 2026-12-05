import { useRef } from 'react';
import type { ReactNode } from 'react';

export function CatalogFilterBar({ children, scheduleFilter, hint }: {
  children: ReactNode;
  scheduleFilter?: ReactNode;
  hint?: string;
}) {
  return <div className="catalog-filter-bar" role="group" aria-label="Catalog filters">
    <div className="catalog-filter-fields">{children}</div>
    {(scheduleFilter || hint) && <div className="catalog-filter-footer">
      {scheduleFilter}
      {hint && <p className="catalog-sort-hint" id="teacher-sort-hint">{hint}</p>}
    </div>}
  </div>;
}

export function CatalogSearchField({ id, label, placeholder, value, onChange, filter = false }: {
  id: string;
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  filter?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  return <div className="catalog-filter-field">
    <label htmlFor={id}>{label}</label>
    <div className="catalog-filter-input" data-active={Boolean(value.trim())}>
      <span className={filter ? 'catalog-related-icon' : 'catalog-search-icon'} aria-hidden="true" />
      <input ref={input} id={id} type="search" placeholder={placeholder} value={value}
        onChange={event => onChange(event.target.value)} />
      {value && <button className="catalog-filter-clear" type="button" aria-label={filter ? 'Clear filter' : 'Clear search'}
        onClick={() => { onChange(''); input.current?.focus(); }}>
        <span aria-hidden="true">×</span>
      </button>}
    </div>
  </div>;
}
