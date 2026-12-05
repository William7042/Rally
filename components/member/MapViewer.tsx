"use client";
import { useRef, useState, type ReactNode } from "react";

export function MapViewer({children}:{children:ReactNode}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [expanded,setExpanded] = useState(false);
  return <div className="mapViewer">
    {!expanded && children}
    <button type="button" className="expandMap" onClick={()=>{
      dialog.current?.showModal();
      setExpanded(true);
    }}>Expand map ↗</button>
    <dialog ref={dialog} className="mapDialog" aria-label="Expanded mission map" onClose={()=>setExpanded(false)}>
      {expanded && children}
      <button autoFocus className="expandMap" onClick={()=>dialog.current?.close()}>Close map ×</button>
    </dialog>
  </div>;
}
