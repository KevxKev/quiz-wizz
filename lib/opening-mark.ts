export const ENTERED = "olympus-entered";
/** Runs before the first paint (app/layout.tsx), so that a reload shows the right picture at once. */
export const MARK_ENTERED = `try{if(sessionStorage.getItem("${ENTERED}"))document.documentElement.dataset.entered=""}catch{}`;
