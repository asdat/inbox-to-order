declare module '*?raw' {
  const value: string;
  export default value;
}

// Vite's import.meta.glob, used by the eval dataset test (vite/client is not a direct dependency).
interface ImportMeta {
  glob<T>(pattern: string, options: { eager: true; import: 'default' }): Record<string, T>;
}
