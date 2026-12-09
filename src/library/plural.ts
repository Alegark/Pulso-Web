/** "1 canción", "0 canciones", "2 canciones". */
export const songWord=(count:number)=>count===1?'canción':'canciones';
export const songCount=(count:number)=>`${count} ${songWord(count)}`;
/** Empty list: the filter hid every song, or the collection really has none. */
export const emptyCollectionText=(songsBeforeFilter:number)=>songsBeforeFilter>0?'Ninguna canción coincide con este filtro.':'Esta colección todavía no tiene canciones.';
