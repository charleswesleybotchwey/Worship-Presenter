import { useEffect, useState } from "react";
import { api, type ProgramItem } from "./api";

// Planning Center Services (as ProPresenter's link): choose a service type and a plan, and
// its songs, readings and headings come into the service order.

type Choice = { id: string; name: string; when?: string };

export function PcoPanel({ onAdd, onClose }: { onAdd: (items: ProgramItem[], replace: boolean) => void; onClose: () => void }) {
  const [types, setTypes] = useState<Choice[] | null>(null);
  const [type, setType] = useState("");
  const [plans, setPlans] = useState<Choice[] | null>(null);
  const [plan, setPlan] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null);
  const fail = (e: unknown) => setNote({ text: String(e instanceof Error ? e.message : e), bad: true });
  useEffect(() => {
    api
      .pcoServiceTypes()
      .then((t) => (setTypes(t), t.length === 1 && setType(t[0].id)))
      .catch(fail);
  }, []);
  useEffect(() => {
    if (!type) return;
    setPlans(null);
    setPlan("");
    api
      .pcoPlans(type)
      .then((p) => (setPlans(p), p[0] && setPlan(p[0].id)))
      .catch(fail);
  }, [type]);
  const bring = async (replace: boolean) => {
    setBusy(true);
    try {
      const [items, missing] = await api.pcoImport(type, plan);
      onAdd(items, replace);
      setNote({ text: `${items.length} items brought in.${missing.length ? ` Not in the library yet: ${missing.join(", ")}.` : ""}`, bad: missing.length > 0 });
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <aside className="opn lect" role="dialog" aria-label="Planning Center">
      <header className="opn__head">
        <h2>Planning Center</h2>
        <button className="wp-btn wp-btn--quiet" onClick={onClose}>
          Close
        </button>
      </header>
      <label className="ps__row">
        <span>Service</span>
        <select className="wp-input" value={type} onChange={(e) => setType(e.target.value)} aria-label="Service type" disabled={!types}>
          <option value="">{types ? "Choose…" : "Asking Planning Center…"}</option>
          {types?.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </label>
      {type && (
        <label className="ps__row">
          <span>Plan</span>
          <select className="wp-input" value={plan} onChange={(e) => setPlan(e.target.value)} aria-label="Plan" disabled={!plans}>
            {!plans && <option value="">Asking Planning Center…</option>}
            {plans?.map((p) => (
              <option key={p.id} value={p.id}>
                {p.when && p.when !== p.name ? `${p.when}: ${p.name}` : p.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <p className="wp-note">Songs are matched to your library by CCLI number, then by title. Songs you do not have yet come in as a heading, so you can add them before the service.</p>
      <div className="row row--end">
        <button className="wp-btn" disabled={!plan || busy} onClick={() => void bring(false)}>
          Add to this service
        </button>
        <button className="wp-btn wp-btn--primary" disabled={!plan || busy} onClick={() => void bring(true)}>
          Replace this service
        </button>
      </div>
      {note && <p className={note.bad ? "form-error" : "pkg__done"}>{note.text}</p>}
    </aside>
  );
}
