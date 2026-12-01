import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'local.mihomo.console',
  appName: 'Mihomo Console',
  webDir: 'dist',
  server: { androidScheme: 'http', cleartext: true },
  android: { adjustMarginsForEdgeToEdge: 'auto', backgroundColor: '#0B0E14' },
  loggingBehavior: 'none',
  plugins: { CapacitorHttp: { enabled: false } },
};
export default config;
