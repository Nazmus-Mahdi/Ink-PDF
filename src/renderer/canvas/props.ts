// Custom properties stored on Fabric objects and kept in JSON.
import { FabricObject } from 'fabric';
import type { GraphConfig } from '../math/graph';

/** texthl: a highlight over selected PDF text (saved as a standard Highlight annotation). */
export type ObjKind = 'ink' | 'highlight' | 'texthl' | 'shape' | 'text' | 'equation' | 'graph' | 'image';

export interface InkData {
  /** Flat [x, y, pressure, ...] in the path's original coordinates. */
  pts: number[];
  size: number;
  thinning: number;
  simulate: boolean;
}

export interface EquationData {
  latex: string;
  color: string;
  fontSize: number;
}

declare module 'fabric' {
  interface FabricObject {
    id?: string;
    kind?: ObjKind;
    ink?: InkData;
    eq?: EquationData;
    graph?: GraphConfig;
    locked?: boolean;
  }
  interface SerializedObjectProps {
    id?: string;
    kind?: ObjKind;
    ink?: InkData;
    eq?: EquationData;
    graph?: GraphConfig;
    locked?: boolean;
  }
}

FabricObject.customProperties = ['id', 'kind', 'ink', 'eq', 'graph', 'locked'];

/** Applies or clears the lock flags that stop an object from being transformed. */
export function applyLock(o: FabricObject, locked: boolean) {
  // A text highlight stays on its text: it can be recoloured or deleted, but not moved or resized.
  const fixed = locked || o.kind === 'texthl';
  o.set({
    locked,
    lockMovementX: fixed,
    lockMovementY: fixed,
    lockScalingX: fixed,
    lockScalingY: fixed,
    lockRotation: fixed,
    hasControls: !fixed,
  });
}
