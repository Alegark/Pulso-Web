import {defineConfig} from 'vite';
import tailwindcss from '@tailwindcss/vite';
import {licenseGuard} from './scripts/third-party-notices.mjs';
export default defineConfig({plugins:[tailwindcss(),licenseGuard()],worker:{plugins:()=>[licenseGuard()]},build:{rolldownOptions:{input:['index.html',...(process.env.PULSO_FIXTURE_PAGES==='1'?['pilot.html','samples.html']:[])]}}});
