import type { CSSProperties } from "react";
import { useMediaUrl } from "../theme/media";
import { parseObjects, type SlideObject } from "./objects";

// A designed slide on any screen or thumbnail: each object where it was placed.

export function objectStyle(o: SlideObject): CSSProperties {
  return {
    position: "absolute",
    left: `${o.x}%`,
    top: `${o.y}%`,
    width: `${o.w}%`,
    height: `${o.h}%`,
    opacity: o.opacity ?? 1,
    transform: o.rotate ? `rotate(${o.rotate}deg)` : undefined,
  };
}

export function ObjectBody({ o, hideText }: { o: SlideObject; hideText?: boolean }) {
  const url = useMediaUrl();
  if (o.kind === "shape") {
    return (
      <div
        className="cv-shape"
        style={{
          background: o.fill ?? "transparent",
          borderRadius: o.shape === "ellipse" ? "50%" : o.radius ? `${o.radius}cqmin` : 0,
          border: o.stroke ? `${o.strokeWidth ?? 0.5}cqh solid ${o.stroke}` : undefined,
          boxShadow: o.shadow ? "0 1.5cqh 4cqh rgba(0,0,0,.45)" : undefined,
        }}
      />
    );
  }
  if (o.kind === "image") {
    return o.image ? <img className="cv-img" src={url(`media:${o.image}`)} alt="" style={{ objectFit: o.fit ?? "cover", borderRadius: o.radius ? `${o.radius}cqmin` : 0, boxShadow: o.shadow ? "0 1.5cqh 4cqh rgba(0,0,0,.45)" : undefined }} /> : <div className="cv-empty">Picture</div>;
  }
  return (
    <div
      className="cv-text"
      style={{
        background: o.fill ?? "transparent",
        color: o.color ?? "#fff",
        fontSize: `${o.size ?? 8}cqh`,
        fontWeight: o.bold ? 700 : 400,
        fontStyle: o.italic ? "italic" : undefined,
        fontFamily: o.font || undefined,
        textAlign: o.align ?? "center",
        justifyContent: o.valign === "top" ? "flex-start" : o.valign === "bottom" ? "flex-end" : "center",
        borderRadius: o.radius ? `${o.radius}cqmin` : 0,
        textShadow: o.shadow ? "0 0.4cqh 1.2cqh rgba(0,0,0,.6)" : undefined,
        visibility: hideText ? "hidden" : undefined,
      }}
    >
      {(o.text ?? "").split("\n").map((l, i) => (
        <span key={i}>{l || " "}</span>
      ))}
    </div>
  );
}

/** A picture or shape over the whole slide is its background: it stays on Clear. */
export const isBackdrop = (o: Pick<SlideObject, "kind" | "x" | "y" | "w" | "h">) => o.kind !== "text" && o.x <= 1 && o.y <= 1 && o.x + o.w >= 99 && o.y + o.h >= 99;

export function CanvasView({ objects, hideText, cleared }: { objects: unknown; hideText?: boolean; cleared?: boolean }) {
  const list = parseObjects(objects);
  return (
    <div className="cv" aria-label="Designed slide">
      {list.map((o) => (
        <div key={o.id} className="cv-obj" style={{ ...objectStyle(o), transition: "opacity .3s ease", ...(cleared && !isBackdrop(o) ? { opacity: 0 } : null) }}>
          <ObjectBody o={o} hideText={hideText} />
        </div>
      ))}
    </div>
  );
}
