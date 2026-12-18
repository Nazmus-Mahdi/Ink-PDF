type Handler = (payload?: any) => void;

export class Emitter {
  private handlers = new Map<string, Set<Handler>>();
  on(event: string, fn: Handler): () => void {
    let set = this.handlers.get(event);
    if (!set) this.handlers.set(event, (set = new Set()));
    set.add(fn);
    return () => set!.delete(fn);
  }
  emit(event: string, payload?: unknown) {
    this.handlers.get(event)?.forEach(fn => fn(payload));
  }
}
