// Apart from index.ts, because the page's frame on the server needs it.
export const KEY = "olympus-language";
/** English, unless this device speaks French. A language somebody chose here counts for good.
    Runs in <head>, before anything is drawn: a French page waits for its texts instead of showing English first. */
export const MARK_LANGUAGE = `try{var l;try{l=localStorage.getItem("${KEY}")}catch(e){}if(l!=="en"&&l!=="fr")l=/^fr\\b/i.test((navigator.languages||[])[0]||navigator.language||"")?"fr":"en";if(l==="fr"){document.documentElement.lang="fr";document.documentElement.dataset.words="coming"}}catch(e){}`;
