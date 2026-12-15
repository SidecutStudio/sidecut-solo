import type { Page } from 'playwright-core';

// The capture profile every page is rendered with: motion frozen so nothing is caught mid-fade, and
// transports a capture can't follow (WebRTC, workers, event streams) denied and recorded. An app
// capturing its own pages can turn either off.

export interface CaptureProfileOptions {
  /** Deny WebRTC, WebTransport, event streams and workers, recording each attempt. Defaults to true. */
  blockTransports?: boolean;
  /** Stop animations and transitions so nothing is caught mid-fade. Defaults to true. */
  freezeMotion?: boolean;
}

export async function installCaptureProfile(
  page: Page,
  options: CaptureProfileOptions = {},
): Promise<void> {
  const settings = {
    blockTransports: options.blockTransports ?? true,
    freezeMotion: options.freezeMotion ?? true,
  };
  if (!settings.blockTransports && !settings.freezeMotion) return;
  await page.addInitScript(({ blockTransports, freezeMotion }) => {
    // Transports first: they need no document, so nothing the freeze runs into can skip them.
    if (blockTransports) {
      const attempts: string[] = [];
      Object.defineProperty(globalThis, '__cloneLabDeniedTransportAttempts', {
        value: attempts,
        configurable: false,
        writable: false,
      });
      const blocked = [
        'RTCPeerConnection',
        'webkitRTCPeerConnection',
        'WebTransport',
        'EventSource',
        'Worker',
        'SharedWorker',
      ];
      for (const name of blocked) {
        if (typeof (globalThis as Record<string, unknown>)[name] !== 'function') continue;
        Object.defineProperty(globalThis, name, {
          // biome-ignore lint/complexity/useArrowFunction: Browser transport stubs must remain constructable so denied attempts are recorded.
          value: function () {
            attempts.push(name);
            throw new Error(`Unsupported transport: ${name}`);
          },
          configurable: false,
          writable: false,
        });
      }
    }
    if (!freezeMotion) return;
    // Init scripts run before the parser has made any element, so the freeze waits for the root.
    // Two sheets: `motion` stays on throughout; `reads` holds what samples read with it switched
    // off (the page's own transitions and caret colour), since toggling it moves nothing.
    const sheets = {
      motion:
        '*,*::before,*::after{animation-duration:0s!important;animation-delay:0s!important;scroll-behavior:auto!important}',
      reads:
        '*,*::before,*::after{transition-duration:0s!important;caret-color:transparent!important}',
    };
    const freeze = (root: Element) => {
      const namespace =
        root.namespaceURI === 'http://www.w3.org/2000/svg'
          ? 'http://www.w3.org/2000/svg'
          : 'http://www.w3.org/1999/xhtml';
      for (const [name, css] of Object.entries(sheets)) {
        const style = document.createElementNS(namespace, 'style');
        style.setAttribute('data-sidecut-capture', name);
        style.textContent = css;
        (document.head ?? root).appendChild(style);
      }
    };
    // An HTML page waits for its head (or a body, when the head is left out), so the freeze sits
    // where the page's own styles do; any other document takes it on its root.
    let frozen = false;
    const tryFreeze = () => {
      const root = document.documentElement;
      if (frozen || !root) return frozen;
      const html = root.namespaceURI === 'http://www.w3.org/1999/xhtml';
      if (html && !document.head && !document.body && document.readyState === 'loading')
        return false;
      frozen = true;
      freeze(root);
      return true;
    };
    if (tryFreeze()) return;
    const observer = new MutationObserver(() => {
      if (tryFreeze()) observer.disconnect();
    });
    observer.observe(document, { childList: true, subtree: true });
    document.addEventListener('DOMContentLoaded', () => {
      observer.disconnect();
      tryFreeze();
    });
  }, settings);
}
