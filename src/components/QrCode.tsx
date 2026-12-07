// A QR code as crisp SVG (black on white, with the quiet zone), for printed forms and the Staff QR.
import qrcode from 'qrcode-generator';
import { useMemo } from 'react';

function qrPath(text: string): { size: number; d: string } {
  const q = qrcode(0, 'M');
  q.addData(text);
  q.make();
  const n = q.getModuleCount();
  let d = '';
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`;
  }
  return { size: n, d };
}

export default function QrCode({ text, size, label }: { text: string; size: number; label: string }) {
  const { size: n, d } = useMemo(() => qrPath(text), [text]);
  const box = n + 4;
  return (
    <svg role="img" aria-label={label} width={size} height={size} viewBox={`-2 -2 ${box} ${box}`} shapeRendering="crispEdges" className="qr">
      <rect x={-2} y={-2} width={box} height={box} fill="#fff" />
      <path d={d} fill="#000" />
    </svg>
  );
}
