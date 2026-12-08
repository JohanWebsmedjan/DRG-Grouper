import { useMemo, useState } from 'react';
import { BookOpenCheck, Check, Download, FileCheck2, FileSpreadsheet, Search, X } from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { buildTerms, encodeLatin1, groups, readChangeFile, serializeXml, terminologies, yearStart } from '@/lib/terminology.mjs';

type Type = 'ICD10' | 'KVA';
const types: Type[] = ['ICD10', 'KVA'];

function download(name: string, data: BlobPart) {
  const url = URL.createObjectURL(new Blob([data], { type: 'application/octet-stream' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export default function Terminology() {
  const [files, setFiles] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [years, setYears] = useState<Record<string, number>>({});
  const [extra, setExtra] = useState<Record<string, string[]>>({ ICD10: [], KVA: [] });
  const [accepted, setAccepted] = useState<Record<string, boolean>>({});
  const [search, setSearch] = useState('');

  async function load(list?: FileList | null) {
    if (!list?.length) return;
    setBusy(true);
    setError('');
    setAccepted({});
    const read: any[] = [];
    const errors: string[] = [];
    for (const file of Array.from(list)) {
      try {
        if (file.size > 30 * 1024 * 1024) throw Error('Välj en Excel-fil mindre än 30 MB.');
        read.push(readChangeFile(await file.arrayBuffer(), file.name));
      } catch (e: any) {
        errors.push(file.name + ': ' + e.message);
      }
    }
    // Samma filnamn ersätter tidigare inläst fil
    setFiles((prev) => [...prev.filter((p) => !read.some((r) => r.name === p.name)), ...read]);
    if (errors.length) setError(errors.join(' '));
    setBusy(false);
  }

  const results = useMemo(() => {
    const out: Record<string, any> = {};
    for (const type of types) {
      const chosen = files.filter((f) => f.type === type);
      if (!chosen.length) continue;
      const date = chosen.map((f) => f.date).find(Boolean);
      const year = years[type] ?? (date ? yearStart(date) : new Date().getFullYear() + 1);
      const built = buildTerms(chosen, type, year, extra[type]);
      built.issues.unshift(...chosen.flatMap((f) => f.issues));
      out[type] = { ...built, year, files: chosen };
    }
    return out;
  }, [files, years, extra]);

  const unknown = files.filter((f) => !f.type);

  function setYear(type: Type, value: number) {
    setYears((y) => ({ ...y, [type]: value }));
    setAccepted((a) => ({ ...a, [type]: false }));
  }
  function toggleExtra(type: Type, code: string, on: boolean) {
    setExtra((x) => ({ ...x, [type]: on ? [...x[type], code] : x[type].filter((c) => c !== code) }));
    setAccepted((a) => ({ ...a, [type]: false }));
  }
  function exportXml(type: Type) {
    const r = results[type];
    try {
      download(terminologies[type].file, encodeLatin1(serializeXml(r.terms, type)));
    } catch (e: any) {
      setError(e.message);
    }
  }

  return (
    <>
      <section className="intro">
        <p className="eyebrow">COSMIC / TERMINOLOGIER</p>
        <h1>Från ändringsfil till XML.</h1>
        <p>Nya, inaktiverade och omdöpta koder i ICD-10-SE och KVÅ, med källcellen bakom varje värde.</p>
      </section>
      {error && <div role="alert" className="notice error">{error}</div>}
      {busy && <div role="status" className="notice">Läser Excel-filerna…</div>}

      <section className="panel">
        <div className="section-heading">
          <div>
            <h2>Välj ändringsfiler</h2>
            <p>Från eHälsomyndigheten: ICD-10-SE samt KVÅ medicinska (KM) och kirurgiska (KK) åtgärder. Filtypen känns igen automatiskt.</p>
          </div>
        </div>
        <div className={'upload ' + (files.length ? 'loaded' : '')}>
          <FileSpreadsheet size={25} />
          <strong>Ändringar i klassifikationerna</strong>
          <p>Välj en eller flera filer, t.ex. ”ICD-10 - Ändringar i klassifikationen…”, ”KM - …” och ”KK - …”.</p>
          <input aria-label="Ändringsfiler" type="file" accept=".xlsx" multiple disabled={busy} onChange={(e) => { void load(e.target.files); e.target.value = ''; }} />
          {files.length > 0 && (
            <ul className="file-list">
              {files.map((f) => (
                <li key={f.name}>
                  <Check size={14} className="inline" /> <span>{f.name}</span>
                  <span className="pill">{f.type ? terminologies[f.type as Type].label : 'Okänd'}</span>
                  <small>
                    {f.date ? `gäller från ${f.date}` : 'datum saknas'} · {f.added.length} nya · {f.inactivated.length} inaktiverade · {f.retitled.length} titeländringar
                  </small>
                  <button className="link-button" aria-label={`Ta bort ${f.name}`} onClick={() => { setFiles((p) => p.filter((x) => x !== f)); setAccepted({}); }}>
                    <X size={14} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        {unknown.length > 0 && <div className="notice error">Kunde inte avgöra typ för: {unknown.map((f) => f.name).join(', ')}.</div>}
        <div className="notice">
          Nya koder gäller från årsskiftet, aldrig tidigare. Inaktiverade koder gäller till dagen före årsskiftet. Övriga ändringar (beskrivning, utesluter, exempel) påverkar inte COSMIC. Kapitel, kategorier och kodgrupper tas inte med.
        </div>
      </section>

      {!Object.keys(results).length && (
        <div className="empty">
          <BookOpenCheck size={32} />
          <h3>Ingen ändringsfil vald</h3>
          <p>Välj filerna ovan för att granska och skapa XML.</p>
        </div>
      )}

      {types.filter((t) => results[t]).map((type) => {
        const r = results[type];
        const meta = terminologies[type];
        const count = (g: string) => r.terms.filter((t: any) => t.group === g).length;
        const q = search.toLocaleLowerCase('sv');
        const shown = r.terms.filter((t: any) => (t.raw + ' ' + t.code + ' ' + t.title).toLocaleLowerCase('sv').includes(q));
        const ready = !r.issues.length && accepted[type];
        return (
          <section className="panel" key={type}>
            <div className="section-heading">
              <div>
                <h2>{meta.label} → {meta.file}</h2>
                <p>{r.files.map((f: any) => f.name).join(' · ')}</p>
              </div>
              <label>
                Gäller från 1 januari
                <input aria-label={`År för ${meta.label}`} type="number" min="2000" max="2100" value={r.year} onChange={(e) => setYear(type, Number(e.target.value))} />
              </label>
            </div>
            <div className="summary">
              {groups.map((g: string) => (
                <div className="metric" key={g}><strong>{count(g)}</strong><span>{g === 'Ny' ? `Nya · från ${r.year}-01-01` : g === 'Inaktiverad' ? `Inaktiverade · till ${r.year - 1}-12-31` : 'Ändrad titel'}</span></div>
              ))}
              <div className="metric"><strong>{r.issues.length}</strong><span>Fel som hindrar export</span></div>
            </div>
            {r.issues.length > 0 && (
              <div className="notice error"><strong>Rätta underlaget.</strong><ul className="issue-list">{r.issues.map((x: string, i: number) => <li key={i}>{x}</li>)}</ul></div>
            )}
            {r.notes.length > 0 && <div className="notice"><ul className="issue-list">{r.notes.map((x: string, i: number) => <li key={i}>{x}</li>)}</ul></div>}
            {(r.omitted.length > 0 || extra[type].length > 0) && (
              <details>
                <summary>{r.omitted.length} kapitel, kategorier eller kodgrupper utelämnade{extra[type].length ? ` · ${extra[type].length} manuellt tillagda` : ''}</summary>
                <p className="rule-note">Dessa är inte registrerbara koder och tas normalt inte med. Markera för att ändå ta med.</p>
                {r.omitted.map((o: any) => (
                  <label className="check" key={o.group + o.code}>
                    <Checkbox checked={false} onCheckedChange={(v) => toggleExtra(type, o.code, !!v)} />
                    <span><strong>{o.raw}</strong> {o.title} <small>({o.group} · {o.ref.sheet} {o.ref.cell})</small></span>
                  </label>
                ))}
                {extra[type].map((c: string) => (
                  <label className="check" key={'x' + c}>
                    <Checkbox checked onCheckedChange={(v) => toggleExtra(type, c, !!v)} />
                    <span><strong>{c}</strong> <small>(manuellt tillagd)</small></span>
                  </label>
                ))}
              </details>
            )}
            <div className="toolbar">
              <label className="field"><span><Search size={14} className="inline" /> Sök kod eller titel</span>
                <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Exempel: G12.2 eller kateter" />
              </label>
            </div>
            <Table className="drg-table">
              <TableHeader><TableRow>{['Kod', 'Titel', 'Typ', 'Giltig från', 'Giltig till', 'Källa'].map((x) => <TableHead key={x}>{x}</TableHead>)}</TableRow></TableHeader>
              <TableBody>
                {shown.map((t: any) => (
                  <TableRow key={t.code}>
                    <TableCell><strong>{t.code}</strong>{t.raw !== t.code && <div><small>{t.raw}</small></div>}</TableCell>
                    <TableCell className="name">{t.title}{t.reasons.map((x: string, i: number) => <div key={i}><small>{x}</small></div>)}</TableCell>
                    <TableCell><span className="pill">{t.group}</span></TableCell>
                    <TableCell className="number">{t.from}</TableCell>
                    <TableCell className="number">{t.to}</TableCell>
                    <TableCell><small>{t.ref.file}<br />{t.ref.sheet} · {t.ref.cell}</small></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {!shown.length && <p className="notice">Inga koder matchar sökningen.</p>}
            <label className="check" style={{ marginTop: 20 }}>
              <Checkbox checked={!!accepted[type]} disabled={r.issues.length > 0} onCheckedChange={(v) => setAccepted((a) => ({ ...a, [type]: !!v }))} />
              <span>Jag har granskat år, koder och titlar för {meta.label}.<br /><small>En ändring av filer eller år kräver ny granskning.</small></span>
            </label>
            <div className="actions">
              <button className="primary" disabled={!ready} onClick={() => exportXml(type)}><Download size={16} /> Ladda ner {meta.file}</button>
              <small><FileCheck2 size={14} className="inline" /> {r.terms.length} koder · ISO-8859-1 · Windows-radslut</small>
            </div>
          </section>
        );
      })}
    </>
  );
}
