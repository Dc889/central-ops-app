import "@testing-library/jest-dom/vitest";

// jsdom 缺少的浏览器接口，Ant Design 需要。
Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: (query: string) => ({
    matches: false, media: query, onchange: null,
    addListener: () => {}, removeListener: () => {}, addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => false,
  }),
});
class RO { observe() {} unobserve() {} disconnect() {} }
(globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = RO;
const orig = window.getComputedStyle;
window.getComputedStyle = (elt: Element) => orig(elt);
import { configure } from '@testing-library/react';
configure({ asyncUtilTimeout: 5000 });
