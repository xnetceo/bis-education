import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'uz.bis.teacher',
  appName: 'Blue',
  webDir: 'dist',
  backgroundColor: '#090D16',
  server: {
    url: 'https://bis-edu.duckdns.org',
    allowNavigation: ['bis-edu.duckdns.org', '*.bis-edu.duckdns.org'],
    androidScheme: 'https',
    iosScheme: 'https',
    cleartext: false,
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 900,
      backgroundColor: '#090D16',
      showSpinner: false,
    },
    Keyboard: {
      resize: 'body',
      resizeOnFullScreen: true,
    },
  },
};

export default config;
