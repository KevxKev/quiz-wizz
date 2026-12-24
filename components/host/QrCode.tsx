import { useMemo } from "react";
import { encode } from "uqr";

/** A QR code drawn right here: the room code goes to nobody else. Always dark on white with its
    quiet border, so phones read it from across the room. */
export function QrCode({ text, label }: { text: string; label: string }) {
  const { size, path } = useMemo(() => {
    const { data, size } = encode(text, { ecc: "M", border: 3 });
    // One bar per run of dark squares: no hairlines between them.
    const path = data.flatMap((row, y) => {
      const bars: string[] = [];
      for (let x = 0; x < size; x += 1) {
        if (!row[x]) continue;
        const from = x;
        while (row[x + 1]) x += 1;
        bars.push(`M${from} ${y}h${x - from + 1}v1H${from}Z`);
      }
      return bars;
    }).join("");
    return { size, path };
  }, [text]);
  return (
    <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} shapeRendering="crispEdges">
      <path d={`M0 0h${size}v${size}H0Z`} fill="#fff" />
      <path d={path} fill="#050718" />
    </svg>
  );
}
