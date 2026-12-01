export type Mode = 'mock' | 'real';
export type Proxy = {
  name: string;
  type: string;
  all?: string[];
  now?: string;
  hidden?: boolean;
  alive?: boolean;
  udp?: boolean;
  metadataMissing?: boolean;
  providerName?: string;
  providerAmbiguous?: boolean;
  providerOnly?: boolean;
  history: { time: string; delay: number }[];
};
export type Proxies = Record<string, Proxy>;
export type Connection = {
  id: string;
  chains?: string[];
  metadata: {
    host?: string;
    destinationIP?: string;
    destinationPort?: string;
    network?: string;
    process?: string;
  };
  upload: number;
  download: number;
  rule?: string;
  rulePayload?: string;
};
export type ConnectionSnapshot = {
  connections: Connection[];
  uploadTotal: number;
  downloadTotal: number;
};
export type Traffic = { up: number; down: number };
export type StreamStatus =
  'connecting' | 'estimated' | 'live' | 'reconnecting' | 'paused' | 'error';
export type Settings = {
  apiBase: string;
  secret: string;
  rememberSecret?: boolean;
  testUrl: string;
  autoClearConnections: boolean;
  haptics: boolean;
};
export type RequestContext = {
  mode: Mode;
  settings: Settings;
  credentialOwner: string;
  controller: AbortController;
};
export type CleanupResult = {
  matched: number;
  processed: number;
  failedIds: string[];
  unknown: number;
};
