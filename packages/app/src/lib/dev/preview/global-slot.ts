export interface GlobalSlot<T> {
  get(): T | undefined;
  set(value: T): void;
}

type GlobalStore<T> = typeof globalThis & { [key: symbol]: T | undefined };

export function globalSlot<T>(key: symbol): GlobalSlot<T> {
  return {
    get: () => (globalThis as GlobalStore<T>)[key],
    set: (value) => {
      (globalThis as GlobalStore<T>)[key] = value;
    },
  };
}
