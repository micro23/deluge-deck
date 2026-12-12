import React from 'react';

export function LibrarySort({ sort, setSort, choices, initialSort, expanded }) {
  const row = (label, rule, change, secondary) => (
    <div className="library-sort-row">
      <label>{label}
        <select aria-label={label} value={rule?.key || ''} onChange={e => change(e.target.value ? initialSort(e.target.value) : null)}>
          {secondary && <option value="">No second sort</option>}
          {Object.entries(choices).filter(([key]) => !secondary || key !== sort.key).map(([key, name]) =>
            <option key={key} value={key}>{name}</option>)}
        </select>
      </label>
      <label>Direction
        <select aria-label={secondary ? 'Second sort direction' : 'Primary sort direction'}
          disabled={!rule} value={rule?.direction ?? 1} onChange={e => change({ ...rule, direction: Number(e.target.value) })}>
          <option value="1">Ascending</option>
          <option value="-1">Descending</option>
        </select>
      </label>
    </div>
  );
  const describe = rule => choices[rule.key] + (rule.direction === 1 ? ' ↑' : ' ↓');
  const { key, direction, thenBy } = sort;
  const primary = next => setSort(thenBy && next.key !== thenBy.key ? { ...next, thenBy } : next);
  const secondary = next => setSort(next ? { key, direction, thenBy: next } : { key, direction });
  return (
    <details className="library-sort" open={expanded || undefined}
      onToggle={event => { if (event.currentTarget.open) event.currentTarget.scrollIntoView({ block: 'nearest' }); }}>
      <summary>Sort library <span>{describe(sort)}{thenBy && ' · ' + describe(thenBy)}</span></summary>
      {row('Sort by', sort, primary, false)}
      {row('Then by', thenBy, secondary, true)}
      <p>Use a second field to order ties. Choose Queue and Ascending to return to queue order.</p>
    </details>
  );
}
