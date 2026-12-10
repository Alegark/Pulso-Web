import {defineConfig} from 'vite';
import tailwindcss from '@tailwindcss/vite';
import {licenseGuard} from './scripts/third-party-notices.mjs';
export default defineConfig({plugins:[tailwindcss(),licenseGuard()],worker:{plugins:()=>[licenseGuard()]},build:{rolldownOptions:{input:process.env.PULSO_FIXTURE_PAGES==='1'?['pilot.html','samples.html']:['index.html']}}});
