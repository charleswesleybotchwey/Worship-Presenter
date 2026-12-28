import { useEffect, useState } from "react";
import { api, type CameraStatus, type OutputConfig } from "../../api";
import { askYes } from "../../ask";

export const CAMERA_NAME = "Worship Presenter Camera";

/** What the virtual camera is doing, read every two seconds while `open`. */
export function useVirtualCamera(open = true): [CameraStatus | null, () => Promise<void>] {
  const [st, setSt] = useState<CameraStatus | null>(null);
  const look = () => api.cameraStatus().then(setSt).catch(() => {});
  useEffect(() => {
    if (!open) return;
    void look();
    const t = setInterval(look, 2000);
    return () => clearInterval(t);
  }, [open]);
  return [st, look];
}

/** One line for the list of screens. */
export const cameraLine = (st: CameraStatus | null, screens: OutputConfig[]) =>
  !st || !st.installed ? "Not set up" : st.on ? `${st.watched ? "In use" : "On"}, showing ${screens.find((s) => s.role === st.on)?.name ?? st.on}` : "Off";

/** One of the screens as a webcam for Zoom, Teams, Meet… */
export function VirtualCamera({ screens, st, look }: { screens: OutputConfig[]; st: CameraStatus | null; look: () => Promise<void> }) {
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [bad, setBad] = useState<string | null>(null);
  const role = picked ?? st?.on ?? st?.role ?? "main";
  const shown = screens.some((s) => s.role === role) ? role : screens[0]?.role ?? "main";
  const doing = async (what: string, f: () => Promise<void>) => {
    setBusy(what);
    setBad(null);
    try {
      await f();
    } catch (e) {
      setBad(String(e instanceof Error ? e.message : e));
    } finally {
      await look();
      setBusy(null);
    }
  };
  if (!st) return <p className="wp-note">Looking for the camera…</p>;
  return (
    <div className="vcam">
      <fieldset className="oo-set">
        <legend>Virtual camera</legend>
        <p className="oo-note">Zoom, Teams, Google Meet and other programs can use one of your screens as a webcam. It needs no NDI, and the screen itself stays where it is.</p>
        {!st.included ? (
          <p className="oo-warn">This copy of Worship Presenter does not have the camera in it. It works in the Windows app.</p>
        ) : !st.installed ? (
          <>
            <div className="oo-actions">
              <button className="wp-btn wp-btn--primary" disabled={!!busy} onClick={() => void doing("setup", () => api.cameraSetup(true))}>
                {busy === "setup" ? "Waiting for Windows…" : "Set up the camera"}
              </button>
            </div>
            <p className="oo-note">Once on each computer. Windows asks for permission: choose Yes.</p>
          </>
        ) : (
          <>
            <label className="vcam__shows">
              <span>Shows</span>
              <select
                className="wp-input"
                aria-label="The camera shows"
                value={shown}
                disabled={!!busy}
                onChange={(e) => {
                  setPicked(e.target.value);
                  if (st.on) void doing("switch", () => api.cameraSet(e.target.value));
                }}
              >
                {screens.map((s) => (
                  <option key={s.role} value={s.role}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="oo-actions">
              {st.on ? (
                <button className="wp-btn" disabled={!!busy} onClick={() => void doing("off", () => api.cameraSet(null))}>
                  Turn the camera off
                </button>
              ) : (
                <button className="wp-btn wp-btn--primary" disabled={!!busy} onClick={() => void doing("on", () => api.cameraSet(shown))}>
                  {busy === "on" ? "Starting…" : "Turn the camera on"}
                </button>
              )}
            </div>
            <p className="oo-note" role="status">
              {st.on ? (st.watched ? "On. A program is showing it now." : `On. In Zoom, Teams or Meet, open the video settings and choose “${CAMERA_NAME}”.`) : "Off. Programs that have it chosen see a dark picture."}
            </p>
            {st.on && <p className="oo-note">If it is not in the list, close that program and open it again. The camera carries the picture only; the sound still comes from the microphone chosen there. Your own view may look mirrored: the others see it the right way round.</p>}
          </>
        )}
        {(bad ?? st.problem) && <p className="oo-warn">{bad ?? st.problem}</p>}
      </fieldset>
      {st.installed && (
        <div className="oo-actions">
          <span className="wp-spacer" />
          <button
            className="wp-btn wp-btn--quiet"
            disabled={!!busy}
            onClick={async () => (await askYes("Take the virtual camera out of this computer? Zoom and Teams will no longer list it. You can set it up again at any time.")) && void doing("remove", () => api.cameraSetup(false))}
          >
            Take it out of this computer
          </button>
        </div>
      )}
    </div>
  );
}
