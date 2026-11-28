import { defineConfig } from 'vite';
import { lensMirror } from './dev/lens_mirror.mjs';

// The phone (Even app) must reach this dev server. Set HOST to your LAN or Tailscale IP;
// the default only works for the simulator and a browser on this machine.
const HOST = process.env.HOST ?? '127.0.0.1';
const API = `http://127.0.0.1:${process.env.PORT ?? 8796}`;

export default defineConfig({
  plugins: [lensMirror()], // dev only: the glasses live on the computer at /__mirror
  server: {
    host: HOST,
    port: 5174,
    strictPort: true,
    proxy: { '/api': { target: API } },
  },
});
