import { useCallback, useEffect, useState } from "react";
import { api } from "../api";

/** The cameras and capture cards on this computer (kept up as they are plugged in), and,
 *  when asked, the NDI sources on the network. */
export function useFoundCameras() {
  const [cams, setCams] = useState<{ device_id: string; label: string }[] | null>(null);
  const [ndi, setNdi] = useState<{ device_id: string; label: string }[]>([]);
  const [looking, setLooking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    const md = navigator.mediaDevices;
    if (!md) return setCams([]);
    let gone = false;
    const list = async () => {
      let all = (await md.enumerateDevices()).filter((d) => d.kind === "videoinput");
      // asked once, the cameras say their names
      if (all.length && all.some((d) => !d.label)) {
        await md.getUserMedia({ video: true }).then((s) => s.getTracks().forEach((t) => t.stop())).catch(() => {});
        all = (await md.enumerateDevices()).filter((d) => d.kind === "videoinput");
      }
      if (!gone) setCams(all.filter((d) => d.deviceId).map((d, i) => ({ device_id: d.deviceId, label: d.label || `Camera ${i + 1}` })));
    };
    const go = () => void list().catch(() => !gone && setCams([]));
    go();
    md.addEventListener("devicechange", go);
    return () => ((gone = true), md.removeEventListener("devicechange", go));
  }, []);
  const look = useCallback(async () => {
    setLooking(true);
    setProblem(null);
    try {
      const found = await api.ndiSources();
      setNdi(found.map((s) => ({ device_id: `ndi:${s.name}\u0001${s.url}`, label: `NDI: ${s.name}` })));
      if (!found.length) setProblem("No NDI sources found on this network.");
    } catch (e) {
      setProblem(String(e instanceof Error ? e.message : e));
    } finally {
      setLooking(false);
    }
  }, []);
  return { cams, ndi, looking, problem, look };
}

/** "Logitech BRIO (046d:085e)" → "Logitech BRIO" */
export const shortName = (label: string) => label.replace(/^NDI: /, "").replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)$/i, "").trim() || "Camera";
