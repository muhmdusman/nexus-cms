/** localStorage key holding "light" | "dark" | "system". */
export const THEME_STORAGE_KEY = "nx-theme";

/**
 * Inline this in <head> before paint (add your CSP nonce) to apply the stored
 * theme without a flash: `<script nonce={nonce} dangerouslySetInnerHTML={{ __html: themeInitScript }} />`.
 */
export const themeInitScript = `(function(){try{var t=localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)});var d=t==="dark"||(t!=="light"&&!!window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches);var e=document.documentElement;e.classList.toggle("dark",d);e.style.colorScheme=d?"dark":"light";}catch(_){}})();`;
