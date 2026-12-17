import { t, english } from '../i18n';
import { useRef, useState } from 'react';
import { categoryKeys, columns, readShortlist } from '../shortlistCsv';
import { Upload, ArrowDown, ArrowUp, Star, Download } from 'lucide-react';
import { address, keyOf, type Saved } from '../selection';
import type { MergedUnit } from '../types';

export function StarButton({unit, saved, toggle}: {unit: MergedUnit; saved: boolean; toggle: (u: MergedUnit) => void}) {
  const label = saved ? t('removeFromShortlist') : t('addToShortlist');
  return <button type="button" aria-label={label + address(unit)} title={label} aria-pressed={saved}
    className="pick-btn" onKeyDown={e => e.stopPropagation()}
    onClick={e => { e.stopPropagation(); toggle(unit); }}>
    <Star size={16} fill={saved ? 'currentColor' : 'none'} />
  </button>;
}

// Keep existing browser storage values independent of the displayed labels.


type Props = {
  units: MergedUnit[];
  saved: Saved[];
  update: (items: Saved[]) => void;
  open: (u: MergedUnit) => void;
  toggle: (u: MergedUnit) => void;
};

export function Shortlist({units, saved, update, open, toggle}: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [preview,setPreview] = useState<Awaited<ReturnType<typeof readShortlist>>>();
  const [notice,setNotice] = useState('');
  const [busy,setBusy] = useState(false);
  const seen = new Set(saved.map(item => item.key));
  const additions = preview?.items.filter(item => {
    if (seen.has(item.key)) return false;
    seen.add(item.key);
    return true;
  }) ?? [];
  async function importCSV(file: File) {
    setBusy(true);
    setPreview(undefined);
    setNotice('');
    try { setPreview(await readShortlist(file,units)); }
    catch { setNotice(t('importFailed')); }
    finally { setBusy(false); }
  }
  const lookup = new Map(units.map(u => [keyOf(u), u]));
  function move(i: number, j: number) {
    if (i === j || j < 0 || j >= saved.length || i < 0 || i >= saved.length) return;
    const next = saved.slice();
    next.splice(j, 0, ...next.splice(i, 1));
    update(next);
  }
  function exportCSV() {
    const rows = [columns.map(key => t(key)),
      ...saved.map((s,i) => {
        const u = lookup.get(s.key);
        return [i+1, u ? address(u) : s.key, !u ? t('unconfirmed') : u.status === 'selected' ? t('selected') : u.status === 'sold' ? t('sold') : t('unsold'),
          u?.areaSqft, u?.price, u?.pricePerSqft, t(categoryKeys[s.category]), s.note];
      })];
    const csv = rows.map(row => row.map(v => '"' + String(v ?? '').replace(/^([\s]*[=+@-])/, "'$1").replace(/"/g,'""') + '"').join(',')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\uFEFF', csv], {type:'text/csv;charset=utf-8'}));
    a.download = 'HOS2025-shortlist.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  return <section className="pick-panel space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-bold">{t('selectionOrder')} {saved.filter(s => s.category !== '排除' && lookup.get(s.key)?.status === 'available').length} {t('availableExcludingSkipped')}</h2>
      <div className="flex gap-2">
        <input hidden ref={input} type="file" accept=".csv,text/csv" onChange={e=>{
          const file=e.target.files?.[0];
          e.target.value='';
          if(file) void importCSV(file);
        }}/>
        <button className="pick-btn" disabled={busy} onClick={()=>input.current?.click()}><Upload size={14}/>{t('importCsv')}</button>
        <button className="pick-btn" disabled={!saved.length} onClick={exportCSV}><Download size={14}/>{t('exportCsv')}</button>
      </div>
    </div>
    {preview && <div className="flex flex-wrap items-center gap-2 text-sm">
      <span role="status">{t('importSummary',{added:additions.length,duplicates:preview.items.length-additions.length,invalid:preview.invalid})}</span>
      <button className="pick-btn" disabled={!additions.length} onClick={()=>{
        update([...saved,...additions]);
        setNotice(t('importedSaved',{added:additions.length}));
        setPreview(undefined);
      }}>{t('appendSaved')}</button>
      <button className="pick-btn" onClick={()=>setPreview(undefined)}>{t('dismissImport')}</button>
    </div>}
    {notice && <p role="status">{notice}</p>}
    <p className="text-xs text-[var(--text-muted)]">{t('shortlistInstructions')}</p>
    {saved.map((s,i) => {
      const u = lookup.get(s.key);
      const patch = (change: Partial<Saved>) => update(saved.map(item => item === s ? {...s,...change} : item));
      return <article key={s.key} className="flex flex-wrap items-center gap-2 border-t border-[var(--border-subtle)] pt-3 text-sm"
        onDragOver={e => e.preventDefault()} onDrop={e => {
          e.preventDefault();
          const key = e.dataTransfer.getData('application/x-hos-unit');
          move(saved.findIndex(item => item.key === key),i);
        }}>
        <strong draggable onDragStart={e => e.dataTransfer.setData('application/x-hos-unit',s.key)} className="cursor-grab text-[var(--accent)]">#{i+1}</strong>
        <button className="pick-btn" aria-label={t('moveUp')+(i+1)+(english ? "" : "項")} disabled={!i} onClick={() => move(i,i-1)}><ArrowUp size={14}/></button>
        <button className="pick-btn" aria-label={t('moveDown')+(i+1)+(english ? "" : "項")} disabled={i===saved.length-1} onClick={() => move(i,i+1)}><ArrowDown size={14}/></button>
        {u ? <>
          <button className="cursor-pointer text-left hover:underline" onClick={() => open(u)}>
            <strong>{address(u)}</strong>
            <span className="block text-xs">{u.areaSqft} {t('areaPriceSeparator')}{u.price.toLocaleString()} · {u.status === 'selected' ? t('selected') : u.status === 'sold' ? t('sold') : t('unsold')}</span>
          </button>
          <StarButton unit={u} saved toggle={toggle}/>
        </> : <span>{s.key} {t('unconfirmedSuffix')}</span>}
        <select className="pick-input" aria-label={t('category')+s.key} value={s.category} onChange={e=>patch({category:e.target.value as Saved['category']})}>
          <option value="首選">{t('firstChoice')}</option><option value="後備">{t('backup')}</option><option value="排除">{t('exclude')}</option>
        </select>
        <input className="pick-input min-w-40 flex-1" aria-label={t('notes')+s.key} value={s.note} placeholder={t('privateNotes')} onChange={e=>patch({note:e.target.value})}/>
      </article>;
    })}
  </section>;
}
