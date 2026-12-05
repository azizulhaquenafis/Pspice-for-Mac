import { useState, ReactNode, useMemo } from 'react';
import { useStore } from '../state/store';
import { PART_CATALOG, getDef, pinPositions } from '../core/library';
import { EXAMPLES } from '../core/examples';
import { NETLIST_EXAMPLES } from '../core/netlistExamples';
import { SymbolBody, PartView } from './Symbol';
import { parseSpiceNumber, formatEng } from '../core/units';
import { isBraced, unbrace, tokenize } from '../core/params';
import { currentVector, dcPointCount, generateNetlist, temperatureSweep } from '../core/netlist';
import { advancedAnalysisDefaults as defaults, DcRange, newId, SimProfile, SchematicDoc } from '../core/model';
import { devPercent, isMonteCarloPart } from '../sim/monteCarlo';
import { download, exportOutputFile, simulate, schematicToNetlistEditor, getEngineDiagnostics, openDoc, openCirExample } from '../state/actions';

export function Dialog({ title, children, onClose, width = 360, buttons }: { title: string; children: ReactNode; onClose: () => void; width?: number; buttons?: ReactNode }) {
  return (
    <div className="modal-back" onMouseDown={onClose}>
      <div className="dialog" role="dialog" aria-label={title} style={{ width }} onMouseDown={e => e.stopPropagation()}
        onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}>
        <div className="dlg-title">{title}<button className="dlg-x" onClick={onClose} aria-label="Close">×</button></div>
        <div className="dlg-body">{children}</div>
        {buttons && <div className="dlg-buttons">{buttons}</div>}
      </div>
    </div>
  );
}

const close = () => useStore.getState().setDialog(null);

export function PartBrowser() {
  const [q, setQ] = useState('');
  const [selName, setSelName] = useState('R');
  const [category, setCategory] = useState('All');
  const categories = ['All', 'Passive', 'Sources', 'Semiconductors', 'Controlled sources', 'Analog IC', 'Switches', 'Connectors', 'Special'];
  const list = useMemo(() => PART_CATALOG.filter(d => (category === 'All' || d.category === category || (category === 'Connectors' && d.isGround)) &&
    (d.name + ' ' + d.description).toLowerCase().includes(q.toLowerCase())), [q, category]);
  const def = getDef(list.find(d => d.name === selName)?.name ?? list[0]?.name ?? 'R');
  const place = (name = def.name) => { useStore.getState().setTool({ kind: 'place', partType: name, rot: 0, mirror: false }); close(); };
  return (
    <Dialog title="Part Browser Basic" onClose={close} width={460} buttons={<>
      <button className="default" disabled={!list.length} onClick={() => place()}>Place &amp; Close</button><button onClick={close}>Close</button></>}>
      <div className="tabs" role="tablist" aria-label="Part categories" style={{ display: 'flex', flexWrap: 'wrap' }}>
        {categories.map(name => <button key={name} role="tab" aria-selected={name === category}
          className={name === category ? 'on' : ''} onClick={() => setCategory(name)}>{name}</button>)}
      </div>
      <div className="row"><label>Part Name:</label><input autoFocus value={q} onChange={e => { setQ(e.target.value); const m = PART_CATALOG.find(d => d.name.toLowerCase() === e.target.value.toLowerCase()); if (m) setSelName(m.name); }}
        onKeyDown={e => { if (e.key === 'Enter' && list.length) place(list.find(d => d.name === selName)?.name ?? list[0].name); }} /></div>
      <div className="row"><label>Description:</label><span className="desc">{list.length ? def.description : 'No matching parts'}</span></div>
      <div className="pb">
        <div className="listbox" style={{ height: 220, width: 190 }}>
          {list.map(d => <div key={d.name} className={`li${d.name === def.name ? ' on' : ''}`} onClick={() => setSelName(d.name)} onDoubleClick={() => place(d.name)}>{d.name}</div>)}
        </div>
        {list.length > 0 && <div className="pb-preview">
          <svg viewBox="-30 -30 110 100" width={200} height={180} className="preview">
            <g className="part"><SymbolBody def={def} /></g>
          </svg>
          <div className="muted">Library: {def.category}<br />Pins: {def.pins.map(p => p.name).join(', ')}</div>
        </div>}
      </div>
    </Dialog>
  );
}

function NumField({ value, onChange, unit, optional }: { value: string; onChange: (v: string) => void; unit?: string; optional?: boolean }) {
  const braced = isBraced(value);
  let exprErr = '';
  if (braced) { try { tokenize(unbrace(value)); } catch (e) { exprErr = (e as Error).message; } }
  const r = value.trim() === '' || braced ? null : parseSpiceNumber(value);
  const bad = (r && !r.ok) || (!optional && value.trim() === '') || !!exprErr;
  return (
    <span className="numfield">
      <input className={bad ? 'bad' : ''} value={value} onChange={e => onChange(e.target.value)} />
      <span className="hint">{braced ? (exprErr || 'parameter expression') : r ? (r.ok ? `= ${formatEng(r.value, 5)}${unit ?? ''}${r.warning ? ' ⚠ ' + r.warning : ''}` : r.error) : optional ? '(optional)' : 'required'}</span>
    </span>
  );
}

export function PropertiesDialog({ partId }: { partId: string }) {
  const part = useStore(s => s.doc.parts.find(p => p.id === partId));
  const [ref, setRef] = useState(part?.ref ?? '');
  const [props, setProps] = useState<Record<string, string>>({ ...(part?.props ?? {}) });
  if (!part) return null;
  const def = getDef(part.type);
  const errs = def.props.filter(pd => {
    const v = (props[pd.name] ?? '').trim();
    if (!v) return !pd.optional;
    if (pd.kind === 'num' && isBraced(v)) { try { tokenize(unbrace(v)); return false; } catch { return true; } }
    return pd.kind === 'num' && !parseSpiceNumber(v).ok;
  });
  const refBad = !def.isGround && !def.isParam && !def.isBubble && !/^[A-Za-z][A-Za-z0-9_]*$/.test(ref);
  const dup = useStore.getState().doc.parts.some(p => p.id !== partId && p.ref.toUpperCase() === ref.toUpperCase() && ref);
  const ok = () => {
    if (errs.length || refBad || dup) return;
    useStore.getState().commit(d => ({ ...d, parts: d.parts.map(p => p.id === partId ? { ...p, ref, props } : p) }), `${ref} attributes changed`);
    close();
  };
  return (
    <Dialog title={`${part.type}  —  ${part.ref}`} onClose={close} width={460} buttons={<>
      <button className="default" disabled={!!errs.length || refBad || dup} onClick={ok}>OK</button><button onClick={close}>Cancel</button></>}>
      <form onSubmit={e => { e.preventDefault(); ok(); }}>
        <table className="attr">
          <tbody>
            {!def.isGround && !def.isParam && !def.isBubble && <tr><td>REFDES</td><td><input value={ref} className={refBad || dup ? 'bad' : ''} onChange={e => setRef(e.target.value)} />{dup && <span className="hint">duplicate</span>}</td></tr>}
            {def.props.map(pd => (
              <tr key={pd.name} title={pd.help}>
                <td>{pd.name}{pd.help && <span className="muted"> ({pd.help})</span>}</td>
                <td>{pd.kind === 'num'
                  ? <NumField value={props[pd.name] ?? ''} unit={pd.unit} optional={pd.optional} onChange={v => setProps({ ...props, [pd.name]: v })} />
                  : <input style={{ width: 220 }} value={props[pd.name] ?? ''} onChange={e => setProps({ ...props, [pd.name]: e.target.value })} />}</td>
              </tr>
            ))}
            {def.props.length === 0 && <tr><td colSpan={2} className="muted">This part has no editable attributes.{def.models ? ' Model: ' + def.models[0].split(' ')[1] : ''}</td></tr>}
          </tbody>
        </table>
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}

export function LabelDialog({ labelId, at, mode }: { labelId?: string; at?: { x: number; y: number }; mode: 'alias' | 'text' }) {
  const label = useStore(s => s.doc.labels.find(l => l.id === labelId));
  const [text, setText] = useState(label?.text ?? '');
  const bad = mode === 'alias' ? !/^[A-Za-z0-9_]+$/.test(text) : !text.trim();
  const ok = () => {
    if (bad) return;
    useStore.getState().commit(d => label
      ? { ...d, labels: d.labels.map(l => l.id === label.id ? { ...l, text } : l) }
      : { ...d, labels: [...d.labels, { id: newId('l'), x: at!.x, y: at!.y, text, kind: mode }] }, mode === 'alias' ? `Net alias ${text}` : 'Text placed');
    close();
  };
  return (
    <Dialog title={mode === 'alias' ? 'Set Attribute Value — LABEL' : 'Text'} onClose={close} width={320} buttons={<>
      <button className="default" disabled={bad} onClick={ok}>OK</button><button onClick={close}>Cancel</button></>}>
      <form onSubmit={e => { e.preventDefault(); ok(); }}>
        <div className="row"><label>{mode === 'alias' ? 'LABEL' : 'Text'}</label><input autoFocus value={text} onChange={e => setText(e.target.value)} /></div>
        {mode === 'alias' && <div className="muted">Net alias names the net (letters, digits, _). Use "0" for ground. Nets with the same alias are connected.</div>}
      </form>
    </Dialog>
  );
}

// ---------- Analysis Setup ----------
type ProfKey = 'tran' | 'dc' | 'ac';
import { sweepValues } from '../sim/parametric';
const setProf = (fn: (p: SimProfile) => SimProfile) => useStore.getState().commit(d => ({ ...d, profile: fn(d.profile) }), 'Analysis setup changed');

export function AnalysisSetup() {
  const prof = useStore(s => s.doc.profile);
  const st = useStore.getState();
  const [advanced, setAdvanced] = useState<AdvancedSetupKey | null>(null);
  type Row = { label: string; key?: ProfKey | 'param' | AdvancedSetupKey; open?: () => void; check?: boolean | null; fixed?: boolean };
  const tog = (k: NonNullable<Row['key']>) => setProf(p => ({
    ...p, [k]: { ...defaults[k as AdvancedSetupKey], ...p[k], enabled: !p[k]?.enabled },
  }));
  // Layout follows the PSpice 9.1 Schematics Analysis Setup dialog (two columns, Close at the top right).
  const left: Row[] = [
    { label: 'AC Sweep...', key: 'ac', open: () => st.setDialog('ac') },
    { label: 'Load Bias Point...', check: false },
    { label: 'Save Bias Point...', check: false },
    { label: 'DC Sweep...', key: 'dc', open: () => st.setDialog('dc') },
    { label: 'Monte Carlo...', key: 'monteCarlo', open: () => setAdvanced('monteCarlo') },
    { label: 'Bias Point Detail', check: true, fixed: true },
    { label: 'Digital Setup...', check: null },
  ];
  const right: Row[] = [
    { label: 'Options...', check: null },
    { label: 'Parametric...', key: 'param', open: () => st.setDialog('param') },
    { label: 'Sensitivity...', key: 'sens', open: () => setAdvanced('sens') },
    { label: 'Temperature...', key: 'temperature', open: () => setAdvanced('temperature') },
    { label: 'Transfer Function...', key: 'tf', open: () => setAdvanced('tf') },
    { label: 'Transient...', key: 'tran', open: () => st.setDialog('tran') },
  ];
  const cell = (r: Row) => {
    const avail = !!r.key || r.fixed;
    const checked = r.key ? !!prof[r.key]?.enabled : !!r.check;
    return (
      <div key={r.label} className={`as-row${avail ? '' : ' na'}`} data-tip={avail ? undefined : `${r.label.replace('...', '')}|Not yet available in this version`}>
        <span className="as-chk">{r.check !== null && <input type="checkbox" aria-label={`Enable ${r.label}`} disabled={!r.key} checked={checked} onChange={() => r.key && tog(r.key)} />}</span>
        <button disabled={!r.open} onClick={() => r.open?.()}>{r.label}</button>
      </div>
    );
  };
  if (advanced) return <AdvancedSetupDialog key={advanced} name={advanced} onClose={() => setAdvanced(null)} />;
  return (
    <div className="modal-back" onMouseDown={close}>
      <div className="dialog" role="dialog" aria-label="Analysis Setup" style={{ width: 470 }} onMouseDown={e => e.stopPropagation()}
        onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } }}>
        <div className="dlg-title">Analysis Setup<button className="dlg-x" onClick={close} aria-label="Close">×</button></div>
        <div className="dlg-body as-body">
          <div className="as-col"><div className="as-head">Enabled</div>{left.map(cell)}</div>
          <div className="as-col"><div className="as-head">Enabled</div>{right.map(cell)}</div>
          <div className="as-close"><button className="default" onClick={close}>Close</button></div>
        </div>
      </div>
    </div>
  );
}

type AdvancedSetupKey = 'tf' | 'sens' | 'temperature' | 'monteCarlo';

function AdvancedSetupDialog({ name, onClose }: { name: AdvancedSetupKey; onClose: () => void }) {
  const doc = useStore(s => s.doc);
  const [output, setOutput] = useState((name === 'tf' || name === 'sens') ? (doc.profile[name] ?? defaults[name]).output : '');
  const [input, setInput] = useState((doc.profile.tf ?? defaults.tf).input);
  const [temp, setTemp] = useState(doc.profile.temperature ?? defaults.temperature);
  const [mc, setMc] = useState(doc.profile.monteCarlo ?? defaults.monteCarlo);
  const sweeper = temperatureSweep({ ...temp, enabled: true });
  const temps = sweeper ? sweepValues(sweeper) : null;
  const passives = doc.parts.filter(part => isMonteCarloPart(part.type));
  const validDev = passives.every(part => {
    const value = mc.dev?.[part.id] ?? part.props.DEV ?? '';
    if (!value.trim()) return true;
    const parsed = devPercent(value);
    return parsed.ok && parsed.value >= 0 && parsed.value < 100;
  });
  const valid = name === 'tf' ? !!output.trim() && !!input.trim() : name === 'sens' ? !!output.trim()
    : name === 'temperature' ? (temps ? !temps.error && temps.values.every(t => t > -273.15) : parseSpiceNumber(temp.nominal).value > -273.15)
      : Number.isInteger(mc.runs) && mc.runs >= 1 && mc.runs <= 50 && Number.isInteger(mc.seed) && mc.seed >= 0 && mc.seed <= 0xffffffff && validDev
        && passives.some(part => devPercent(mc.dev?.[part.id] ?? part.props.DEV ?? '').value > 0);
  const save = () => {
    if (name === 'tf') setProf(p => ({ ...p, tf: { enabled: true, output, input } }));
    if (name === 'sens') setProf(p => ({ ...p, sens: { enabled: true, output } }));
    if (name === 'temperature') setProf(p => ({ ...p, temperature: { ...temp, enabled: true } }));
    if (name === 'monteCarlo') setProf(p => ({ ...p, monteCarlo: { ...mc, enabled: true } }));
    onClose();
  };
  return <Dialog title={{ tf: 'Transfer Function', sens: 'DC Sensitivity', temperature: 'Temperature', monteCarlo: 'Monte Carlo' }[name]}
    onClose={onClose} width={420} buttons={<><button className="default" onClick={save} disabled={!valid}>OK</button><button onClick={onClose}>Cancel</button></>}>
    {(name === 'tf' || name === 'sens') && <label className="row">Output variable <input value={output} onChange={e => setOutput(e.target.value)} placeholder="V(OUT)" /></label>}
    {name === 'tf' && <label className="row">Input source <input value={input} onChange={e => setInput(e.target.value)} placeholder="V1" /></label>}
    {name === 'temperature' && <>
      <label className="row">Fixed temperature (°C) <input value={temp.nominal} onChange={e => setTemp({ ...temp, nominal: e.target.value })} disabled={!!sweeper} /></label>
      <label className="row">Sweep values (°C) <input value={temp.values} onChange={e => setTemp({ ...temp, values: e.target.value })} placeholder="e.g. -40 27 85" /></label>
      {temps?.error && <div className="trace-err">{temps.error}</div>}
    </>}
    {name === 'monteCarlo' && <>
      <label className="row">Trials (1–50) <input type="number" min={1} max={50} value={mc.runs} onChange={e => setMc({ ...mc, runs: e.target.valueAsNumber })} /></label>
      <label className="row">Seed <input type="number" min={0} max={0xffffffff} value={mc.seed} onChange={e => setMc({ ...mc, seed: e.target.valueAsNumber })} /></label>
      <fieldset><legend>DEV tolerance (%)</legend><div style={{ maxHeight: 245, overflow: 'auto' }}>
        {passives.map(part => <label className="row" key={part.id}>{part.ref}
          <input aria-label={part.ref + ' DEV percent'} value={mc.dev?.[part.id] ?? part.props.DEV ?? ''}
            onChange={e => setMc({ ...mc, dev: { ...mc.dev, [part.id]: e.target.value } })} placeholder="0" /></label>)}
        {!passives.length && <span className="muted">Place a resistor, capacitor or inductor to assign a DEV tolerance.</span>}
      </div></fieldset>
      <div className="muted">Each trial independently samples each part within its ±DEV range.</div>
    </>}
  </Dialog>;
}

export function ParamDialog() {
  const p = useStore(s => s.doc.profile.param);
  const [v, setV] = useState(p);
  const parts = useStore(s => s.doc.parts);
  const initialSrcKind = useMemo<'V' | 'I'>(() => {
    const match = parts.find(q => q.ref.toUpperCase() === p.name.trim().toUpperCase());
    return match && getDef(match.type).spiceLetter === 'I' ? 'I' : 'V';
  }, [parts, p.name]);
  const [srcKind, setSrcKind] = useState<'V' | 'I'>(initialSrcKind);
  const params = useMemo(() => parts.flatMap(q => getDef(q.type).isParam ? [1, 2, 3].map(i => q.props[`NAME${i}`]?.trim()).filter(Boolean) as string[] : []), [parts]);
  const srcs = useMemo(() => parts.filter(q => getDef(q.type).spiceLetter === srcKind).map(q => q.ref), [parts, srcKind]);
  const sv = sweepValues(v);
  const back = () => useStore.getState().setDialog('analysis');
  const ok = () => { if (sv.error) return; setProf(pp => ({ ...pp, param: { ...v, enabled: true } })); back(); };
  const radio = (label: string, on: boolean, set: (() => void) | null) =>
    <label key={label} className={`chk${set ? '' : ' na'}`}><input type="radio" checked={on} disabled={!set} onChange={() => set?.()} /> {label}{set ? '' : ''}</label>;
  return (
    <Dialog title="Parametric" onClose={back} width={460} buttons={<>
      <button className="default" disabled={!!sv.error} onClick={ok}>OK</button><button onClick={back}>Cancel</button></>}>
      <div className="dc-grid">
        <fieldset><legend>Swept Var. Type</legend>
          {radio('Voltage Source', v.varType === 'source' && srcKind === 'V', () => { setSrcKind('V'); setV({ ...v, varType: 'source' }); })}
          {radio('Temperature', v.varType === 'temp', () => setV({ ...v, varType: 'temp' }))}
          {radio('Current Source', v.varType === 'source' && srcKind === 'I', () => { setSrcKind('I'); setV({ ...v, varType: 'source' }); })}
          {radio('Model Parameter', false, null)}
          {radio('Global Parameter', v.varType === 'global', () => setV({ ...v, varType: 'global' }))}
        </fieldset>
        <fieldset><legend>Sweep Type</legend>
          {radio('Linear', v.sweep === 'lin', () => setV({ ...v, sweep: 'lin' }))}
          {radio('Octave', v.sweep === 'oct', () => setV({ ...v, sweep: 'oct' }))}
          {radio('Decade', v.sweep === 'dec', () => setV({ ...v, sweep: 'dec' }))}
          {radio('Value List', v.sweep === 'list', () => setV({ ...v, sweep: 'list' }))}
        </fieldset>
      </div>
      <div className="row"><label>Name:</label>
        <input list="param-names" disabled={v.varType === 'temp'} value={v.varType === 'temp' ? '' : v.name} onChange={e => setV({ ...v, name: e.target.value })} />
        <datalist id="param-names">{(v.varType === 'global' ? params : srcs).map(n => <option key={n} value={n} />)}</datalist>
        {v.varType === 'global' && !params.some(n => n.toLowerCase() === v.name.trim().toLowerCase()) && <span className="hint">⚠ not in a PARAMETERS block</span>}
      </div>
      <div className="row na"><label>Model Type:</label><input disabled /></div>
      <div className="row na"><label>Model Name:</label><input disabled /></div>
      <div className="row na"><label>Param. Name:</label><input disabled /></div>
      {v.sweep === 'list' ? (
        <div className="row"><label>Values:</label><input style={{ flex: 1 }} value={v.values} onChange={e => setV({ ...v, values: e.target.value })} placeholder="e.g. 1 10 50 100 220" /></div>
      ) : <>
        <Field label="Start Value:" value={v.start} onChange={x => setV({ ...v, start: x })} />
        <Field label="End Value:" value={v.end} onChange={x => setV({ ...v, end: x })} />
        <Field label={v.sweep === 'lin' ? 'Increment:' : v.sweep === 'dec' ? 'Pts/Decade:' : 'Pts/Octave:'} value={v.incr} onChange={x => setV({ ...v, incr: x })} />
      </>}
      <div className={sv.error ? 'trace-err' : 'muted'}>{sv.error ?? `${sv.values.length} run(s): ${sv.values.slice(0, 12).map(x => formatEng(x, 4)).join(', ')}${sv.values.length > 12 ? ', …' : ''}`}</div>
      <div className="muted">Each value is a separate ngspice run of every enabled analysis. Reference the parameter in part values as {'{'}Name{'}'}, e.g. {'{Rh}'} or {'{2*Rh}'}.</div>
    </Dialog>
  );
}

function Field({ label, value, onChange, optional }: { label: string; value: string; onChange: (v: string) => void; optional?: boolean }) {
  return <div className="row"><label>{label}</label><NumField value={value} onChange={onChange} optional={optional} /></div>;
}

function useLocal<K extends ProfKey>(k: K) {
  const p = useStore(s => s.doc.profile[k]);
  const [v, setV] = useState(p);
  const save = (valid: boolean) => { if (!valid) return; setProf(pp => ({ ...pp, [k]: { ...v, enabled: true } })); useStore.getState().setDialog('analysis'); };
  return [v, setV, save] as const;
}
const isNum = (s: string, opt = false) => (opt && !s.trim()) || parseSpiceNumber(s).ok;

export function TranDialog() {
  const [v, setV, save] = useLocal('tran');
  const valid = isNum(v.printStep) && isNum(v.finalTime) && isNum(v.noPrint, true) && isNum(v.stepCeiling, true);
  return (
    <Dialog title="Transient" onClose={() => useStore.getState().setDialog('analysis')} width={380} buttons={<>
      <button className="default" disabled={!valid} onClick={() => save(valid)}>OK</button><button onClick={() => useStore.getState().setDialog('analysis')}>Cancel</button></>}>
      <fieldset><legend>Transient Analysis</legend>
        <Field label="Print Step:" value={v.printStep} onChange={x => setV({ ...v, printStep: x })} />
        <Field label="Final Time:" value={v.finalTime} onChange={x => setV({ ...v, finalTime: x })} />
        <Field label="No-Print Delay:" value={v.noPrint} optional onChange={x => setV({ ...v, noPrint: x })} />
        <Field label="Step Ceiling:" value={v.stepCeiling} optional onChange={x => setV({ ...v, stepCeiling: x })} />
      </fieldset>
      <div className="muted">Print Step sets the output spacing only. Empty Step Ceiling = Final Time / 200. Capacitor/inductor IC= attributes are always applied (PSpice-style bias point); UIC additionally starts parts without IC at 0.</div>
      <div className="row"><label /><label className="chk"><input type="checkbox" disabled /> Detailed Bias Pt.</label></div>
      <div className="row"><label /><label className="chk"><input type="checkbox" checked={v.uic} onChange={e => setV({ ...v, uic: e.target.checked })} /> Skip initial transient solution (UIC)</label></div>
      <fieldset className="na" title="Not yet available"><legend>Fourier Analysis</legend><label className="chk"><input type="checkbox" disabled /> Enable Fourier (not yet available)</label></fieldset>
    </Dialog>
  );
}

export function DcDialog() {
  const [v, setV, save] = useLocal('dc');
  const [nested, setNested] = useState<DcRange | null>(null);
  const varType = v.varType ?? 'source';
  const parts = useStore(s => s.doc.parts);
  const srcs = useMemo(() => parts.filter(p => ['V', 'I'].includes(getDef(p.type).spiceLetter)).map(p => p.ref), [parts]);
  const params = useMemo(() => parts.flatMap(q => getDef(q.type).isParam ? [1, 2, 3].map(i => q.props[`NAME${i}`]?.trim()).filter(Boolean) as string[] : []), [parts]);
  const names = varType === 'param' ? params : srcs;
  const valid = Number.isFinite(dcPointCount(v)) && !!v.source.trim() &&
    (!v.nested || (Number.isFinite(dcPointCount(v.nested)) && v.nested.source.toLowerCase() !== v.source.trim().toLowerCase()));
  const setVarType = (vt: 'source' | 'param') => {
    const list = vt === 'param' ? params : srcs;
    const keep = list.some(n => n.toLowerCase() === v.source.trim().toLowerCase());
    setV({ ...v, varType: vt, nested: vt === 'param' ? undefined : v.nested, source: keep ? v.source : (list[0] ?? v.source) });
  };
  const outerSources = srcs.filter(ref => ref.toLowerCase() !== v.source.trim().toLowerCase());
  const updateNested = (value?: DcRange) => { setV({ ...v, nested: value }); setNested(null); };
  if (nested) return <Dialog title="Nested DC Sweep" onClose={() => setNested(null)} buttons={<>
    <button className="default" disabled={!outerSources.includes(nested.source) || !Number.isFinite(dcPointCount(nested))}
      onClick={() => updateNested(nested)}>OK</button>
    {v.nested && <button onClick={() => updateNested()}>Remove Nested Sweep</button>}
    <button onClick={() => setNested(null)}>Cancel</button>
  </>}>
    <label className="row">Secondary source <select value={nested.source} onChange={e => setNested({ ...nested, source: e.target.value })}>
      <option value="">Select a source</option>{outerSources.map(ref => <option key={ref}>{ref}</option>)}
    </select></label>
    <Field label="Start Value:" value={nested.start} onChange={start => setNested({ ...nested, start })} />
    <Field label="End Value:" value={nested.end} onChange={end => setNested({ ...nested, end })} />
    <Field label="Increment:" value={nested.incr} onChange={incr => setNested({ ...nested, incr })} />
  </Dialog>;
  return (
    <Dialog title="DC Sweep" onClose={() => useStore.getState().setDialog('analysis')} width={420} buttons={<>
      <button className="default" disabled={!valid} onClick={() => save(valid)}>OK</button><button onClick={() => useStore.getState().setDialog('analysis')}>Cancel</button></>}>
      <div className="dc-grid">
        <fieldset><legend>Swept Var. Type</legend>
          <label className="chk"><input type="radio" checked={varType === 'source'} onChange={() => setVarType('source')} /> Voltage/Current Source</label>
          <label className="chk"><input type="radio" checked={varType === 'param'} onChange={() => setVarType('param')} /> Global Parameter</label>
          {['Temperature', 'Model Parameter'].map(t => <label key={t} className="chk na" title="Not yet available"><input type="radio" disabled /> {t} (not yet available)</label>)}
        </fieldset>
        <fieldset><legend>Sweep Type</legend>
          <label className="chk"><input type="radio" checked readOnly /> Linear</label>
          {['Octave', 'Decade', 'Value List'].map(t => <label key={t} className="chk na" title="Not yet available"><input type="radio" disabled /> {t} (not yet available)</label>)}
        </fieldset>
      </div>
      <div className="row"><label>Name:</label><input list="dc-srcs" value={v.source} onChange={e => setV({ ...v, source: e.target.value })} placeholder={varType === 'param' ? 'e.g. RVAR' : 'e.g. V1'} />
        <datalist id="dc-srcs">{names.map(s => <option key={s} value={s} />)}</datalist></div>
      <Field label="Start Value:" value={v.start} onChange={x => setV({ ...v, start: x })} />
      <Field label="End Value:" value={v.end} onChange={x => setV({ ...v, end: x })} />
      <Field label="Increment:" value={v.incr} onChange={x => setV({ ...v, incr: x })} />
      <div className="row"><label /><button disabled={varType !== 'source' || !outerSources.length}
        onClick={() => setNested(v.nested ?? { source: outerSources[0], start: '0', end: '1', incr: '0.1' })}>Nested Sweep...</button>
        {v.nested && <span>{v.nested.source} from {v.nested.start} to {v.nested.end}</span>}</div>
    </Dialog>
  );
}

export function AcDialog() {
  const [v, setV, save] = useLocal('ac');
  const noise = v.noise ?? defaults.noise;
  const interval = parseSpiceNumber(noise.interval);
  const valid = isNum(v.points) && isNum(v.start) && isNum(v.end) &&
    (!noise.enabled || (!!noise.input.trim() && !!noise.output.trim() && Number.isSafeInteger(interval.value) && interval.value >= 0));
  return (
    <Dialog title="AC Sweep and Noise Analysis" onClose={() => useStore.getState().setDialog('analysis')} width={420} buttons={<>
      <button className="default" disabled={!valid} onClick={() => save(valid)}>OK</button><button onClick={() => useStore.getState().setDialog('analysis')}>Cancel</button></>}>
      <div className="dc-grid">
        <fieldset><legend>AC Sweep Type</legend>
          {(['lin', 'oct', 'dec'] as const).map(t => <label key={t} className="chk"><input type="radio" checked={v.sweep === t} onChange={() => setV({ ...v, sweep: t })} /> {{ lin: 'Linear', oct: 'Octave', dec: 'Decade' }[t]}</label>)}
        </fieldset>
        <fieldset><legend>Sweep Parameters</legend>
          <Field label={v.sweep === 'lin' ? 'Total Pts.:' : v.sweep === 'dec' ? 'Pts/Decade:' : 'Pts/Octave:'} value={v.points} onChange={x => setV({ ...v, points: x })} />
          <Field label="Start Freq.:" value={v.start} onChange={x => setV({ ...v, start: x })} />
          <Field label="End Freq.:" value={v.end} onChange={x => setV({ ...v, end: x })} />
        </fieldset>
      </div>
      <fieldset><legend>Noise Analysis</legend>
        <label className="chk"><input type="checkbox" checked={noise.enabled}
          onChange={e => setV({ ...v, noise: { ...noise, enabled: e.target.checked } })} /> Noise Enabled</label>
        {noise.enabled && <>
          <label className="row">Output voltage <input value={noise.output} onChange={e => setV({ ...v, noise: { ...noise, output: e.target.value } })} /></label>
          <label className="row">Input source <input value={noise.input} onChange={e => setV({ ...v, noise: { ...noise, input: e.target.value } })} /></label>
          <Field label="Summary interval:" value={noise.interval} onChange={value => setV({ ...v, noise: { ...noise, interval: value } })} />
        </>}
      </fieldset>
      <div className="muted">Set an AC magnitude on a source (VAC part, or AC attribute of VSIN/VPULSE).</div>
    </Dialog>
  );
}

export function NetlistViewer() {
  const doc = useStore(s => s.doc);
  const nl = useMemo(() => generateNetlist(doc), [doc]);
  const title = doc.title;
  const sim = useStore(s => s.sim);
  const hasRun = !!sim.result && !sim.stale && !!sim.netlist;
  const [tab, setTab] = useState<'generated' | 'simulated'>(hasRun ? 'simulated' : 'generated');
  const text = tab === 'simulated' && hasRun ? sim.netlist : nl.text;
  return (
    <Dialog title={`${title}.cir — Netlist`} onClose={close} width={640} buttons={<>
      <button onClick={() => navigator.clipboard?.writeText(text)}>Copy</button>
      <button onClick={() => download(`${title}.cir`, text)}>Export .cir…</button>
      <button onClick={schematicToNetlistEditor} title="Open the schematic netlist in the Netlist Editor to edit and re-simulate">Open in Netlist Editor</button>
      <button className="default" onClick={close}>Close</button></>}>
      <div className="tabs">
        <button className={tab === 'generated' ? 'on' : ''} onClick={() => setTab('generated')}>Schematic netlist</button>
        <button className={tab === 'simulated' ? 'on' : ''} disabled={!hasRun} onClick={() => setTab('simulated')}
          title={hasRun ? '' : 'Run a simulation first'}>Last simulated deck{hasRun ? ` (${sim.source})` : ''}</button>
      </div>
      <pre className="netlist">{text}</pre>
      {tab === 'generated' && <Diagnostics />}
    </Dialog>
  );
}

function Diagnostics() {
  const doc = useStore(s => s.doc);
  const nl = useMemo(() => generateNetlist(doc), [doc]);
  if (!nl.diagnostics.length) return <div className="ok-msg">No ERC errors or warnings.</div>;
  return <ul className="diags">{nl.diagnostics.map((d, i) => <li key={i} className={d.level}>{d.level.toUpperCase()}: {d.message}</li>)}</ul>;
}

export function ErcDialog() {
  return <Dialog title="Electrical Rule Check" onClose={close} width={520} buttons={<button className="default" onClick={close}>OK</button>}><Diagnostics /></Dialog>;
}

export function OutputDialog() {
  const sim = useStore(s => s.sim);
  const r = sim.result;
  const hasOut = !!sim.outputFile;
  const [tab, setTab] = useState<'out' | 'summary' | 'log'>(r && !r.ok ? 'summary' : hasOut ? 'out' : 'summary');
  const diag = getEngineDiagnostics();
  return (
    <Dialog title="Simulation Output (.out)" onClose={close} width={720} buttons={<>
      <button disabled={!hasOut} onClick={() => navigator.clipboard?.writeText(sim.outputFile)}>Copy .out</button>
      <button disabled={!hasOut} onClick={exportOutputFile}>Save .out…</button>
      <button onClick={() => { close(); simulate(); }}>Re-run</button>
      <button className="default" onClick={close}>Close</button></>}>
      <div className="tabs">
        <button className={tab === 'out' ? 'on' : ''} disabled={!hasOut} onClick={() => setTab('out')}>Output File (.out)</button>
        <button className={tab === 'summary' ? 'on' : ''} onClick={() => setTab('summary')}>Summary</button>
        <button className={tab === 'log' ? 'on' : ''} onClick={() => setTab('log')}>ngspice Log</button>
      </div>
      {tab === 'out' && <pre className="netlist" style={{ maxHeight: '55vh' }}>{sim.outputFile || 'Run a simulation (F11) to generate the PSpice 9.2 .out file.'}</pre>}
      {tab === 'summary' && <>
        {sim.notes.length > 0 && <ul className="diags">{sim.notes.map((n, i) => <li key={i} className="warning">Note: {n}</li>)}</ul>}
        {r?.errors.length ? <ul className="diags">{r.errors.map((e, i) => <li key={i} className="error">{e}</li>)}</ul> : <div className="ok-msg">{r ? 'Simulation completed.' : 'No simulation run yet.'}</div>}
        {r && !r.ok && <div className="muted">Common causes: missing ground (node 0), a floating node with no DC path to ground, a loop of voltage sources/inductors, an undefined .model/.param, or a zero-valued resistor.</div>}
      </>}
      {tab === 'log' && <pre className="netlist" style={{ maxHeight: '55vh' }}>{r?.log || '(no engine log)'}</pre>}
      <div className="muted" style={{ marginTop: 6 }}>
        Engine: {diag.ngspiceVersion} · State: {diag.state}
        {diag.initMs !== null ? ` · WASM init: ${diag.initMs} ms` : ''}
        {r ? ` · Run: ${r.elapsedMs.toFixed(0)} ms` : ''}
      </div>
    </Dialog>
  );
}

export function DisplayOptionsDialog() {
  const cur = useStore(s => s.displayOpts);
  const [opts, setOpts] = useState(cur);
  const ok = () => {
    useStore.setState({ displayOpts: opts, status: 'Display options updated' });
    close();
  };
  return (
    <Dialog title="Display Options" onClose={close} width={400} buttons={<>
      <button className="default" onClick={ok}>OK</button><button onClick={close}>Cancel</button></>}>
      <fieldset><legend>Schematic Grid</legend>
        <label className="chk"><input type="checkbox" checked={opts.showGrid} onChange={e => setOpts({ ...opts, showGrid: e.target.checked })} /> Display Grid Dots</label>
      </fieldset>
      <fieldset><legend>Bias Point Display (PSpice 9.2)</legend>
        <label className="chk"><input type="checkbox" checked={opts.pspiceBiasStyle} onChange={e => setOpts({ ...opts, pspiceBiasStyle: e.target.checked })} /> PSpice 9.2 current badges (royal blue at entry pin, positive magnitude)</label>
        <div className="row" style={{ marginTop: 6 }}>
          <label style={{ width: 150 }}>Decimal Places:</label>
          <select value={opts.biasDecimals} onChange={e => setOpts({ ...opts, biasDecimals: +e.target.value })}>
            <option value={2}>2 (PSpice 9.2 default, e.g. 20.00V)</option>
            <option value={3}>3 (e.g. 20.000V)</option>
            <option value={4}>4 (e.g. 20.0000V)</option>
          </select>
        </div>
      </fieldset>
    </Dialog>
  );
}

/** Miniature live SVG preview of a schematic example inside the Examples browser popup. */
function MiniSchematicPreview({ doc }: { doc: SchematicDoc }) {
  const vb = useMemo(() => {
    const xs: number[] = [], ys: number[] = [];
    for (const p of doc.parts) {
      xs.push(p.x - 18, p.x + 56);
      ys.push(p.y - 18, p.y + 52);
      for (const q of pinPositions(p)) { xs.push(q.x - 16, q.x + 16); ys.push(q.y - 16, q.y + 16); }
    }
    for (const w of doc.wires) { xs.push(w.a.x, w.b.x); ys.push(w.a.y, w.b.y); }
    for (const l of doc.labels) { xs.push(l.x - 10, l.x + 28); ys.push(l.y - 12, l.y + 8); }
    if (!xs.length) return '0 0 200 140';
    const x0 = Math.min(...xs) - 24, y0 = Math.min(...ys) - 24;
    const x1 = Math.max(...xs) + 24, y1 = Math.max(...ys) + 24;
    return `${x0} ${y0} ${Math.max(80, x1 - x0)} ${Math.max(60, y1 - y0)}`;
  }, [doc]);
  return (
    <svg viewBox={vb} preserveAspectRatio="xMidYMid meet" className="ex-svg-preview" aria-label="Schematic preview">
      <g className="wires">
        {doc.wires.map(w => <line key={w.id} x1={w.a.x} y1={w.a.y} x2={w.b.x} y2={w.b.y} className="wire" />)}
      </g>
      {doc.parts.map(p => <PartView key={p.id} p={p} selected={false} />)}
      {doc.labels.map(l => <text key={l.id} x={l.x + 2} y={l.y - 3} className={`label ${l.kind}`}>{l.text}</text>)}
    </svg>
  );
}

/** Clean popup browser for all Schematic & Netlist Mode examples (with categories, search & live preview). */
export function ExamplesDialog() {
  const mainView = useStore(s => s.mainView);
  const [mode, setMode] = useState<'schematic' | 'netlist'>(mainView);
  const [cat, setCat] = useState<string>('All');
  const [q, setQ] = useState('');
  const [selIdx, setSelIdx] = useState(0);

  const items = mode === 'schematic' ? EXAMPLES : NETLIST_EXAMPLES;
  const categories = useMemo(() => {
    const uniq = [...new Set(items.map(i => i.category))];
    const labs = uniq.filter(c => c.startsWith('EEE 102')).sort();
    const rest = uniq.filter(c => !c.startsWith('EEE 102'));
    return ['All', ...labs, ...rest];
  }, [items]);
  const filtered = useMemo(() => {
    const ql = q.trim().toLowerCase();
    return items.filter(it =>
      (cat === 'All' || it.category === cat) &&
      (!ql || (it.name + ' ' + it.description + ' ' + it.category + ' ' + it.analyses.join(' ')).toLowerCase().includes(ql)),
    );
  }, [items, cat, q]);

  const active = filtered[Math.min(selIdx, Math.max(0, filtered.length - 1))] ?? null;
  const previewDoc = useMemo(() => (mode === 'schematic' && active && 'make' in active ? active.make() : null), [mode, active]);

  const switchMode = (m: 'schematic' | 'netlist') => { setMode(m); setCat('All'); setSelIdx(0); };

  const openSelected = (andRun: boolean) => {
    if (!active) return;
    if (mode === 'schematic' && 'make' in active) {
      useStore.setState({ mainView: 'schematic' });
      openDoc(active.make());
      close();
      if (andRun) setTimeout(() => { void simulate(); }, 40);
    } else if (mode === 'netlist' && 'text' in active) {
      openCirExample(active.text, `${active.name.replace(/\W+/g, '_')}.cir`);
      close();
      if (andRun) setTimeout(() => { void simulate(); }, 40);
    }
  };

  return (
    <Dialog title="OpenSpice Examples Library" onClose={close} width={760} buttons={<>
      <button disabled={!active} onClick={() => openSelected(false)}>Open</button>
      <button className="default" disabled={!active} onClick={() => openSelected(true)}>Open &amp; Simulate</button>
      <button onClick={close}>Close</button></>}>
      <div className="ex-top">
        <div className="tabs">
          <button className={mode === 'schematic' ? 'on' : ''} onClick={() => switchMode('schematic')}>Schematic Circuits ({EXAMPLES.length})</button>
          <button className={mode === 'netlist' ? 'on' : ''} onClick={() => switchMode('netlist')}>Netlist Decks (.cir) ({NETLIST_EXAMPLES.length})</button>
        </div>
        <input autoFocus className="ex-search" value={q} placeholder="Search examples (e.g. VCVS, Zener, AC, .PRINT)..."
          onChange={e => { setQ(e.target.value); setSelIdx(0); }}
          onKeyDown={e => { if (e.key === 'Enter' && active) openSelected(false); }} />
      </div>
      <div className="ex-cats">
        {categories.map(c => (
          <button key={c} className={`ex-chip${cat === c ? ' on' : ''}`} onClick={() => { setCat(c); setSelIdx(0); }}>{c}</button>
        ))}
      </div>
      <div className="ex-body">
        <div className="listbox ex-list">
          {filtered.length === 0 && <div className="muted" style={{ padding: 8 }}>No examples match "{q}".</div>}
          {filtered.map((it, idx) => (
            <div key={it.name} className={`ex-item${active?.name === it.name ? ' on' : ''}`}
              onClick={() => setSelIdx(idx)} onDoubleClick={() => openSelected(false)}>
              <div className="ex-item-name">{it.name}</div>
              <div className="ex-item-meta">
                <span className="ex-cat-tag">{it.category}</span>
                {it.analyses.map(a => <span key={a} className="ex-an-tag">{a}</span>)}
              </div>
            </div>
          ))}
        </div>
        <div className="ex-preview">
          {active ? <>
            <div className="ex-prev-head">
              <b>{active.name}</b>
              <div className="ex-prev-tags">{active.analyses.map(a => <span key={a} className="ex-an-tag">{a}</span>)}</div>
            </div>
            <div className="ex-prev-desc">{active.description}</div>
            {previewDoc ? (
              <MiniSchematicPreview doc={previewDoc} />
            ) : 'text' in active ? (
              <pre className="netlist ex-code-preview">{active.text}</pre>
            ) : null}
          </> : <div className="muted" style={{ padding: 16 }}>Select an example to preview.</div>}
        </div>
      </div>
    </Dialog>
  );
}

export function AboutDialog() {
  const diag = getEngineDiagnostics();
  return (
    <Dialog title="About OpenSpice Schematics" onClose={close} width={440} buttons={<button className="default" onClick={close}>OK</button>}>
      <p><b>OpenSpice Schematics 0.6</b> — a schematic editor and Probe-style viewer inspired by the classic PSpice 9.2 Schematics workflow.</p>
      <p>Simulation engine: {diag.ngspiceVersion} (BSD-3-Clause), running entirely client-side inside a browser Web Worker. Not affiliated with Cadence/OrCAD/MicroSim. Results are computed by ngspice and may differ numerically from PSpice.</p>
      <p className="muted">
        Diagnostics: state={diag.state}, runs={diag.totalRuns}, restarts={diag.workerRestarts}
        {diag.initMs !== null ? `, init=${diag.initMs} ms` : ''}
        {diag.lastRunMs !== null ? `, last=${diag.lastRunMs.toFixed(0)} ms` : ''}
        {' · '}WASM={diag.browserSupport.webAssembly ? 'yes' : 'no'}, Worker={diag.browserSupport.webWorker ? 'yes' : 'no'}, Streaming={diag.browserSupport.streamingCompile ? 'yes' : 'no'}
      </p>
    </Dialog>
  );
}

/** Right-click ▸ Information on a schematic part: values, nodes and (if simulated) bias V / I / P. */
export function PartInfoDialog({ partId }: { partId: string }) {
  const doc = useStore(s => s.doc), sim = useStore(s => s.sim);
  const p = doc.parts.find(q => q.id === partId);
  const nl = useMemo(() => generateNetlist(doc), [doc]);
  if (!p) return null;
  const def = getDef(p.type);
  const name = nl.spiceName.get(p.id) ?? p.ref;
  const nodes = def.pins.map(pin => ({ pin: pin.name, net: nl.conn.pinNet.get(`${p.id}:${pin.name}`)?.name ?? '?' }));
  const op = !sim.stale && sim.source === 'schematic' ? sim.result?.plots.find(q => q.kind === 'op') : undefined;
  const v = (net: string) => net === '0' ? 0 : op?.vectors.find(x => x.name.toLowerCase() === `v(${net.toLowerCase()})`)?.re[0];
  const cv = def.pins.length >= 2 ? currentVector(p, def.pins[0].name, name) : null;
  const i = cv ? op?.vectors.find(x => x.name.toLowerCase() === cv.vec.toLowerCase())?.re[0] : undefined;
  const v1 = nodes[0] ? v(nodes[0].net) : undefined, v2 = nodes[1] ? v(nodes[1].net) : undefined;
  const across = v1 !== undefined && v2 !== undefined ? v1 - v2 : undefined;
  const unit = (pd?: { unit?: string }) => pd?.unit ?? '';
  return (
    <Dialog title={`Information — ${p.ref || p.type}`} onClose={close} width={460} buttons={<>
      <button onClick={() => useStore.getState().setDialog({ kind: 'props', partId })}>Edit Attributes...</button>
      <button className="default" onClick={close}>OK</button></>}>
      <div className="secinfo">
        <div className="infoicon" aria-hidden="true">i</div>
        <div style={{ flex: 1 }}>
          <div><b>{p.ref}</b> — {def.name}: {def.description}</div>
          <table className="attr" style={{ marginTop: 6 }}><tbody>
            {def.props.filter(pd => (p.props[pd.name] ?? '').trim()).map(pd => {
              const raw = p.props[pd.name]; const r = parseSpiceNumber(raw);
              return <tr key={pd.name}><td>{pd.name}</td><td>{raw}{pd.kind === 'num' && r.ok && !isBraced(raw) ? `  (= ${formatEng(r.value, 6)}${unit(pd)})` : ''}</td></tr>;
            })}
            {def.pins.length > 0 && <tr><td>SPICE name</td><td>{name}</td></tr>}
            {nodes.map(n => <tr key={n.pin}><td>Pin {n.pin}</td><td>node {n.net}{v(n.net) !== undefined ? `   V = ${formatEng(v(n.net)!, 5)}V` : ''}</td></tr>)}
          </tbody></table>
          <div style={{ marginTop: 8 }}>
            {op ? <>
              <div className="lh"><b>Bias point</b></div>
              {across !== undefined && def.pins.length === 2 && <div>Voltage across (pin {nodes[0].pin} − pin {nodes[1].pin}) = {formatEng(across, 6)}V</div>}
              {i !== undefined && <div>Current into pin {def.pins[0].name} = {formatEng(i, 6)}A</div>}
              {i !== undefined && across !== undefined && <div>Power absorbed = {formatEng(i * across, 6)}W{i * across < 0 ? ' (delivering)' : ''}</div>}
            </> : <div className="muted">Run a simulation (F11) to see bias voltage, current and power.</div>}
          </div>
        </div>
      </div>
    </Dialog>
  );
}
