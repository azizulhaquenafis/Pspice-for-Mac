import { useState } from 'react';
import { create } from 'zustand';
import { editablePartModel, modelParameters } from '../core/library';
import { Part } from '../core/model';
import { useStore } from '../state/store';
import { Dialog } from './Dialogs';

export const useModelEditor = create<{ partId: string | null }>(() => ({ partId: null }));
export const closeModelEditor = () => useModelEditor.setState({ partId: null });

export function openModelEditor() {
  const state = useStore.getState();
  const part = state.sel.parts.length === 1 ? state.doc.parts.find(p => p.id === state.sel.parts[0]) : undefined;
  if (!part || !editablePartModel(part)) {
    state.setStatus('Select one semiconductor or switch with an editable SPICE model');
    return;
  }
  state.setDialog(null);
  useModelEditor.setState({ partId: part.id });
}

export function ModelEditorDialog({ partId }: { partId: string }) {
  const part = useStore(s => s.doc.parts.find(p => p.id === partId));
  return part ? <ModelEditor part={part} /> : null;
}

function ModelEditor({ part }: { part: Part }) {
  const model = editablePartModel(part)!;
  const [value, setValue] = useState(part.props.MODEL_OVERRIDE || model.parameters);
  const params = modelParameters(value);
  const save = (override: string) => {
    useStore.getState().commit(doc => ({
      ...doc,
      parts: doc.parts.map(p => {
        if (p.id !== part.id) return p;
        const props = { ...p.props };
        if (override) props.MODEL_OVERRIDE = override; else delete props.MODEL_OVERRIDE;
        return { ...p, props };
      }),
    }), part.ref + ' model updated');
    closeModelEditor();
  };
  return <Dialog title={`Model Editor — ${part.ref}`} onClose={closeModelEditor} width={490} buttons={<>
    <button className="default" disabled={params === null} onClick={() => params !== null && save(params)}>OK</button>
    <button disabled={!part.props.MODEL_OVERRIDE} onClick={() => save('')}>Reset to Library Model</button>
    <button onClick={closeModelEditor}>Cancel</button>
  </>}>
    <div className="row"><label>Library model</label><code>{model.name} ({model.type})</code></div>
    <label htmlFor="model-parameters">Instance parameters</label>
    <textarea id="model-parameters" autoFocus rows={7} style={{ width: '100%', fontFamily: 'monospace' }}
      value={value} onChange={e => setValue(e.target.value)} />
    <p className={params === null ? 'trace-err' : 'muted'}>{params === null
      ? 'Enter numeric NAME=value parameters separated by spaces or newlines.'
      : 'The settings apply only to this instance.'}</p>
  </Dialog>;
}
