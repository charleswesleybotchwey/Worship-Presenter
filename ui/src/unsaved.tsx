import { createContext, useContext, useEffect } from "react";

// Work in an editor that is not saved yet. The editor says so; the workspace then keeps it
// open behind the service (it used to be thrown away on a look at the Service tab), marks its
// tab, and asks before the tab, the box or the whole window is closed.

/** Where an editor reports to: the tab or box it is in. */
export const UnsavedHere = createContext<((on: boolean) => void) | null>(null);

export function useUnsaved(on: boolean) {
  const report = useContext(UnsavedHere);
  useEffect(() => {
    report?.(on);
  }, [report, on]);
  useEffect(() => () => report?.(false), [report]);
}
