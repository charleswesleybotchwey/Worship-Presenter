import { useEffect, useRef, useState } from "react";
import { api, onSettingsChanged, type MediaItem } from "../api";
import { NdiFeed } from "../NdiFeed";

// Pictures that come from outside the slides: a camera, an NDI source, the church's logo.

/** A live camera (USB, or a capture card that Windows shows as a camera). */
export function CameraFeed({ cam, corner, wait }: { cam: { device_id: string; label: string; mode: string }; corner?: boolean; wait?: number }) {
  if (cam.device_id.startsWith("ndi:")) return <NdiFeed id={cam.device_id} className={corner ? "camfeed camfeed--corner" : "camfeed"} />;
  return <DeviceCamera cam={cam} corner={corner} wait={wait} />;
}

function DeviceCamera({ cam, corner, wait = 0 }: { cam: { device_id: string; label: string; mode: string }; corner?: boolean; wait?: number }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    let stream: MediaStream | null = null;
    let stop = false;
    // camera ids can differ between windows: try the id, then the same name, then the default camera
    const open = (deviceId?: string) => navigator.mediaDevices.getUserMedia({ video: { deviceId: deviceId ? { exact: deviceId } : undefined, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
    const byName = async () => {
      const list = await navigator.mediaDevices.enumerateDevices();
      const same = list.find((d) => d.kind === "videoinput" && d.label === cam.label);
      return open(same?.deviceId);
    };
    (async () => {
      // a monitor lets the screen open the camera first
      if (wait) await new Promise((r) => setTimeout(r, wait));
      if (stop) return;
      try {
        let s: MediaStream;
        try {
          s = await open(cam.device_id || undefined);
        } catch {
          s = await byName();
        }
        if (stop) return s.getTracks().forEach((t) => t.stop());
        stream = s;
        if (ref.current) ref.current.srcObject = s;
        setProblem(null);
      } catch {
        setProblem(`${cam.label}: not available`);
      }
    })();
    return () => {
      stop = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [cam.device_id, cam.label]);
  return (
    <div className={corner ? "camfeed camfeed--corner" : "camfeed"}>
      <video ref={ref} autoPlay muted playsInline />
      {problem && <span className="camfeed__problem">{problem}</span>}
    </div>
  );
}

/** The picture or video chosen with "Use As Logo Background" (none: the plain logo). */
export function useLogoMedia(): MediaItem | null {
  const [m, setM] = useState<MediaItem | null>(null);
  useEffect(() => {
    const load = () =>
      api
        .getSettings()
        .then(async (x) => {
          const id = Number(x.logo_media_id || 0);
          if (!id) return setM(null);
          const all = await api.listMedia(null, "");
          setM(all.find((i) => i.id === id && !i.missing) ?? null);
        })
        .catch(() => setM(null));
    load();
    let stop = () => {};
    let stopGone = false;
    onSettingsChanged(load).then((u) => (stopGone ? u() : (stop = u)));
    return () => ((stopGone = true), stop());
  }, []);
  return m;
}
