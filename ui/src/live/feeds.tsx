import { useEffect, useRef, useState } from "react";
import { api, onSettingsChanged, type MediaItem } from "../api";
import { NdiFeed } from "../NdiFeed";
import { useCamera } from "../cameras/pool";

// Pictures that come from outside the slides: a camera, an NDI source, the church's logo.

/** A live camera (USB, or a capture card that Windows shows as a camera). `data-feed` says
 *  whether it has a picture yet: a change of camera waits for it. */
export function CameraFeed({ cam, corner, wait }: { cam: { device_id: string; label: string }; corner?: boolean; wait?: number }) {
  if (cam.device_id.startsWith("ndi:")) return <NdiFeed id={cam.device_id} className={corner ? "camfeed camfeed--corner" : "camfeed"} />;
  return <DeviceCamera cam={cam} corner={corner} wait={wait} />;
}

function DeviceCamera({ cam, corner, wait = 0 }: { cam: { device_id: string; label: string }; corner?: boolean; wait?: number }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [ready, setReady] = useState(false);
  const { stream, problem } = useCamera(cam, wait);
  useEffect(() => {
    if (ref.current && ref.current.srcObject !== stream) (ref.current.srcObject = stream), setReady(false);
  }, [stream]);
  return (
    <div className={corner ? "camfeed camfeed--corner" : "camfeed"} data-feed={ready || problem ? "ready" : "wait"}>
      <video ref={ref} autoPlay muted playsInline onLoadedData={() => setReady(true)} />
      {problem && <span className="camfeed__problem">{cam.label || "Camera"}: not available</span>}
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
