import { useMemo, useState } from 'react';
import { PAGE_SIZES, PageSize } from '../core/model';
import { annotateSchematic, findSchematic, revealSchematic, showSchematicDialog, useSchematicCommands } from '../state/actions';
import { useStore } from '../state/store';
import { Dialog } from './Dialogs';

const close = () => showSchematicDialog(null);

export function SchematicToolsDialog() {
  const dialog = useSchematicCommands(s => s.dialog);
  if (dialog === 'find') return <FindDialog />;
  if (dialog === 'annotate') return <AnnotateDialog />;
  if (dialog === 'page') return <PageSizeDialog />;
  return null;
}

function FindDialog() {
  const doc = useStore(s => s.doc);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState('');
  const hits = useMemo(() => findSchematic(doc, query), [doc, query]);
  const choice = hits.find(result => result.id === selected) ?? hits[0];
  return <Dialog title="Find in Schematic" onClose={close} width={420} buttons={<>
    <button className="default" disabled={!choice} onClick={() => revealSchematic(choice)}>Find</button>
    <button onClick={close}>Close</button>
  </>}>
    <label className="row">Reference, net alias or value
      <input autoFocus value={query} onChange={e => setQuery(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter' && choice) revealSchematic(choice); }} />
    </label>
    {hits.length > 0 && <select aria-label="Matching schematic objects" size={Math.min(8, hits.length + 1)}
      value={choice.id} onChange={e => setSelected(e.target.value)} onDoubleClick={() => revealSchematic(choice)}>
      {hits.map(result => <option key={result.id} value={result.id}>{result.text}</option>)}
    </select>}
    {!hits.length && query.trim() && <div className="muted">No matching objects.</div>}
  </Dialog>;
}

function AnnotateDialog() {
  const doc = useStore(s => s.doc);
  const preview = useMemo(() => annotateSchematic(doc), [doc]);
  const changes = preview.parts.flatMap((part, index) => part.ref !== doc.parts[index].ref ? [{ from: doc.parts[index].ref, to: part.ref, id: part.id }] : []);
  return <Dialog title="Annotate Schematic" onClose={close} buttons={<>
    <button className="default" disabled={!changes.length}
      onClick={() => { useStore.getState().commit(annotateSchematic, 'Annotated schematic'); close(); }}>Annotate</button>
    <button onClick={close}>Cancel</button>
  </>}>
    <p>Assign references top to bottom, then left to right within each row.</p>
    {changes.length ? <div className="listbox" style={{ maxHeight: 180 }}>
      {changes.map(change => <div key={change.id} className="li">{change.from || 'Unassigned'} → {change.to}</div>)}
    </div> : <p>References already follow this order.</p>}
  </Dialog>;
}

function PageSizeDialog() {
  const doc = useStore(s => s.doc);
  const [size, setSize] = useState(doc.pageSize ?? 'A');
  const [title, setTitle] = useState(doc.title);
  const [documentNumber, setNumber] = useState(doc.titleBlock?.documentNumber ?? '');
  const [revision, setRevision] = useState(doc.titleBlock?.revision ?? '1');
  const save = () => {
    useStore.getState().commitView(d => ({ ...d, pageSize: size, title: title.trim(), titleBlock: { documentNumber, revision } }), 'Page setup changed');
    close();
  };
  return <Dialog title="Page Size and Title Block" onClose={close} buttons={<>
    <button className="default" disabled={!title.trim()} onClick={save}>OK</button><button onClick={close}>Cancel</button>
  </>}>
    <label className="row">Page size <select value={size} onChange={e => setSize(e.target.value as PageSize)}>
      {(Object.keys(PAGE_SIZES) as PageSize[]).map(page => <option key={page}>{page}</option>)}
    </select></label>
    <label className="row">Title <input value={title} onChange={e => setTitle(e.target.value)} /></label>
    <label className="row">Document number <input value={documentNumber} onChange={e => setNumber(e.target.value)} /></label>
    <label className="row">Revision <input value={revision} onChange={e => setRevision(e.target.value)} /></label>
  </Dialog>;
}
