import { useState } from "react";
import { PopupMenu, type MenuEntry } from "./PopupMenu";

// What the Windows menu bar held, under the app's icon: it took a whole row for things that
// are rarely needed.

export function AppMenu({ onPick }: { onPick: (id: string) => void }) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const it = (id: string, label: string): MenuEntry => ({ label, run: () => onPick(id) });
  const entries: MenuEntry[] = [
    it("file.service", "&Open or start a service order…"),
    it("file.ews", "Open an &EasyWorship schedule…"),
    it("file.print-order", "&Print the service order…"),
    "-",
    it("file.import", "&Import songs or Bibles…"),
    it("file.package-import", "Import a &Worship Presenter package…"),
    it("file.package-export", "E&xport a Worship Presenter package…"),
    it("file.backups", "&Backups…"),
    "-",
    it("profiles.manage", "Pro&files…"),
    it("file.data-folder", "Open the &data folder"),
    it("file.outputs", "&Screens and outputs…"),
    {
      label: "&View",
      sub: [
        it("view.dark", "&Dark"),
        it("view.light", "&Light"),
        it("view.system", "&Follow Windows"),
        "-",
        it("view.preview-list", "Preview as &list"),
        it("view.preview-pictures", "Preview as &pictures"),
        it("view.live-list", "Live as l&ist"),
        it("view.live-pictures", "Live as pi&ctures"),
        "-",
        it("view.themes", "&Themes"),
        it("view.media", "&Media library"),
        it("view.reset", "&Reset pane sizes"),
      ],
    },
    it("live.rehearsal", "&Rehearsal"),
    it("edit.newsong", "&New song"),
    it("edit.palette", "&Find any command… (Ctrl+K)"),
    "-",
    it("file.settings", "Se&ttings"),
    it("help.shortcuts", "&Keyboard shortcuts"),
    it("help.about", "&About Worship Presenter"),
    it("file.exit", "E&xit"),
  ];
  return (
    <>
      <button
        className="wp-appmenu"
        aria-label="Worship Presenter menu"
        aria-haspopup="menu"
        aria-expanded={!!at}
        title="Menu: service orders, import, backups, view, help"
        // it closes on a press anywhere outside it: this press must not open it again
        onMouseDown={(e) => at && e.stopPropagation()}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setAt(at ? null : { x: r.left, y: r.bottom + 6 });
        }}
      >
        <img src="/brand/icon-64.png" alt="" width={24} height={24} />
      </button>
      {at && <PopupMenu x={at.x} y={at.y} entries={entries} onClose={() => setAt(null)} />}
    </>
  );
}
