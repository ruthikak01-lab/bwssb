import { useMemo, useRef, useState } from 'react';
import { STATUS_COLOR, NO_DATA_COLOR } from '../lib.jsx';
import { Icon } from './ui.jsx';

const pathD = pts => 'M' + pts.map(p => p.join(',')).join('L');

// Point at `fraction` of the polyline's length (used for configured damage points).
export function pointAlong(pts, fraction) {
  const seg = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]));
  let d = Math.max(0, Math.min(1, fraction)) * seg.reduce((a, b) => a + b, 0);
  for (let i = 0; i < seg.length; i++) {
    if (d <= seg[i] || i === seg.length - 1) {
      const t = seg[i] ? Math.min(1, d / seg[i]) : 0;
      return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t];
    }
    d -= seg[i];
  }
  return pts[0];
}

const ROAD_W = { 1: 7, 2: 4.5, 3: 3, 4: 4 };

// Interactive SVG map of the simulated Indiranagar network (from the lab).
export default function NetworkMap({ network, selected, onSelect, previewDamage, height = 'h-[480px]' }) {
  const { area, pipelines, nodes, sensors, damage_points } = network;
  const [vb, setVb] = useState(area.view_box);
  const drag = useRef(null);
  const svgRef = useRef(null);
  const nodeById = useMemo(() => Object.fromEntries(nodes.map(n => [n.id, n])), [nodes]);
  const pipeById = useMemo(() => Object.fromEntries(pipelines.map(p => [p.id, p])), [pipelines]);
  const scale = vb[2] / area.view_box[2]; // < 1 when zoomed in; keeps markers a constant screen size

  const zoom = (factor, cx = vb[0] + vb[2] / 2, cy = vb[1] + vb[3] / 2) => {
    const w = Math.min(area.view_box[2] * 1.5, Math.max(area.view_box[2] / 8, vb[2] * factor));
    const k = w / vb[2];
    setVb([cx - (cx - vb[0]) * k, cy - (cy - vb[1]) * k, w, vb[3] * k]);
  };
  const toSvg = e => {
    const r = svgRef.current.getBoundingClientRect();
    return [vb[0] + ((e.clientX - r.left) / r.width) * vb[2], vb[1] + ((e.clientY - r.top) / r.height) * vb[3]];
  };

  const damage = [...damage_points.map(d => ({ ...d, kind: 'alert' })), ...(previewDamage ? [{ ...previewDamage, kind: 'preview' }] : [])]
    .filter(d => pipeById[d.pipeline_id])
    .map(d => { const p = pipeById[d.pipeline_id]; return { ...d, pt: pointAlong(p.geometry, d.damage_location_m / p.length_m) }; });

  const sel = selected && pipeById[selected];
  const r = n => n * scale;

  return (
    <div className={`map relative overflow-hidden rounded-lg border border-line bg-[#f7f3f0] ${height}`}>
      <svg
        ref={svgRef}
        viewBox={vb.join(' ')}
        className="w-full h-full touch-none cursor-grab active:cursor-grabbing select-none"
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label={`Simulated pipeline network of ${area.name}`}
        onWheel={e => { const [x, y] = toSvg(e); zoom(e.deltaY > 0 ? 1.15 : 1 / 1.15, x, y); }}
        onPointerDown={e => { drag.current = { x: e.clientX, y: e.clientY, vb, moved: false }; }}
        onPointerMove={e => {
          const d = drag.current; if (!d) return;
          const rect = svgRef.current.getBoundingClientRect();
          const dx = e.clientX - d.x, dy = e.clientY - d.y;
          if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true;
          const k = Math.max(d.vb[2] / rect.width, d.vb[3] / rect.height);
          setVb([d.vb[0] - dx * k, d.vb[1] - dy * k, d.vb[2], d.vb[3]]);
        }}
        onPointerUp={() => { setTimeout(() => { drag.current = null; }); }}
        onPointerLeave={() => { drag.current = null; }}
      >
        <path d={area.boundary} fill="rgba(116,90,67,0.05)" stroke="#80756a" strokeWidth="1.2" strokeDasharray="6 4" />
        {area.roads.map((rd, i) => <path key={i} d={rd.d} fill="none" stroke="#e2d8cf" strokeWidth={ROAD_W[rd.tier]} strokeLinecap="round" />)}
        {sel && <path d={pathD(sel.geometry)} fill="none" stroke="#291806" strokeOpacity="0.25" strokeWidth="11" strokeLinecap="round" />}
        {pipelines.map(p => (
          <path key={p.id} d={pathD(p.geometry)} fill="none" strokeLinecap="round"
            stroke={p.classification ? STATUS_COLOR[p.classification] : NO_DATA_COLOR}
            strokeOpacity={p.classification ? 1 : 0.55}
            strokeWidth={p.id === selected ? 5 : p.classification && p.classification !== 'normal' ? 4 : 2.5} />
        ))}
        {/* Wide transparent paths make pipelines easy to click. */}
        {onSelect && pipelines.map(p => (
          <path key={p.id} d={pathD(p.geometry)} fill="none" stroke="transparent" strokeWidth="14" className="cursor-pointer"
            onClick={() => { if (!drag.current?.moved) onSelect(p.id); }}>
            <title>{`${p.id}${p.name ? ' · ' + p.name : ''}`}</title>
          </path>
        ))}
        {nodes.filter(n => n.kind !== 'node').map(n => (
          <circle key={n.id} cx={n.x} cy={n.y} r={r(n.kind === 'inlet' ? 6 : 3)} fill={n.kind === 'inlet' ? '#745a43' : '#fff'} stroke="#745a43" strokeWidth="1.5" pointerEvents="none" />
        ))}
        {sel && [sel.start_node, sel.end_node].map(id => nodeById[id] && (
          <circle key={id} cx={nodeById[id].x} cy={nodeById[id].y} r={r(4.5)} fill="#291806" stroke="#fff" strokeWidth="1.5" pointerEvents="none" />
        ))}
        {sensors.map(s => {
          const n = nodeById[s.node_id];
          return n && <rect key={s.id} x={n.x + r(3)} y={n.y - r(9)} width={r(6)} height={r(6)} rx={r(1.5)} fill="#cfc2b5" stroke="#5a422d" strokeWidth="1" pointerEvents="none"><title>{s.id}</title></rect>;
        })}
        {damage.map((d, i) => (
          <g key={i} pointerEvents="none">
            <circle cx={d.pt[0]} cy={d.pt[1]} r={r(7)} fill="none" stroke={d.kind === 'preview' ? '#291806' : STATUS_COLOR[d.severity]} strokeWidth="2" strokeDasharray={d.kind === 'preview' ? '3 2' : undefined} />
            <circle cx={d.pt[0]} cy={d.pt[1]} r={r(2.5)} fill={d.kind === 'preview' ? '#291806' : STATUS_COLOR[d.severity]} />
          </g>
        ))}
      </svg>

      <div className="absolute top-2 right-2 flex flex-col gap-1">
        <button className="btn !px-1.5" onClick={() => zoom(1 / 1.4)} aria-label="Zoom in"><Icon name="add" /></button>
        <button className="btn !px-1.5" onClick={() => zoom(1.4)} aria-label="Zoom out"><Icon name="remove" /></button>
        <button className="btn !px-1.5" onClick={() => setVb(area.view_box)} aria-label="Reset view"><Icon name="center_focus_strong" /></button>
      </div>
      <div className="absolute bottom-2 left-2 rounded-md bg-card/95 border border-line px-2.5 py-1.5 text-xs flex flex-wrap gap-x-3 gap-y-1 max-w-[95%]">
        {[['No reading', NO_DATA_COLOR], ['Normal', STATUS_COLOR.normal], ['Suspicious', STATUS_COLOR.suspicious], ['Critical', STATUS_COLOR.critical]].map(([t, c]) => (
          <span key={t} className="inline-flex items-center gap-1"><i className="inline-block w-3 h-1 rounded" style={{ background: c }} />{t}</span>
        ))}
        <span className="inline-flex items-center gap-1"><i className="inline-block w-2 h-2 rounded-full border border-primary bg-white" />Junction</span>
        <span className="inline-flex items-center gap-1"><i className="inline-block w-2 h-2 rounded-sm border border-ink-muted bg-secondary" />Sensor</span>
        <span className="inline-flex items-center gap-1"><i className="inline-block w-2 h-2 rounded-full border-2 border-critical" />Configured damage point</span>
      </div>
      <p className="absolute top-2 left-2 text-[11px] text-ink-muted bg-card/90 rounded px-1.5 py-0.5">Simulated network. Not actual BWSSB infrastructure.</p>
    </div>
  );
}
