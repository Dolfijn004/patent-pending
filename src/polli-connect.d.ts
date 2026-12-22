import type { DetailedHTMLProps, HTMLAttributes } from 'react';

declare module 'react' {
  namespace JSX {
    interface IntrinsicElements {
      'polli-connect': DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement> & {
        budget?: string;
        expiry?: string;
        models?: string;
        permissions?: string;
        'app-key'?: string;
        'hide-buy-pollen'?: string;
        'menu-links'?: string;
      };
    }
  }
}

export {};
