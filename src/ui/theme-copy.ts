export const THEME_COPY_KEY='pulso-theme';
const themes=['system','light','dark'];
/** Fast copy read by /theme-boot.js before React mounts. IndexedDB remains authoritative. */
export function saveThemeCopy(theme:string,storage:Pick<Storage,'setItem'>|undefined=typeof localStorage!=='undefined'?localStorage:undefined):void{
 try{if(storage&&themes.includes(theme))storage.setItem(THEME_COPY_KEY,theme);}catch{/* optional */}
}
