import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.folioscan.app',
  appName: 'FolioScan',
  webDir: 'dist',
  android: {
    allowMixedContent: true,
    backgroundColor: '#1E2228',
  },
};

export default config;
