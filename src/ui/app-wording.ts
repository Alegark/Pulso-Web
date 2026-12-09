/** Installed (home-screen) use has no browser tabs, so the copy talks about the app. */
export function isInstalledApp():boolean {
  if(typeof window==='undefined')return false;
  try{return window.matchMedia('(display-mode: standalone)').matches||(navigator as Navigator&{standalone?:boolean}).standalone===true;}catch{return false;}
}
export function surfaceWording(installed:boolean){
  return installed
    ? {here:'esta app',other:'otra ventana de Pulso',settingsTitle:'Reproducción',useHere:'Usar en esta app'}
    : {here:'esta pestaña',other:'otra pestaña',settingsTitle:'Reproducción y pestañas',useHere:'Usar en esta pestaña'};
}
