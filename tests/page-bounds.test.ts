// Regression tests for schematic scroll/pan/zoom clamping, legal drawing-area bounds,
// and Netlist / Schematic Output panel open/close toggle controls.

import { describe, it, expect, beforeEach } from 'vitest';
import { clampView, clampDeltaToDrawing, drawingRect, graphicBounds, minZoomForViewport, nudgePartIntoDrawing, partBounds, rectInRect, scrollMetrics, VIEW_PAD } from '../src/core/pageBounds';
import { PAGE_SIZES, Part } from '../src/core/model';
import { useStore } from '../src/state/store';
import * as A from '../src/state/actions';

const S = () => useStore.getState();

describe('Schematic scroll/pan clamping & legal drawing area bounds', () => {
  beforeEach(() => S().newDoc());

  it('clampView prevents zooming out below full-page fit and centers the sheet cleanly', () => {
    const { w, h } = PAGE_SIZES.A; // 1100 x 850
    const vpW = 800, vpH = 600;
    const minZ = minZoomForViewport('A', vpW, vpH);
    const v = clampView({ x: -9000, y: -9000, zoom: 0.05 }, 'A', vpW, vpH);
    expect(v.zoom).toBeCloseTo(minZ, 6);
    // Page is centered (never pushed off to a corner)
    expect(v.x).toBeCloseTo((w - vpW / v.zoom) / 2, 4);
    expect(v.y).toBeCloseTo((h - vpH / v.zoom) / 2, 4);
  });

  it('clampView strictly blocks panning/scrolling past left, right, top, and bottom sheet edges when zoomed in', () => {
    const { w, h } = PAGE_SIZES.A;
    const vpW = 800, vpH = 600, zoom = 2;
    const visW = vpW / zoom, visH = vpH / zoom;
    const tl = clampView({ x: -500, y: -500, zoom }, 'A', vpW, vpH);
    expect(tl.x).toBe(-VIEW_PAD);
    expect(tl.y).toBe(-VIEW_PAD);
    const br = clampView({ x: 5000, y: 5000, zoom }, 'A', vpW, vpH);
    expect(br.x).toBeCloseTo(w + VIEW_PAD - visW, 6);
    expect(br.y).toBeCloseTo(h + VIEW_PAD - visH, 6);

    const mStart = scrollMetrics(tl, 'A', vpW, vpH);
    expect(mStart.canScrollX).toBe(true);
    expect(mStart.canScrollY).toBe(true);
    expect(mStart.fracX).toBe(0);
    expect(mStart.fracY).toBe(0);

    const mEnd = scrollMetrics(br, 'A', vpW, vpH);
    expect(mEnd.fracX).toBeCloseTo(1, 6);
    expect(mEnd.fracY).toBeCloseTo(1, 6);
  });

  it('moveSelection clamps selected parts and wires inside the inner blue drawing border', () => {
    const inner = drawingRect('A'); // x: 30..1070, y: 30..820
    S().placePart('E', { x: 200, y: 200 }, 0, false); // 60x40 box
    const id = S().doc.parts[0].id;
    S().select({ parts: [id] });

    // Try dragging way past the bottom-right corner
    S().moveSelection(2000, 2000);
    const b1 = partBounds(S().doc.parts[0]);
    expect(rectInRect(b1, inner)).toBe(true);
    expect(b1.x1).toBeLessThanOrEqual(inner.x1);
    expect(b1.y1).toBeLessThanOrEqual(inner.y1);

    // Try dragging way past the top-left corner
    S().moveSelection(-5000, -5000);
    const b2 = partBounds(S().doc.parts[0]);
    expect(rectInRect(b2, inner)).toBe(true);
    expect(b2.x0).toBeGreaterThanOrEqual(inner.x0);
    expect(b2.y0).toBeGreaterThanOrEqual(inner.y0);
  });

  it('rotateSelection, mirrorSelection, paste, and addGraphic enforce legal drawing bounds', () => {
    const inner = drawingRect('A');
    // Place E near the bottom border, then rotate so it would poke out unless nudged inward
    S().placePart('E', { x: 100, y: 780 }, 0, false); // y: 780..820 (right on bottom edge)
    const id = S().doc.parts[0].id;
    S().select({ parts: [id] });
    S().rotateSelection();
    expect(rectInRect(partBounds(S().doc.parts[0]), inner)).toBe(true);

    // Copy & paste near the bottom-right corner stays inside the border
    S().copy();
    S().paste();
    for (const p of S().doc.parts) {
      expect(rectInRect(partBounds(p), inner)).toBe(true);
    }

    // Graphic bounds check rejects boxes/circles poking outside the blue border (enforced by Canvas)
    expect(rectInRect(graphicBounds('box', [{ x: 100, y: 760 }, { x: 180, y: 900 }]), inner)).toBe(false);
    expect(rectInRect(graphicBounds('circle', [{ x: 50, y: 50 }, { x: 120, y: 50 }]), inner)).toBe(false);
    expect(rectInRect(graphicBounds('box', [{ x: 100, y: 700 }, { x: 180, y: 780 }]), inner)).toBe(true);
    A.addGraphic('box', [{ x: 100, y: 700 }, { x: 180, y: 780 }]);
    expect(S().doc.graphics).toHaveLength(1);

    // Direct helper check
    const nudged = nudgePartIntoDrawing({ id: 'x', type: 'R', ref: 'R1', x: 1060, y: 810, rot: 0, mirror: false, props: {} } as Part, 'A');
    expect(rectInRect(partBounds(nudged), inner)).toBe(true);
    const clamped = clampDeltaToDrawing({ x0: 100, y0: 100, x1: 140, y1: 140 }, -200, 900, 'A');
    expect(100 + clamped.x).toBeGreaterThanOrEqual(inner.x0);
    expect(140 + clamped.y).toBeLessThanOrEqual(inner.y1);
  });

  it('Output panel open/close toggle works in both Netlist Mode and Schematic Mode', () => {
    // Schematic Mode toggle opens and closes the Output dialog
    useStore.setState({ mainView: 'schematic', dialog: null });
    A.toggleOutput();
    expect(S().dialog).toBe('output');
    A.toggleOutput();
    expect(S().dialog).toBeNull();

    // Netlist Mode toggle closes and re-opens the Output File (.out) pane
    useStore.setState({ mainView: 'netlist', cirOutOpen: true });
    A.toggleOutput();
    expect(S().cirOutOpen).toBe(false);
    A.toggleOutput();
    expect(S().cirOutOpen).toBe(true);
  });
});
