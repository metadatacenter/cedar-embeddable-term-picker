import { CSP_NONCE } from '@angular/core';
import { createCustomElement, type NgElement } from '@angular/elements';
import { createApplication } from '@angular/platform-browser';
import { CETP_TAG, CedarEmbeddableTermPicker } from './app/cedar-embeddable-term-picker';
import type { CetpValidationReport } from './app/cetp-public-api';
import { version } from '../package.json';

interface CedarTermPickerBootstrapState {
  cedarEmbeddableTermPickerBootstrap?: Promise<unknown>;
  cedarEmbeddableTermPickerVersion?: string;
}

/**
 * Register the picker as a custom element.
 *
 * `createApplication` rather than `bootstrapApplication`: nothing on the page is
 * bootstrapped by us. The host decides where and when a `<cedar-embeddable-term-picker>` appears,
 * and the application exists only to give the element an injector.
 *
 * Without Angular's global error listeners. They pass every error and rejection on the page to this
 * application and cancel it, so a host page's own failures stopped reaching the host's monitoring
 * and were reported as the picker's. The page is the host's. An error the picker throws while
 * Angular runs its code, in a listener, an effect or a render, still reaches Angular's error
 * handler, and one in a promise nothing waits on reaches the console as any script's would.
 *
 * The registration is guarded because `customElements.define` throws on a tag that is
 * already defined, and a host page that loads two copies of this bundle would otherwise
 * fail on the second rather than keep the one it has. The guard comes before the application,
 * so a second copy starts none, and a copy that loses the race while starting stops the one it
 * started rather than leaving it running with no element to serve.
 */
const servedElsewhere = () => {
  if (!customElements.get(CETP_TAG)) return false;
  console.warn(`<${CETP_TAG}> is already defined; this bundle is not the one serving it.`);
  return true;
};

const scriptNonce =
  typeof document !== 'undefined' && document.currentScript instanceof HTMLScriptElement
    ? document.currentScript.nonce || document.currentScript.getAttribute('nonce')
    : null;

const resolveCspNonce = (): string | null => {
  if (typeof document === 'undefined') return null;
  const nonce =
    document.body?.getAttribute('ngCspNonce') ||
    document.body?.querySelector('[ngCspNonce]')?.getAttribute('ngCspNonce') ||
    document.querySelector('meta[name="csp-nonce"]')?.getAttribute('content') ||
    scriptNonce;
  return nonce ? nonce.trim() || null : null;
};

const bootstrapState =
  typeof window === 'undefined'
    ? ({} as CedarTermPickerBootstrapState)
    : (window as Window & CedarTermPickerBootstrapState);

if (!servedElsewhere() && !bootstrapState.cedarEmbeddableTermPickerBootstrap) {
  bootstrapState.cedarEmbeddableTermPickerVersion = version;
  const nonce = resolveCspNonce();
  const bootstrap = createApplication(nonce ? { providers: [{ provide: CSP_NONCE, useValue: nonce }] } : undefined)
    .then((application) => {
      if (servedElsewhere()) {
        application.destroy();
        return;
      }
      const base = createCustomElement(CedarEmbeddableTermPicker, { injector: application.injector });
      class TermPickerElement extends (base as unknown as typeof HTMLElement) {}
      Object.defineProperty(TermPickerElement.prototype, 'validationReport', {
        get(this: NgElement): CetpValidationReport {
          const report = this.ngElementStrategy.getInputValue('currentValidationReport') as
            CetpValidationReport | undefined;
          return report ?? { valid: true, issues: [] };
        },
        configurable: true,
        enumerable: true,
      });
      customElements.define(CETP_TAG, TermPickerElement);
    })
    .catch((error: unknown) => console.error(error));
  bootstrapState.cedarEmbeddableTermPickerBootstrap = bootstrap;
}
