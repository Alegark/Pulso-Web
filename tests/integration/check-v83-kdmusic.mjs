// Run the single-song regressions with a synthetic Telegram SDK.
process.env.PLAYLIST_RESUME_MODE='v83-kd-timeout,v83-kd-refused,v83-kd-delivers,v83-kd-menu-retry,v79-fallback';
await import('./check-playlist-resume-main.mjs');
