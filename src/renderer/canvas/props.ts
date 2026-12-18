// Custom properties stored on Fabric objects and kept in JSON.
import { FabricObject } from 'fabric';
import type { GraphConfig } from '../math/graph';

export type ObjKind = 'ink' | 'highlight' | 'shape' | 'text' | 'equation' | 'graph' | 'image';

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
  o.set({
    locked,
    lockMovementX: locked,
    lockMovementY: locked,
    lockScalingX: locked,
    lockScalingY: locked,
    lockRotation: locked,
    hasControls: !locked,
  });
}
