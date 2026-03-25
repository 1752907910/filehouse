/// <reference types="vite/client" />

interface Window {
  ipcRenderer: {
    on(channel: string, listener: (event: unknown, ...args: unknown[]) => void): void
    off(channel: string, listener: (...args: unknown[]) => void): void
    send(channel: string, ...args: unknown[]): void
    invoke(channel: string, ...args: unknown[]): Promise<unknown>
  }
}

// Allow <webview> tag in Vue templates
declare namespace JSX {
  interface IntrinsicElements {
    webview: React.DetailedHTMLProps<React.HTMLAttributes<HTMLElement>, HTMLElement> & {
      src?: string
      allowpopups?: boolean | string
      partition?: string
      preload?: string
    }
  }
}
