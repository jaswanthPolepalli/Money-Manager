import '@testing-library/jest-dom/vitest';

// Provide a stable timezone-y date for tests; individual tests can override with vi.useFakeTimers.
globalThis.confirm = () => true;
globalThis.alert = () => {};
globalThis.prompt = () => '';
