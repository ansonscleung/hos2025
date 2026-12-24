import { t, english } from '../i18n';
import { useRef, useState } from 'react';
import { categoryKeys, columns, readShortlist } from '../shortlistCsv';
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors } from '@dnd-kit/core';
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { restrictToVerticalAxis, restrictToParentElement } from '@dnd-kit/modifiers';
import { CSS } from '@dnd-kit/utilities';
import { GripVertical, Upload, ArrowDown, ArrowUp, Star, Download } from 'lucide-react';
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

function SortableFlat({id, label, children}: {id:string; label:string; children:React.ReactNode}) {
  const {attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition,
    isDragging, index, newIndex} = useSortable({id});
  const rank = newIndex + 1;
  return <article ref={setNodeRef} style={{transform:CSS.Translate.toString(transform), transition}}
    className={`relative flex flex-wrap items-center gap-2 border-t border-[var(--border-subtle)] py-3 text-sm ${
      isDragging ? 'z-10 rounded-lg bg-[var(--surface-card)] shadow-xl ring-2 ring-[var(--accent)]' : ''
    }`}>
    <button type="button" ref={setActivatorNodeRef} {...attributes} {...listeners}
      aria-label={t('dragFlat',{label,rank})}
      className={`flex min-h-10 min-w-14 touch-none select-none items-center rounded-md px-1 font-bold tabular-nums focus-visible:ring-2 ${
        isDragging ? 'cursor-grabbing bg-[var(--accent)] text-[var(--accent-text)]' :
        'cursor-grab text-[var(--accent)] hover:bg-[var(--accent-soft)]'
      }`}>
      <GripVertical size={16} aria-hidden="true"/>
      <span>#{rank}</span>
    </button>
    {children}
    {isDragging && index !== newIndex && <span aria-hidden="true"
      className="absolute -top-3 left-2 rounded-full bg-[var(--accent)] px-2 py-0.5 text-xs font-bold text-[var(--accent-text)]">
      #{index+1} → #{rank}
    </span>}
  </article>;
}

type Props = {
  units: MergedUnit[];
  saved: Saved[];
  update: (items: Saved[]) => void;
  open: (u: MergedUnit) => void;
  toggle: (u: MergedUnit) => void;
};

export function Shortlist({units, saved, update, open, toggle}: Props) {
  const sensors = useSensors(
    useSensor(PointerSensor,{activationConstraint:{distance:5}}),
    useSensor(KeyboardSensor,{coordinateGetter:sortableKeyboardCoordinates}),
  );
  const keys = saved.map(s => s.key);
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
    update(arrayMove(saved,i,j));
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
    <DndContext sensors={sensors} collisionDetection={closestCenter}
      modifiers={[restrictToVerticalAxis,restrictToParentElement]}
      accessibility={{screenReaderInstructions:{draggable:t('sortInstructions')}}}
      onDragEnd={({active,over})=>{
        if(over) move(keys.indexOf(String(active.id)),keys.indexOf(String(over.id)));
      }}>
      <SortableContext items={keys} strategy={verticalListSortingStrategy}>
        <div>
          {saved.map((s,i) => {
            const u = lookup.get(s.key);
            const patch = (change: Partial<Saved>) => update(saved.map(item => item === s ? {...s,...change} : item));
            return <SortableFlat key={s.key} id={s.key} label={u ? address(u) : s.key}>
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
            </SortableFlat>;
          })}
        </div>
      </SortableContext>
    </DndContext>
  </section>;
}
