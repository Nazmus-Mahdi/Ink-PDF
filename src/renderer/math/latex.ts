// LaTeX to SVG with MathJax 4, loaded on first use from the extension's own files.
import { FabricImage } from 'fabric';
import type { EquationData } from '../canvas/props';

declare global {
  interface Window { MathJax: any }
}

let loading: Promise<void> | null = null;

function loadScript(src: string) {
  return new Promise<void>((res, rej) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = () => res();
    s.onerror = () => rej(new Error('Could not load ' + src));
    document.head.append(s);
  });
}

export function loadMathJax(): Promise<void> {
  loading ??= (async () => {
    await loadScript('mathjax-config.js');
    await loadScript('vendor/mathjax/startup.js');
    await window.MathJax.startup.promise;
  })();
  return loading;
}

/** Intrinsic resolution factor: the SVG is drawn this many times larger, then scaled down. */
const OVERSAMPLE = 3;

export interface RenderedTex {
  svg: string;
  width: number; // display size in pt
  height: number;
  error?: string;
}

export async function texToSvg(latex: string, color: string, fontSize: number, display = true): Promise<RenderedTex> {
  await loadMathJax();
  const MJ = window.MathJax;
  const node: HTMLElement = await MJ.tex2svgPromise(latex, { display });
  const svg = node.querySelector('svg') as SVGSVGElement;
  const errNode = svg.querySelector('[data-mjx-error]');
  const error = errNode?.getAttribute('data-mjx-error') ?? undefined;
  const vb = svg.viewBox.baseVal;
  const width = (vb.width / 1000) * fontSize;
  const height = (vb.height / 1000) * fontSize;
  svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  svg.setAttribute('width', String(width * OVERSAMPLE));
  svg.setAttribute('height', String(height * OVERSAMPLE));
  svg.removeAttribute('style');
  svg.setAttribute('style', `color:${color}`);
  svg.querySelectorAll('[data-mjx-error]').forEach(e => e.setAttribute('fill', '#c4314b'));
  return { svg: new XMLSerializer().serializeToString(svg), width, height, error };
}

export function svgToDataUrl(svg: string) {
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

export async function makeEquation(data: EquationData): Promise<{ img: FabricImage; error?: string }> {
  const r = await texToSvg(data.latex, data.color, data.fontSize);
  const img = await FabricImage.fromURL(svgToDataUrl(r.svg));
  img.set({ scaleX: 1 / OVERSAMPLE, scaleY: 1 / OVERSAMPLE, kind: 'equation', eq: { ...data } } as any);
  return { img, error: r.error };
}
