// Qué hay donde corre el juego: app de escritorio (Electron) o navegador,
// pantalla táctil, celular, WebGL 2, pantalla completa. Todo se calcula una
// vez con `detectPlatform` (que recibe la ventana para poder probarlo en Node).

const media = (win, q) => {
  try {
    return !!win.matchMedia?.(q).matches;
  } catch {
    return false;
  }
};

/**
 * @param {Window} win
 * @returns {{ desktopApp: boolean, touchPrimary: boolean, hasTouch: boolean, mobile: boolean,
 *   ios: boolean, standalone: boolean, fullscreen: boolean, pointerLock: boolean }}
 */
export function detectPlatform(win = globalThis.window) {
  if (!win) return { desktopApp: false, touchPrimary: false, hasTouch: false, mobile: false, ios: false, standalone: false, fullscreen: false, pointerLock: false };
  const nav = win.navigator ?? {};
  const ua = String(nav.userAgent ?? '');
  const touchPoints = nav.maxTouchPoints ?? 0;
  // iPadOS se presenta como un Mac de escritorio, pero con pantalla táctil.
  const ios = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && touchPoints > 1);
  const mobile = nav.userAgentData?.mobile ?? (ios || /Android|Mobile/i.test(ua));
  const touchPrimary = media(win, '(pointer: coarse)') || (touchPoints > 0 && !media(win, '(any-pointer: fine)'));
  const doc = win.document;
  return {
    desktopApp: !!win.desktop,
    touchPrimary,
    hasTouch: touchPoints > 0 || 'ontouchstart' in win,
    mobile: !!mobile,
    ios,
    standalone: media(win, '(display-mode: standalone)') || media(win, '(display-mode: fullscreen)') || nav.standalone === true,
    fullscreen: !!(doc?.fullscreenEnabled && doc.documentElement?.requestFullscreen),
    pointerLock: !!doc?.documentElement?.requestPointerLock && !touchPrimary,
  };
}

/** ¿El navegador puede crear un contexto WebGL 2? (el juego no corre sin él). */
export function hasWebGL2(doc = globalThis.document) {
  try {
    const c = doc.createElement('canvas');
    const gl = c.getContext('webgl2');
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return !!gl;
  } catch {
    return false;
  }
}

export const platform = detectPlatform();

/**
 * ¿Celular o tableta? (pantalla táctil como puntero principal o navegador
 * móvil, fuera de la app de escritorio). Una laptop táctil con mouse no lo es.
 */
export function isHandheld(p = platform) {
  return !p.desktopApp && (p.mobile || p.touchPrimary);
}

/** Calidad gráfica cuando no hay configuración guardada: Baja en celulares y tabletas. */
export function defaultQuality(p = platform) {
  return isHandheld(p) ? 'baja' : 'alta';
}

/**
 * Tipo de GPU según el nombre que da WebGL (UNMASKED_RENDERER_WEBGL):
 * 'software' (sin aceleración), 'integrada' (la gráfica del procesador:
 * Intel HD/UHD/Iris, Radeon integrada de los Ryzen, Mali/Adreno/PowerVR),
 * 'dedicada' (NVIDIA, Radeon RX/Pro, Intel Arc) o 'desconocida'.
 * Los portátiles con dos gráficas suelen correr el navegador en la integrada.
 */
export function gpuClass(name = '') {
  const n = String(name);
  if (/swiftshader|llvmpipe|softpipe|software|basic render|microsoft basic/i.test(n)) return 'software';
  if (/nvidia|geforce|quadro|rtx|gtx/i.test(n)) return 'dedicada';
  if (/intel/i.test(n)) return /\barc\b/i.test(n) ? 'dedicada' : 'integrada';
  if (/radeon|amd/i.test(n)) {
    // Ryzen con gráfica integrada: «AMD Radeon(TM) Graphics», «Radeon Vega 8 Graphics», «Radeon 780M Graphics».
    if (/radeon\s*(\(tm\))?\s*(graphics|vega|\d{3}m\b)/i.test(n)) return 'integrada';
    return 'dedicada';
  }
  if (/mali|adreno|powervr|videocore/i.test(n)) return 'integrada';
  return 'desconocida';
}

/** ¿Intel HD/UHD (no Iris ni Arc)? Las más flojas de las integradas. */
const INTEL_BASICA = /intel.*\b(u?hd)\b.*graphics/i;

/**
 * Calidad de arranque según la GPU, cuando el jugador no la ha escogido.
 * Intel HD/UHD: Baja (en una UHD a 1920×1080 Alta da ~8-15 FPS y Media
 * ~10-16); el resto de integradas (Iris Xe, Radeon de Ryzen): Media.
 * Devuelve null si la GPU no pide bajar nada.
 */
export function qualityForGpu(name = '') {
  const c = gpuClass(name);
  if (c === 'software') return 'baja';
  if (c !== 'integrada') return null;
  return INTEL_BASICA.test(name) ? 'baja' : 'media';
}

export const QUALITY_ORDER = ['baja', 'media', 'alta', 'ultra'];

/** La menor de dos calidades (por nombre). */
export function lowerQuality(a, b) {
  const ia = QUALITY_ORDER.indexOf(a);
  const ib = QUALITY_ORDER.indexOf(b);
  if (ia < 0) return b;
  if (ib < 0) return a;
  return ia <= ib ? a : b;
}

/**
 * Durante la partida: con la calidad automática, si el promedio de FPS
 * (ya con la resolución dinámica al mínimo) no llega a `minFps`, un nivel
 * menos. Null si no hay que bajar.
 */
export function qualityStepDown(quality, avgFps, minFps = 24) {
  const i = QUALITY_ORDER.indexOf(quality);
  if (i <= 0 || !(avgFps < minFps)) return null;
  return QUALITY_ORDER[i - 1];
}

/**
 * Nombre de la GPU que le toca a la página, con un contexto WebGL de prueba
 * (el mismo `powerPreference` del juego). '' si no se puede saber.
 */
export function probeGpuName(doc = globalThis.document) {
  try {
    const c = doc.createElement('canvas');
    const gl = c.getContext('webgl2', { powerPreference: 'high-performance' });
    if (!gl) return '';
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String((ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) || gl.getParameter(gl.RENDERER) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return name;
  } catch {
    return '';
  }
}

/**
 * Calidad automática (mientras el jugador no la escoja en Configuración):
 * con una GPU nueva se decide por su nombre (qualityForGpu:
 * Baja en Intel HD/UHD, Media en otras integradas, la de fábrica en las
 * demás); con la misma GPU se respeta lo guardado, que puede venir de una
 * bajada en partida (game/Game.js _watchQuality). Devuelve la calidad y si cambió.
 */
export function autoQuality(settings, gpuName, p = platform) {
  const q = settings.quality;
  if (!settings.qualityAuto || !gpuName) return { quality: q, changed: false };
  if (settings.qualityAutoFor === gpuName) return { quality: q, changed: false };
  const target = qualityForGpu(gpuName) ?? defaultQuality(p);
  return { quality: target, changed: target !== q, lower: lowerQuality(target, q) === target && target !== q };
}
